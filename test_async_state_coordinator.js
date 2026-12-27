'use strict';

const assert = require('assert');
const { create } = require('./async_state_coordinator');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function run() {
  let state = { count: 0, entries: [] };
  let failNext = false;
  let persistStarted = 0;
  let releasePersist;
  const persistGate = new Promise(resolve => { releasePersist = resolve; });
  const persisted = [];

  const coordinator = create({
    getState: () => state,
    setState: next => { state = next; },
    validateState: value => Boolean(value && Number.isInteger(value.count) && Array.isArray(value.entries)),
    persist: async snapshot => {
      persistStarted += 1;
      if (persistStarted === 1) await persistGate;
      if (failNext) {
        failNext = false;
        return { ok: false, code: 'QUOTA' };
      }
      persisted.push(clone(snapshot));
      return { ok: true };
    }
  });

  // A pending transaction edits only a detached draft; published state stays unchanged.
  const first = coordinator.transact(draft => {
    draft.count += 1;
    draft.entries.push('first');
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(state.count, 0, 'Draft must not become visible before durable persistence.');
  releasePersist();
  const firstResult = await first;
  assert.strictEqual(firstResult.ok, true);
  assert.strictEqual(state.count, 1);
  assert.deepStrictEqual(state.entries, ['first']);

  // Concurrent transactions run in submission order and start from the latest committed state.
  const second = coordinator.transact(draft => { draft.count += 1; draft.entries.push('second'); });
  const third = coordinator.transact(draft => { draft.count += 1; draft.entries.push('third'); });
  const concurrent = await Promise.all([second, third]);
  assert.deepStrictEqual(concurrent.map(result => result.ok), [true, true]);
  assert.strictEqual(state.count, 3);
  assert.deepStrictEqual(state.entries, ['first', 'second', 'third']);
  assert.deepStrictEqual(persisted[2].entries, ['first', 'second', 'third']);

  // A mutator-retained draft reference must not mutate committed state later.
  let retainedDraft = null;
  const detachedPublish = create({
    getState: () => ({ value: 0 }),
    setState: next => { retainedPublished = next; },
    persist: async () => ({ ok: true })
  });
  let retainedPublished = null;
  const detachedResult = await detachedPublish.transact(draft => {
    retainedDraft = draft;
    draft.value = 7;
  });
  assert.strictEqual(detachedResult.ok, true);
  retainedDraft.value = 999;
  assert.strictEqual(retainedPublished.value, 7, 'Published state must not share the mutator draft reference.');

  // A durable write failure must never publish the draft to memory.
  failNext = true;
  const beforeFailure = clone(state);
  const failed = await coordinator.transact(draft => { draft.count = 99; });
  assert.deepStrictEqual(failed, { ok: false, code: 'QUOTA' });
  assert.deepStrictEqual(state, beforeFailure);

  assert.deepStrictEqual(await coordinator.transact(() => false), { ok: false, code: 'REJECTED' });
  assert.deepStrictEqual(await coordinator.transact(draft => { draft.entries = {}; }), { ok: false, code: 'INVALID_STATE' });
  assert.strictEqual((await coordinator.transact(async draft => { draft.count += 1; })).code, 'ASYNC_MUTATOR_NOT_SUPPORTED');
  assert.strictEqual((await coordinator.transact(() => { throw new Error('mutation'); })).code, 'MUTATOR_FAILED');
  assert.deepStrictEqual(state, beforeFailure);

  // A persistence adapter that reports a durable-but-unreconciled write must
  // force the coordinator into recovery lockout.
  let recoveryState = { value: 0 };
  let recoveryPersistCalls = 0;
  const recoveryCoordinator = create({
    getState: () => recoveryState,
    setState: next => { recoveryState = next; },
    persist: async () => {
      recoveryPersistCalls += 1;
      return {
      ok: false,
      code: 'BASELINE_UPDATE_FAILED',
      durable: true,
      recoveryRequired: true
      };
    }
  });
  const recoveryFirst = recoveryCoordinator.transact(draft => { draft.value = 1; });
  const recoveryQueued = recoveryCoordinator.transact(draft => { draft.value = 2; });
  const [recoveryResult, queuedAfterRecovery] = await Promise.all([recoveryFirst, recoveryQueued]);
  assert.deepStrictEqual(recoveryResult, {
    ok: false,
    code: 'BASELINE_UPDATE_FAILED',
    durable: true,
    recoveryRequired: true
  });
  assert.deepStrictEqual(queuedAfterRecovery, { ok: false, code: 'LOCKED' });
  assert.strictEqual(recoveryPersistCalls, 1, 'Queued work must not persist after recovery lockout.');
  assert.deepStrictEqual(recoveryState, { value: 0 });
  assert.deepStrictEqual(recoveryCoordinator.getStatus(), { phase: 'locked' });
  assert.deepStrictEqual(
    await recoveryCoordinator.transact(draft => { draft.value = 2; }),
    { ok: false, code: 'LOCKED' }
  );

  // Accepted work drains before lock; new work is rejected immediately.
  // Use a second coordinator to deterministically hold a commit while locking.
  let lockedState = { count: 0 };
  let finishCommit;
  const commitGate = new Promise(resolve => { finishCommit = resolve; });
  const lockEvents = [];
  const locking = create({
    getState: () => lockedState,
    setState: next => { lockedState = next; },
    persist: async snapshot => {
      lockEvents.push('persist-start');
      await commitGate;
      lockEvents.push('persist-finish');
      return { ok: true, snapshot };
    },
    onLock: async () => { lockEvents.push('adapter-lock'); }
  });
  const accepted = locking.transact(draft => { draft.count = 1; });
  await Promise.resolve();
  await Promise.resolve();
  const lockPromise = locking.lock();
  assert.deepStrictEqual(await locking.transact(draft => { draft.count = 2; }), { ok: false, code: 'LOCKED' });
  finishCommit();
  assert.strictEqual((await accepted).ok, true);
  assert.deepStrictEqual(await lockPromise, { ok: true });
  assert.deepStrictEqual(lockEvents, ['persist-start', 'persist-finish', 'adapter-lock']);
  assert.deepStrictEqual(locking.getStatus(), { phase: 'locked' });
  assert.deepStrictEqual(await locking.transact(draft => { draft.count = 3; }), { ok: false, code: 'LOCKED' });

  // Close is a terminal barrier and rejects all subsequent transactions.
  const closing = create({
    getState: () => ({ ready: true }),
    setState: () => {},
    persist: async () => ({ ok: true })
  });
  assert.deepStrictEqual(await closing.close(), { ok: true });
  assert.deepStrictEqual(closing.getStatus(), { phase: 'closed' });
  assert.deepStrictEqual(await closing.transact(() => {}), { ok: false, code: 'LOCKED' });

  // A lock request must not overtake an already accepted close barrier.
  let finishClose;
  const closeGate = new Promise(resolve => { finishClose = resolve; });
  const closeBarrier = create({
    getState: () => ({ ready: true }),
    setState: () => {},
    persist: async () => ({ ok: true }),
    onClose: async () => { await closeGate; }
  });
  const closeInProgress = closeBarrier.close();
  assert.deepStrictEqual(await closeBarrier.lock(), { ok: false, code: 'CLOSING' });
  finishClose();
  assert.deepStrictEqual(await closeInProgress, { ok: true });
  assert.deepStrictEqual(closeBarrier.getStatus(), { phase: 'closed' });

  // Lock callback failure still leaves the coordinator locked.
  const lockFailure = create({
    getState: () => ({ ready: true }),
    setState: () => {},
    persist: async () => true,
    onLock: async () => { throw new Error('lock failure'); }
  });
  assert.strictEqual((await lockFailure.lock()).code, 'LOCK_FAILED');
  assert.deepStrictEqual(lockFailure.getStatus(), { phase: 'locked' });

  console.log('PASS: async state coordinator publishes only durable drafts, serializes mutations and enforces lock/close barriers.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
