'use strict';

const assert = require('assert');
const Commit = require('./verified_storage_commit.js');

function harness(initial = 'previous') {
  const data = { state: initial };
  let behavior = {};
  let writes = 0;
  let reads = 0;
  const storage = {
    getItem(key) {
      reads++;
      if (behavior.foreignBeforeRollback && reads === 2) data[key] = behavior.foreignBeforeRollback;
      if (behavior.readThrowsAt === reads) throw new Error('read failed');
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      writes++;
      if (behavior.foreignOnFirstWrite && writes === 1) {
        data[key] = behavior.foreignOnFirstWrite;
        return;
      }
      if (behavior.mutateThenThrow && writes === 1) {
        data[key] = String(value);
        throw new Error('write failed after mutation');
      }
      if (behavior.throwOnWriteAt === writes) throw new Error('write denied');
      data[key] = String(value);
    },
    removeItem(key) {
      if (behavior.removeThrows) throw new Error('remove denied');
      delete data[key];
    }
  };
  return {
    storage, data,
    setBehavior(value) { behavior = value || {}; },
    getWrites() { return writes; }
  };
}

function run(name, fn) {
  try { fn(); console.log('PASS: ' + name); }
  catch (error) { console.error('FAIL: ' + name); console.error(error); process.exitCode = 1; }
}

run('verified write requires exact read-back', () => {
  const h = harness();
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.code, 'PERSISTED');
  assert.strictEqual(h.data.state, 'candidate');
});

run('write exception without mutation needs no rollback', () => {
  const h = harness();
  h.setBehavior({ throwOnWriteAt: 1 });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'WRITE_FAILED');
  assert.strictEqual(result.rollback, 'not_needed');
  assert.strictEqual(h.data.state, 'previous');
  assert.strictEqual(h.getWrites(), 1);
});

run('write exception after mutation performs verified conditional rollback', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'WRITE_FAILED');
  assert.strictEqual(result.rollback, 'confirmed');
  assert.strictEqual(h.data.state, 'previous');
  assert.strictEqual(h.getWrites(), 2);
});

run('foreign value is preserved and recovery is required', () => {
  const h = harness();
  h.setBehavior({ foreignOnFirstWrite: 'foreign-newer' });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'CONFLICT_DURING_ROLLBACK');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, 'foreign-newer');
  assert.strictEqual(h.getWrites(), 1);
});

run('competing value arriving before rollback guard is preserved', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true, foreignBeforeRollback: 'foreign-late' });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'CONFLICT_DURING_ROLLBACK');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, 'foreign-late');
  assert.strictEqual(h.getWrites(), 1);
});

run('rollback guard read failure never attempts destructive rollback', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true, readThrowsAt: 2 });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'ROLLBACK_GUARD_READ_FAILED');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, 'candidate');
  assert.strictEqual(h.getWrites(), 1);
});

run('verification read failure never triggers destructive rollback', () => {
  const h = harness();
  h.setBehavior({ readThrowsAt: 1 });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'VERIFY_READ_FAILED');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, 'candidate');
  assert.strictEqual(h.getWrites(), 1);
});

run('rollback failure is explicit and requires recovery', () => {
  const h = harness();
  h.setBehavior({ mutateThenThrow: true, throwOnWriteAt: 2 });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: 'previous' });
  assert.strictEqual(result.code, 'ROLLBACK_FAILED');
  assert.strictEqual(result.recoveryRequired, true);
  assert.strictEqual(h.data.state, 'candidate');
});

run('new-key rollback removes only the candidate it wrote', () => {
  const h = harness(null);
  h.setBehavior({ mutateThenThrow: true });
  const result = Commit.commit({ storage: h.storage, key: 'state', serialized: 'candidate', previousRaw: null });
  assert.strictEqual(result.rollback, 'confirmed');
  assert.strictEqual(h.data.state, undefined);
});

console.log('Verified storage commit tests completed.');
