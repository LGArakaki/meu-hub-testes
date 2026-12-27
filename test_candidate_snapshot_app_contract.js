'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Writer = require('./verified_snapshot_writer.js');
const Coordinator = require('./async_state_coordinator.js');

const root = __dirname;
const calcCode = fs.readFileSync(path.join(root, 'calculations.js'), 'utf8');
const commitCode = fs.readFileSync(path.join(root, 'verified_storage_commit.js'), 'utf8');
const storageCode = fs.readFileSync(path.join(root, 'storage.js'), 'utf8');

function makeHarness(initialRaw = null) {
  const raw = Object.create(null);
  if (initialRaw !== null) raw.meu_hub_testes_state_v1 = initialRaw;
  let quota = false;
  const localStorage = {
    getItem(key) { return Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : null; },
    setItem(key, value) {
      if (quota) {
        const error = new Error('Quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      raw[key] = String(value);
    },
    removeItem(key) { delete raw[key]; }
  };
  const sandbox = {
    console, Date, Math, JSON, Array, Object, String, Number, Boolean, RegExp,
    Error, Set, Map, Promise, Blob, ArrayBuffer, Uint8Array,
    localStorage, document: { getElementById: () => null },
    showToast: () => {}, window: {}, module: { exports: {} }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(calcCode, sandbox);
  vm.runInContext(commitCode, sandbox);
  vm.runInContext(storageCode, sandbox);

  const evalIn = expression => vm.runInContext(expression, sandbox);
  const writer = Writer.create({
    storage: localStorage,
    key: evalIn('STORAGE_KEY'),
    getBaseline: () => ({
      known: evalIn('storageInitialized'),
      raw: evalIn('lastKnownStorageRaw')
    }),
    setBaseline: next => {
      sandbox.__nextBaseline = next;
      evalIn('lastKnownStorageRaw = __nextBaseline.raw; storageInitialized = true;');
    },
    validate: value => {
      sandbox.__candidate = value;
      return evalIn('validateStateStructure(__candidate)') === true;
    },
    isCorrupted: () => evalIn('storageRecoveryState.corrupted'),
    hasConflict: () => evalIn('externalStorageConflict.detected'),
    setConflict: next => {
      sandbox.__nextConflict = next;
      evalIn("externalStorageConflict = { detected: Boolean(__nextConflict.detected), detectedAt: new Date().toISOString() };");
    }
  });
  const coordinator = Coordinator.create({
    getState: () => JSON.parse(evalIn('JSON.stringify(state)')),
    setState: next => {
      sandbox.__nextState = next;
      evalIn('state = __nextState;');
    },
    validateState: value => {
      sandbox.__candidate = value;
      return evalIn('validateStateStructure(__candidate)') === true;
    },
    persist: snapshot => writer.persist(snapshot)
  });
  return {
    sandbox, evalIn, localStorage, coordinator,
    raw: () => raw[evalIn('STORAGE_KEY')] ?? null,
    setQuota: value => { quota = Boolean(value); },
    replaceRaw: value => { raw[evalIn('STORAGE_KEY')] = value; },
    getState: () => JSON.parse(evalIn('JSON.stringify(state)'))
  };
}

async function run() {
  const h = makeHarness();
  const initial = h.getState();

  const saved = await h.coordinator.transact(draft => {
    draft.companies.push({ id: 'candidate-company', name: 'Candidate' });
  });
  assert.strictEqual(saved.ok, true);
  assert.strictEqual(h.getState().companies.length, 1);
  assert.strictEqual(JSON.parse(h.raw()).companies[0].id, 'candidate-company');

  h.setQuota(true);
  const beforeQuota = h.getState();
  const quotaResult = await h.coordinator.transact(draft => {
    draft.companies.push({ id: 'quota-company', name: 'Must not publish' });
  });
  assert.deepStrictEqual(quotaResult, { ok: false, code: 'WRITE_FAILED' });
  assert.deepStrictEqual(h.getState(), beforeQuota);
  assert.strictEqual(JSON.parse(h.raw()).companies.length, 1);

  h.setQuota(false);
  const foreignRaw = '{"companies":[],"external":"other-tab"}';
  h.replaceRaw(foreignRaw);
  const conflictResult = await h.coordinator.transact(draft => {
    draft.companies.push({ id: 'conflict-company', name: 'Must not overwrite' });
  });
  assert.deepStrictEqual(conflictResult, { ok: false, code: 'CONFLICT' });
  assert.deepStrictEqual(h.getState(), beforeQuota);
  assert.strictEqual(h.raw(), foreignRaw);

  assert.deepStrictEqual(initial.companies, []);

  const recovery = makeHarness('{invalid-json');
  const corruptedRaw = recovery.raw();
  const corruptedBackup = recovery.localStorage.getItem('meu_hub_testes_state_corrupted_backup_v1');
  assert.strictEqual(recovery.evalIn('storageRecoveryState.corrupted'), true);
  assert.strictEqual(corruptedBackup, corruptedRaw);

  recovery.setQuota(true);
  assert.strictEqual(recovery.evalIn('resetStateAfterRecovery()'), false);
  assert.strictEqual(recovery.evalIn('storageRecoveryState.corrupted'), true);
  assert.strictEqual(recovery.raw(), corruptedRaw);
  assert.strictEqual(recovery.localStorage.getItem('meu_hub_testes_state_corrupted_backup_v1'), corruptedBackup);

  recovery.setQuota(false);
  assert.strictEqual(recovery.evalIn('resetStateAfterRecovery()'), true);
  assert.strictEqual(recovery.evalIn('storageRecoveryState.corrupted'), false);
  assert.strictEqual(recovery.raw(), JSON.stringify(recovery.getState()));
  assert.strictEqual(recovery.localStorage.getItem('meu_hub_testes_state_corrupted_backup_v1'), null);
  console.log('PASS: recovery reset preserves corrupted source on failed commit and clears it only after verified success.');
  console.log('PASS: candidate snapshot writer + coordinator against real Meu Hub state validation and storage globals.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
