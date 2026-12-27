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
  const adapter = {
    async read(store, id) {
      assert.strictEqual(store, 'app_state');
      assert.strictEqual(id, 'root');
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
      return { ok: true, revision };
    }
  };
  return {
    adapter,
    fail() { failNext = true; },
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

  await repository.close();
  assert.deepStrictEqual(await repository.load(), { ok: false, code: 'LOCKED' });
  assert.deepStrictEqual(await repository.save({ version: 8 }), { ok: false, code: 'LOCKED' });
  console.log('PASS: encrypted state repository serializes async snapshots, preserves CAS conflicts and never reports uncommitted writes as saved.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
