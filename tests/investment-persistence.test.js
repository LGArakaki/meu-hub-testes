const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const storageSource = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = storageSource.indexOf(startMarker);
  const end = storageSource.indexOf(endMarker, start);
  assert.notEqual(start, -1, 'source marker not found: ' + startMarker);
  assert.notEqual(end, -1, 'end marker not found: ' + endMarker);
  return storageSource.slice(start, end);
}

const migrationCode = [
  sourceBetween('function getDefaultState()', 'function loadState()'),
  sourceBetween('function validateStateStructure(obj)', 'function saveState('),
  'return { getDefaultState, migrateState, validateStateStructure };'
].join('\n');

const storageApi = new Function(
  'CURRENT_SCHEMA_VERSION',
  'normalizeCurrencyCode',
  'buildRateSnapshot',
  'classifyFinancialTransaction',
  migrationCode
)(
  '3.8',
  value => String(value || 'JPY').toUpperCase(),
  () => null,
  () => 'other'
);

const marketCollections = [
  'investmentOperations',
  'investmentQuotes',
  'investmentCorporateActions'
];

test('migration adds new market collections to legacy states without losing old records', () => {
  const legacy = {
    schemaVersion: '3.7',
    companies: [],
    records: [],
    finance: {
      baseCurrency: 'BRL',
      investments: [{ id: 'legacy-asset', name: 'Ativo antigo', currentValue: 250, currency: 'BRL' }],
      investmentEvents: [{ id: 'legacy-event', investmentId: 'legacy-asset', kind: 'aporte', amount: 100 }]
    }
  };

  const migrated = storageApi.migrateState(legacy);

  assert.equal(migrated.schemaVersion, '3.8');
  assert.equal(migrated.finance.investments[0].id, 'legacy-asset');
  assert.equal(migrated.finance.investments[0].currentValue, 250);
  assert.equal(migrated.finance.investmentEvents[0].id, 'legacy-event');
  for (const key of marketCollections) assert.deepEqual(migrated.finance[key], []);
  assert.equal(storageApi.validateStateStructure(migrated), true);
});

test('migration preserves existing market operations, quotes and corporate actions', () => {
  const state = {
    companies: [],
    records: [],
    finance: {
      investments: [{ id: 'asset-1', valuationMode: 'market', currency: 'BRL' }],
      investmentEvents: [],
      investmentOperations: [{ id: 'op-1', investmentId: 'asset-1', side: 'buy' }],
      investmentQuotes: [{ id: 'quote-1', investmentId: 'asset-1', price: 10 }],
      investmentCorporateActions: [{ id: 'action-1', investmentId: 'asset-1', type: 'split' }]
    }
  };

  const migrated = storageApi.migrateState(state);

  assert.equal(migrated.finance.investmentOperations[0].id, 'op-1');
  assert.equal(migrated.finance.investmentQuotes[0].id, 'quote-1');
  assert.equal(migrated.finance.investmentCorporateActions[0].id, 'action-1');
  assert.equal(storageApi.validateStateStructure(migrated), true);
});

test('state validation refuses missing market collections until migration runs', () => {
  const state = storageApi.getDefaultState();
  delete state.finance.investmentQuotes;
  assert.equal(storageApi.validateStateStructure(state), false);
  const migrated = storageApi.migrateState(state);
  assert.deepEqual(migrated.finance.investmentQuotes, []);
  assert.equal(storageApi.validateStateStructure(migrated), true);
});

test('default state initializes all market collections as empty arrays', () => {
  const state = storageApi.getDefaultState();
  for (const key of ['investmentEvents', ...marketCollections]) {
    assert.deepEqual(state.finance[key], []);
  }
});
