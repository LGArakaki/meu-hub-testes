'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = __dirname;
const sandbox = {
  console,
  Date,
  Math,
  JSON,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Error,
  Set,
  Map,
  Promise,
  Blob,
  ArrayBuffer,
  Uint8Array,
  localStorage: {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
  },
  document: { getElementById: () => null },
  window: {},
  module: { exports: {} }
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'calculations.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'storage.js'), 'utf8'), sandbox);

function evaluate(expression) {
  return vm.runInContext(expression, sandbox);
}

function run() {
  const globalBefore = evaluate('state.finance.finHistory.length');
  const draft = { finance: { finHistory: [] }, investments: [] };
  const before = { id: 'before', nested: { amount: 125.5 } };

  const entry = sandbox.appendFinHistoryToState(
    draft,
    'create_investment',
    'Investimento criado',
    before,
    {
      date: '2026-12-27',
      origin: 'Teste isolado',
      type: 'investment_created',
      entityType: 'investment',
      entityId: 'inv_test_1',
      prevValue: 0,
      newValue: 125.5,
      amount: '125.50',
      currency: 'JPY',
      refId: 'ref_test',
      note: 'registro de teste'
    }
  );

  assert.strictEqual(draft.finance.finHistory.length, 1);
  assert.strictEqual(entry.date, '2026-12-27');
  assert.strictEqual(entry.origin, 'Teste isolado');
  assert.strictEqual(entry.type, 'investment_created');
  assert.strictEqual(entry.entityType, 'investment');
  assert.strictEqual(entry.entityId, 'inv_test_1');
  assert.strictEqual(entry.prevValue, 0);
  assert.strictEqual(entry.newValue, 125.5);
  assert.strictEqual(entry.amount, 125.5);
  assert.strictEqual(entry.currency, 'JPY');
  assert.strictEqual(entry.refId, 'ref_test');
  assert.strictEqual(entry.note, 'registro de teste');
  assert.strictEqual(entry.action, 'create_investment');
  assert.strictEqual(entry.summary, 'Investimento criado');
  assert.strictEqual(evaluate('state.finance.finHistory.length'), globalBefore,
    'O helper explícito não pode alterar o estado global publicado.');

  before.nested.amount = 999;
  assert.strictEqual(draft.finance.finHistory[0].snapshotBefore.nested.amount, 125.5,
    'snapshotBefore precisa ser clonado para não acompanhar mutações posteriores.');

  const noFinance = {};
  sandbox.appendFinHistoryToState(noFinance, 'legacy_shape', 'estado sem finance', null, { date: '2026-01-01' });
  assert.ok(noFinance.finance && Array.isArray(noFinance.finance.finHistory));
  assert.strictEqual(noFinance.finance.finHistory.length, 1);

  const malformedHistory = { finance: { finHistory: {} } };
  sandbox.appendFinHistoryToState(malformedHistory, 'normalize_history', 'normalizado', null, {});
  assert.ok(Array.isArray(malformedHistory.finance.finHistory));
  assert.strictEqual(malformedHistory.finance.finHistory.length, 1);

  const capped = { finance: { finHistory: Array.from({ length: 300 }, (_, i) => ({ id: String(i) })) } };
  sandbox.appendFinHistoryToState(capped, 'newest', 'novo', null, { date: '2026-12-27' });
  assert.strictEqual(capped.finance.finHistory.length, 300, 'O limite histórico de 300 entradas deve ser preservado.');
  assert.strictEqual(capped.finance.finHistory[0].action, 'newest');
  assert.strictEqual(capped.finance.finHistory[1].id, '0');

  assert.throws(() => sandbox.appendFinHistoryToState(null, 'x', 'y'), /estado-alvo válido/);
  assert.throws(() => sandbox.appendFinHistoryToState([], 'x', 'y'), /estado-alvo válido/);

  // The legacy signature remains global-state based for all existing synchronous consumers.
  const legacyBefore = evaluate('state.finance.finHistory.length');
  sandbox.logFinHistory('legacy_action', 'legacy summary', null, { date: '2026-12-27', entityId: 'legacy_1' });
  assert.strictEqual(evaluate('state.finance.finHistory.length'), legacyBefore + 1);
  assert.strictEqual(evaluate('state.finance.finHistory[0].action'), 'legacy_action');
  assert.strictEqual(evaluate('state.finance.finHistory[0].entityId'), 'legacy_1');

  console.log('PASS: explicit finance history target isolation, field compatibility, snapshot cloning, 300-entry cap and legacy wrapper.');
}

run();
