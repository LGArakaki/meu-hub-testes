'use strict';

const assert = require('assert');
const Writer = require('./verified_snapshot_writer.js');

function harness(initialRaw = '{"version":1}') {
  const data = { state: initialRaw };
  const events = [];
  let writeCalls = 0;
  let readCalls = 0;
  let baseline = { known: true, raw: initialRaw };
  let corrupted = false;
  let conflict = false;
  let behavior = {};
  const storage = {
    getItem(key) {
      readCalls++;
      if (behavior.readThrows) throw new Error('read denied');
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      writeCalls++;
      if (behavior.foreignWriteOnSet) {
        data[key] = behavior.foreignWriteOnSet;
        return;
      }
      if (behavior.mutateThenThrow && writeCalls === 1) {
        data[key] = String(value);
        throw new Error('write interrupted after mutation');
      }
      if (behavior.writeThrows) throw new Error('quota');
      data[key] = String(value);
    },
    removeItem(key) {
      if (behavior.removeThrows) throw new Error('remove denied');
      delete data[key];
    }
  };
  const writer = Writer.create({
    storage,
    key: 'state',
    getBaseline: () => baseline,
    setBaseline: value => { baseline = value; events.push('baseline'); },
    validate: value => Boolean(value && typeof value === 'object' && !Array.isArray(value)),
    isCorrupted: () => corrupted,
    hasConflict: () => conflict,
    setConflict: value => { conflict = Boolean(value && value.detected); events.push('conflict'); }
  });
  return {
    writer, data, events, storage,
    setBehavior(value) { behavior = value || {}; },
    setCorrupted(value) { corrupted = value; },
    setConflict(value) { conflict = value; },
    setBaseline(value) { baseline = value; },
    getBaseline() { return baseline; },
    getReadCalls() { return readCalls; },
    hasConflict() { return conflict; }
  };
}

function run(name, fn) {
  try { fn(); console.log('PASS: ' + name); }
  catch (error) { console.error('FAIL: ' + name); console.error(error); process.exitCode = 1; }
}

run('corruption lockout does not touch storage', () => {
  const h = harness();
  h.setCorrupted(true);
  assert.strictEqual(h.writer.persist({ version: 2 }).code, 'CORRUPT');
  assert.strictEqual(h.data.state, '{"version":1}');
});

run('existing conflict blocks before write', () => {
  const h = harness();
  h.setConflict(true);
  assert.strictEqual(h.writer.persist({ version: 2 }).code, 'CONFLICT');
  assert.strictEqual(h.data.state, '{"version":1}');
});

run('unavailable read blocks before write', () => {
  const h = harness();
  h.setBehavior({ readThrows: true });
  assert.strictEqual(h.writer.persist({ version: 2 }).code, 'READ_FAILED');
  assert.strictEqual(h.events.length, 0);
});

run('unknown baseline is rejected', () => {
  const h = harness();
  h.setBaseline({ known: false, raw: null });
  assert.strictEqual(h.writer.persist({ version: 2 }).code, 'BASELINE_UNKNOWN');
});

run('baseline mismatch preserves newer raw value', () => {
  const h = harness();
  h.data.state = '{"version":9}';
  assert.strictEqual(h.writer.persist({ version: 2 }).code, 'CONFLICT');
  assert.strictEqual(h.data.state, '{"version":9}');
  assert.strictEqual(h.hasConflict(), true);
});

run('invalid state and uncloneable snapshots do not write', () => {
  const h = harness();
  assert.strictEqual(h.writer.persist([]).code, 'INVALID_STATE');
  const cyclic = {}; cyclic.self = cyclic;
  assert.strictEqual(h.writer.persist(cyclic).code, 'CLONE_FAILED');
  assert.strictEqual(h.getReadCalls(), 0, 'Invalid snapshots must be rejected before storage access.');
  assert.strictEqual(h.data.state, '{"version":1}');
});

run('successful write verifies exact bytes and advances baseline once', () => {
  const h = harness();
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.code, 'PERSISTED');
  assert.strictEqual(h.data.state, '{"version":2}');
  assert.deepStrictEqual(h.getBaseline(), { known: true, raw: '{"version":2}' });
  assert.strictEqual(h.events.filter(x => x === 'baseline').length, 1);
});

run('write exception without mutation leaves prior raw untouched', () => {
  const h = harness();
  h.setBehavior({ writeThrows: true });
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'WRITE_FAILED');
  assert.strictEqual(result.rollback, 'not_needed');
  assert.strictEqual(h.data.state, '{"version":1}');
});

run('write that mutates then throws is conditionally rolled back', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true });
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'WRITE_FAILED');
  assert.strictEqual(result.rollback, 'confirmed');
  assert.strictEqual(h.data.state, '{"version":1}');
});

run('foreign value is never overwritten during rollback', () => {
  const h = harness();
  h.setBehavior({ foreignWriteOnSet: '{"version":99}' });
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'CONFLICT_DURING_ROLLBACK');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, '{"version":99}');
  assert.strictEqual(h.hasConflict(), true);
});

run('rollback failure is explicit and requires recovery', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true, removeThrows: true });
  // A non-null previous value uses setItem for rollback; make that fail after the initial mutation.
  let writes = 0;
  const originalSet = h.storage.setItem;
  h.storage.setItem = (key, value) => {
    writes++;
    if (writes > 1) throw new Error('rollback denied');
    return originalSet(key, value);
  };
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'ROLLBACK_FAILED');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.hasConflict(), true);
});

run('verification read failure does not blindly roll back', () => {
  const h = harness();
  let reads = 0;
  h.storage.getItem = key => {
    reads++;
    if (reads > 1) throw new Error('verification read denied');
    return '{"version":1}';
  };
  const result = h.writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'ROLLBACK_UNVERIFIABLE');
  assert.strictEqual(result.recoveryRequired, true);
});

run('baseline update failure reports durable-but-unpublished state', () => {
  const h = harness();
  h.setBaseline = () => { throw new Error('baseline failure'); };
  // Recreate with a throwing baseline callback.
  const writer = Writer.create({
    storage: h.storage, key: 'state', getBaseline: h.getBaseline,
    setBaseline: () => { throw new Error('baseline failure'); },
    validate: value => Boolean(value && typeof value === 'object' && !Array.isArray(value))
  });
  const result = writer.persist({ version: 2 });
  assert.strictEqual(result.code, 'BASELINE_UPDATE_FAILED');
  assert.strictEqual(result.durable, true);
  assert.strictEqual(result.recoveryRequired, true);
});


run('writer clones the caller snapshot before validation and persistence', () => {
  const h = harness();
  const source = { version: 2, nested: { safe: true } };
  let validatedReference = null;
  const writer = Writer.create({
    storage: h.storage, key: 'state', getBaseline: h.getBaseline,
    setBaseline: h.setBaseline,
    validate: value => {
      validatedReference = value;
      return Boolean(value && value.nested && value.nested.safe);
    }
  });
  const result = writer.persist(source);
  assert.strictEqual(result.ok, true);
  assert.notStrictEqual(validatedReference, source);
  source.nested.safe = false;
  assert.strictEqual(h.data.state, '{"version":2,"nested":{"safe":true}}');
});
