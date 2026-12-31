const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const backupSource = fs.readFileSync(path.join(__dirname, '..', 'backup.js'), 'utf8');
const start = backupSource.indexOf('function validateJsonBackupTree(root)');
const end = backupSource.indexOf('function executeLegacyJsonRestore(', start);
assert.notEqual(start, -1, 'backup validators not found');
assert.notEqual(end, -1, 'backup validator boundary not found');

const validatorCode = backupSource.slice(start, end) +
  '\nreturn { validateLegacyJsonBackup };';
class EncoderStub {}
class DecoderStub {}

const { validateLegacyJsonBackup } = new Function(
  'CURRENT_SCHEMA_VERSION', 'TextEncoder', 'TextDecoder', validatorCode
)('3.8', EncoderStub, DecoderStub);

test('accepts legacy backups that do not contain the new market collections', () => {
  const result = validateLegacyJsonBackup({
    schemaVersion: '3.7',
    companies: [],
    finance: {
      investments: [{ id: 'legacy-asset', name: 'Ativo legado' }],
      investmentEvents: []
    }
  });
  assert.equal(result.ok, true);
});

test('accepts backups containing market operations, quotes and corporate actions', () => {
  const result = validateLegacyJsonBackup({
    schemaVersion: '3.8',
    companies: [],
    finance: {
      investments: [{ id: 'asset-1', valuationMode: 'market' }],
      investmentEvents: [],
      investmentOperations: [{ id: 'op-1', investmentId: 'asset-1', side: 'buy' }],
      investmentQuotes: [{ id: 'quote-1', investmentId: 'asset-1', price: 10 }],
      investmentCorporateActions: [{ id: 'action-1', investmentId: 'asset-1', type: 'split' }]
    }
  });
  assert.equal(result.ok, true);
});

test('rejects duplicate IDs inside the new investment collections', () => {
  const result = validateLegacyJsonBackup({
    schemaVersion: '3.8',
    companies: [],
    finance: {
      investments: [],
      investmentEvents: [],
      investmentOperations: [{ id: 'duplicate' }, { id: 'duplicate' }],
      investmentQuotes: [],
      investmentCorporateActions: []
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_FINANCE_ARRAY_ITEM');
});
