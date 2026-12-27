'use strict';

const assert = require('assert');
const { validateFinancialTransactions } = require('./financial_validation');

const valid = {
  accounts: [{ id: 'a1' }, { id: 'a2', archived: true }],
  transactions: [
    { id: 't1', type: 'expense', date: '2026-12-27', amount: 10.25, currency: 'BRL', accountId: 'a1' },
    { id: 't2', type: 'transfer', date: '2026-12-27T12:00:00', amount: 30000, currency: 'JPY', accountId: 'a1', toAccountId: 'a2', toAmount: 1000.01, toCurrency: 'BRL', fxFee: 300 },
    { id: 't3', type: 'investment_redemption', date: '2026-02-28', amount: 5, currency: 'JPY', accountId: null }
  ]
};
assert.deepStrictEqual(validateFinancialTransactions(valid), [], 'Dados financeiros válidos e contas arquivadas devem passar sem findings.');

const invalid = {
  accounts: [{ id: 'a1' }],
  transactions: [
    { id: 'bad1', type: 'expense', date: '2026-02-30', amount: 0, currency: 'BRL', accountId: 'missing' },
    { id: 'bad2', type: 'transfer', date: '2026-12-27', amount: 100.5, currency: 'JPY', accountId: 'a1', toAccountId: 'a1', toAmount: 0, toCurrency: 'JPY', fxFee: -1 },
    { id: 'bad3', type: 'income', date: '2026-12-27', amount: 10, currency: 'XYZ', accountId: 'a1' },
    { id: 'bad4', type: 'transfer', date: '2026-12-27', amount: 10, currency: 'JPY', accountId: 'a1' }
  ]
};
const before = JSON.stringify(invalid);
const findings = validateFinancialTransactions(invalid);
const codes = findings.map(x => x.code);
for (const code of [
  'INVALID_TRANSACTION_DATE',
  'INVALID_TRANSACTION_AMOUNT',
  'POSSIBLE_ORPHAN_ACCOUNT_REFERENCE',
  'CURRENCY_PRECISION_MISMATCH',
  'TRANSFER_SAME_ACCOUNT',
  'INVALID_TRANSFER_DESTINATION_AMOUNT',
  'INVALID_TRANSFER_FEE',
  'UNKNOWN_TRANSACTION_CURRENCY',
  'TRANSFER_ACCOUNT_REFERENCE_MISSING'
]) {
  assert.ok(codes.includes(code), 'Expected diagnostic finding: ' + code);
}
assert.strictEqual(JSON.stringify(invalid), before, 'Financial diagnostics must never mutate the supplied state.');
assert.strictEqual(findings.filter(x => x.code === 'POSSIBLE_ORPHAN_ACCOUNT_REFERENCE' && x.path === 'finance.transactions[0].accountId').length, 1,
  'The same relationship issue must not be emitted twice for one field.');
assert.deepStrictEqual(validateFinancialTransactions(null), []);
assert.deepStrictEqual(validateFinancialTransactions({ transactions: {} }), []);
console.log('PASS: financial transaction diagnostics are read-only and warn on malformed values, dates, currency precision and transfer references.');
