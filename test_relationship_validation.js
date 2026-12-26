'use strict';

const assert = require('assert');
const { validateStateRelationships } = require('./relationship_validation');

function codes(findings) {
  return findings.map(item => item.code);
}

const clean = {
  companies: [{ id: 'co1' }],
  records: [{ id: 'r1', companyId: 'co1' }],
  payments: [{ id: 'pay1', companyId: 'company-removed-before-legacy' }],
  paymentConferences: [{ id: 'conf1', recordId: 'old-record-snapshot' }],
  payslipStatements: [{ id: 'slip1', companyId: 'old-company', companyNameSnapshot: 'Empresa arquivada' }],
  history: [{ id: 'h1', companyId: 'removed-company' }],
  finance: {
    accounts: [{ id: 'acc1' }],
    transactions: [
      { id: 'tx1', accountId: 'deleted-account-legacy' },
      { id: 'tx2', invEventId: 'event-in-trash' },
      { id: 'tx3' }
    ],
    investments: [{ id: 'inv1' }],
    investmentEvents: [{ id: 'ev1', investmentId: 'inv1' }],
    cards: [{ id: 'card1' }],
    cardPurchases: [{ id: 'purchase1', cardId: 'card1' }],
    cardInvoicePayments: [{ id: 'cpay1', cardId: 'card1' }],
    finHistory: [{ id: 'fh1', entityId: 'removed-entity' }],
    trash: [{
      id: 'trash1',
      entityType: 'card',
      item: { id: 'card-deleted' },
      extra: { cardPurchases: [{ id: 'purchase-old', cardId: 'card-deleted' }] }
    }]
  }
};

const findings = validateStateRelationships(clean);
assert.deepStrictEqual(codes(findings), [], 'Referências históricas/legadas ambíguas não devem gerar falso positivo.');

// Every collection whose IDs are inventoried must report duplicates consistently.
const duplicatePaths = [
  'companies',
  'records',
  'payments',
  'paymentConferences',
  'payslipStatements',
  'finance.accounts',
  'finance.transactions',
  'finance.investments',
  'finance.investmentEvents',
  'finance.cards',
  'finance.cardPurchases',
  'finance.cardInvoicePayments'
];
for (const path of duplicatePaths) {
  const duplicate = JSON.parse(JSON.stringify(clean));
  const parts = path.split('.');
  const rows = parts.reduce((value, key) => value[key], duplicate);
  const duplicateIndex = rows.length;
  rows.push({ id: rows[0].id });
  const duplicateFindings = validateStateRelationships(duplicate);
  assert.ok(
    duplicateFindings.some(x => x.code === 'DUPLICATE_ID' && x.path === path + '[' + duplicateIndex + '].id' && x.severity === 'warning'),
    'A coleção ' + path + ' deve detectar ID duplicado como warning.'
  );
}

// Numeric and string IDs are distinct in the import validator and diagnostics.
const typedIds = {
  companies: [{ id: 1 }, { id: '1' }],
  finance: { cards: [], cardPurchases: [], cardInvoicePayments: [], investments: [], investmentEvents: [] }
};
assert.deepStrictEqual(validateStateRelationships(typedIds), [],
  'IDs numéricos e textuais com a mesma representação não devem ser confundidos como duplicados.');

// The three high-confidence active child-to-parent links remain warnings only.
const orphanChildren = JSON.parse(JSON.stringify(clean));
orphanChildren.finance.cardPurchases[0].cardId = 'missing-card';
orphanChildren.finance.cardInvoicePayments[0].cardId = 'missing-card-2';
orphanChildren.finance.investmentEvents[0].investmentId = 'missing-investment';
const orphanFindings = validateStateRelationships(orphanChildren);
assert.strictEqual(orphanFindings.filter(x => x.code === 'POSSIBLE_ORPHAN_REFERENCE').length, 3);
assert.ok(orphanFindings.every(x => x.severity === 'warning'));

// Missing optional collections and malformed rows must not crash or invent findings.
const partial = {
  finance: {
    cards: [],
    cardPurchases: [null, {}, { id: '', cardId: '' }, { id: 'p1' }],
    cardInvoicePayments: [],
    investments: [],
    investmentEvents: [null, {}, { id: 'ev2' }]
  }
};
assert.deepStrictEqual(validateStateRelationships(partial), []);

const missingParentIndex = JSON.parse(JSON.stringify(clean));
delete missingParentIndex.finance.cards;
assert.deepStrictEqual(validateStateRelationships(missingParentIndex), [],
  'Sem índice do pai, a primeira versão conservadora não deve inferir órfãos.');

// The diagnostic must never mutate the supplied state.
const before = JSON.stringify(orphanChildren);
validateStateRelationships(orphanChildren);
assert.strictEqual(JSON.stringify(orphanChildren), before, 'O diagnóstico não pode modificar o estado.');

assert.strictEqual(validateStateRelationships(null)[0].code, 'STATE_NOT_OBJECT');
assert.strictEqual(validateStateRelationships([])[0].code, 'STATE_NOT_OBJECT');
console.log('PASS: relationship diagnostics are read-only, cover inventoried IDs, and tolerate legacy/history references.');
