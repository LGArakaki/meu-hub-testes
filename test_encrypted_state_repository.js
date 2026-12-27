'use strict';

const assert = require('assert');
const { create } = require('./encrypted_state_repository');

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeAdapter() {
  let revision = 0;
  let value = null;
  let failNext = false;
  let failReadNext = false;
  let badRevisionNext = false;
  const adapter = {
    async read(store, id) {
      assert.strictEqual(store, 'app_state');
      assert.strictEqual(id, 'root');
      if (failReadNext) {
        failReadNext = false;
        return { ok: false, code: 'STORAGE' };
      }
      return { ok: true, found: value !== null, value: value === null ? null : jsonClone(value), revision, globalRevision: revision };
    },
    async commit(store, id, nextValue, expectedRevision) {
      assert.strictEqual(store, 'app_state');
      assert.strictEqual(id, 'root');
      await new Promise(resolve => setTimeout(resolve, 2));
      if (failNext) {
        failNext = false;
        return { ok: false, code: 'STORAGE' };
      }
      if (expectedRevision !== revision) return { ok: false, code: 'CONFLICT', revision };
      value = jsonClone(nextValue);
      revision += 1;
      if (badRevisionNext) {
        badRevisionNext = false;
        return { ok: true, revision: revision + 1 };
      }
      return { ok: true, revision };
    }
  };
  return {
    adapter,
    fail() { failNext = true; },
    failRead() { failReadNext = true; },
    badRevision() { badRevisionNext = true; },
    externalWrite(nextValue) { value = jsonClone(nextValue); revision += 1; }
  };
}

async function run() {
  const fake = makeAdapter();
  const repository = create(fake.adapter, {
    validateState: value => Boolean(value && typeof value === 'object' && !Array.isArray(value))
  });

  const empty = await repository.load();
  assert.deepStrictEqual(empty, { ok: true, found: false, state: null, revision: 0 });
  assert.deepStrictEqual(repository.getRevision(), { ok: true, revision: 0 });

  const original = { schemaVersion: '3.8', companies: [{ id: 'c1', name: 'Original' }] };
  const firstSave = repository.save(original);
  original.companies[0].name = 'Mutated after save call';
  const firstResult = await firstSave;
  assert.deepStrictEqual(firstResult, { ok: true, revision: 1 });

  const loaded = await repository.load();
  assert.strictEqual(loaded.found, true);
  assert.strictEqual(loaded.state.companies[0].name, 'Original', 'Save must capture an immutable snapshot at call time.');

  const saveTwo = repository.save({ version: 2 });
  const saveThree = repository.save({ version: 3 });
  const results = await Promise.all([saveTwo, saveThree]);
  assert.deepStrictEqual(results.map(x => x.revision), [2, 3], 'Concurrent callers must be serialized in submission order.');
  const latest = await repository.load();
  assert.strictEqual(latest.state.version, 3);
  assert.strictEqual(latest.revision, 3);

  const invalid = await repository.save([]);
  assert.deepStrictEqual(invalid, { ok: false, code: 'INVALID_STATE' });

  fake.fail();
  const failed = await repository.save({ version: 4 });
  assert.deepStrictEqual(failed, { ok: false, code: 'STORAGE' });
  assert.deepStrictEqual(repository.getRevision(), { ok: true, revision: 3 }, 'A failed durable commit must not advance the local revision.');
  const retry = await repository.save({ version: 4 });
  assert.deepStrictEqual(retry, { ok: true, revision: 4 });

  fake.externalWrite({ version: 'external' });
  const conflict = await repository.save({ version: 5 });
  assert.strictEqual(conflict.code, 'CONFLICT');
  assert.deepStrictEqual(repository.getRevision(), { ok: false, code: 'NOT_LOADED' });
  assert.deepStrictEqual(await repository.save({ version: 6 }), { ok: false, code: 'NOT_LOADED' });
  const refreshed = await repository.load();
  assert.strictEqual(refreshed.state.version, 'external');
  const afterRefresh = await repository.save({ version: 7 });
  assert.deepStrictEqual(afterRefresh, { ok: true, revision: 6 });

  fake.failRead();
  const readFailure = await repository.load();
  assert.deepStrictEqual(readFailure, { ok: false, code: 'STORAGE' });
  assert.deepStrictEqual(repository.getRevision(), { ok: false, code: 'NOT_LOADED' },
    'Falha de leitura deve invalidar a revisão local para impedir gravação com snapshot possivelmente obsoleto.');
  assert.deepStrictEqual(await repository.save({ version: 8 }), { ok: false, code: 'NOT_LOADED' });
  const recoveredRead = await repository.load();
  assert.strictEqual(recoveredRead.state.version, 7);

  fake.badRevision();
  const badRevision = await repository.save({ version: 8 });
  assert.deepStrictEqual(badRevision, { ok: false, code: 'CORRUPT' },
    'O wrapper deve exigir exatamente uma revisão nova por commit.');
  assert.deepStrictEqual(repository.getRevision(), { ok: false, code: 'NOT_LOADED' });
  const recoveredCommit = await repository.load();
  assert.strictEqual(recoveredCommit.state.version, 8);

  assert.deepStrictEqual(await repository.lock(), { ok: true });
  assert.deepStrictEqual(repository.getRevision(), { ok: false, code: 'NOT_LOADED' });
  assert.deepStrictEqual(await repository.save({ version: 9 }), { ok: false, code: 'NOT_LOADED' });
  const unlocked = await repository.load();
  assert.strictEqual(unlocked.state.version, 8);

  const pendingSave = repository.save({ version: 9 });
  const lockPromise = repository.lock();
  assert.deepStrictEqual(await repository.save({ version: 10 }), { ok: false, code: 'LOCKED' },
    'New writes must be rejected as soon as lock is requested.');
  assert.deepStrictEqual(await pendingSave, { ok: true, revision: 8 },
    'A write accepted before lock is serialized before the lock boundary.');
  assert.deepStrictEqual(await lockPromise, { ok: true });
  assert.deepStrictEqual(repository.getRevision(), { ok: false, code: 'NOT_LOADED' });
  const unlockedAgain = await repository.load();
  assert.strictEqual(unlockedAgain.state.version, 9);

  const pendingLoad = repository.load();
  const lockAfterLoad = repository.lock();
  assert.deepStrictEqual(await pendingLoad, { ok: false, code: 'LOCKED' },
    'A read that has not started must not expose state after a lock request.');
  await lockAfterLoad;
  const afterReadLock = await repository.load();
  assert.strictEqual(afterReadLock.state.version, 9);

  const acceptedBeforeClose = repository.save({ version: 11 });
  const closePromise = repository.close();
  assert.deepStrictEqual(await repository.save({ version: 12 }), { ok: false, code: 'LOCKED' });
  assert.deepStrictEqual(await acceptedBeforeClose, { ok: true, revision: 9 });
  await closePromise;
  assert.deepStrictEqual(await repository.load(), { ok: false, code: 'LOCKED' });
  assert.deepStrictEqual(await repository.save({ version: 13 }), { ok: false, code: 'LOCKED' });
  console.log('PASS: encrypted state repository serializes async snapshots, preserves CAS conflicts and never reports uncommitted writes as saved.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
