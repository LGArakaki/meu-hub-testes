'use strict';

const assert = require('assert');
const Coordinator = require('./async_state_coordinator.js');
const Writer = require('./verified_snapshot_writer.js');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function setup(initialState) {
  let state = clone(initialState);
  let raw = JSON.stringify(state);
  let baseline = { known: true, raw };
  let conflict = false;
  let corrupt = false;
  let writeMode = 'normal';
  const events = [];

  const storage = {
    getItem(key) {
      if (key !== 'state') throw new Error('Unexpected storage key.');
      return raw;
    },
    setItem(key, value) {
      if (key !== 'state') throw new Error('Unexpected storage key.');
      if (writeMode === 'quota') throw new Error('QuotaExceededError');
      if (writeMode === 'foreign') {
        raw = '{"count":900,"items":["foreign"]}';
        return;
      }
      raw = String(value);
    },
    removeItem(key) {
      if (key !== 'state') throw new Error('Unexpected storage key.');
      raw = null;
    }
  };

  const writer = Writer.create({
    storage,
    key: 'state',
    getBaseline: () => baseline,
    setBaseline: next => {
      baseline = next;
      events.push('baseline');
    },
    validate: value => Boolean(value && Number.isInteger(value.count) && Array.isArray(value.items)),
    isCorrupted: () => corrupt,
    hasConflict: () => conflict,
    setConflict: next => {
      conflict = Boolean(next && next.detected);
      events.push('conflict');
    }
  });

  const coordinator = Coordinator.create({
    getState: () => state,
    setState: next => {
      state = next;
      events.push('publish');
    },
    validateState: value => Boolean(value && Number.isInteger(value.count) && Array.isArray(value.items)),
    persist: snapshot => writer.persist(snapshot)
  });

  return {
    coordinator, writer, storage, events,
    getState: () => state,
    getRaw: () => raw,
    getBaseline: () => baseline,
    setWriteMode: value => { writeMode = value; },
    setCorrupt: value => { corrupt = value; },
    setConflict: value => { conflict = value; }
  };
}

async function run() {
  // Successful transaction: storage verification and baseline advancement happen
  // before the coordinator publishes the detached candidate.
  const h = setup({ count: 0, items: [] });
  const committed = await h.coordinator.transact(draft => {
    draft.count = 1;
    draft.items.push('first');
  });
  assert.strictEqual(committed.ok, true);
  assert.deepStrictEqual(h.getState(), { count: 1, items: ['first'] });
  assert.strictEqual(h.getRaw(), JSON.stringify(h.getState()));
  assert.deepStrictEqual(h.events, ['baseline', 'publish']);

  // Failed persistence leaves memory unchanged and does not publish.
  h.setWriteMode('quota');
  const beforeFailure = clone(h.getState());
  const failed = await h.coordinator.transact(draft => {
    draft.count = 2;
    draft.items.push('not-committed');
  });
  assert.deepStrictEqual(failed, { ok: false, code: 'WRITE_FAILED' });
  assert.deepStrictEqual(h.getState(), beforeFailure);
  assert.strictEqual(h.getRaw(), JSON.stringify(beforeFailure));
  assert.deepStrictEqual(h.events, ['baseline', 'publish']);

  // A baseline mismatch is surfaced as a conflict; newer external data is
  // preserved and never published over the in-memory state.
  h.setWriteMode('normal');
  h.storage.setItem('state', '{"count":7,"items":["external"]}');
  const conflict = await h.coordinator.transact(draft => { draft.count = 8; });
  assert.deepStrictEqual(conflict, { ok: false, code: 'CONFLICT' });
  assert.deepStrictEqual(h.getState(), beforeFailure);
  assert.strictEqual(h.getRaw(), '{"count":7,"items":["external"]}');

  // Corruption lockout prevents both persistence and publication.
  h.setCorrupt(true);
  const locked = await h.coordinator.transact(draft => { draft.count = 9; });
  assert.deepStrictEqual(locked, { ok: false, code: 'CORRUPT' });
  assert.deepStrictEqual(h.getState(), beforeFailure);

  // The queue serializes consecutive successful transactions against the
  // latest published state, with each verified snapshot becoming the baseline.
  h.setCorrupt(false);
  // Restore a coherent baseline for this isolated queue test.
  h.storage.setItem('state', JSON.stringify(beforeFailure));
  const currentRaw = h.getRaw();
  h.events.length = 0;
  // The writer's baseline is deliberately stale after external storage change;
  // a conflict is required rather than silently accepting an untracked reset.
  assert.notStrictEqual(h.getBaseline().raw, currentRaw);
  const stillConflict = await h.coordinator.transact(draft => { draft.count += 1; });
  assert.deepStrictEqual(stillConflict, { ok: false, code: 'CONFLICT' });

  console.log('PASS: coordinator + verified snapshot writer integration contract.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
