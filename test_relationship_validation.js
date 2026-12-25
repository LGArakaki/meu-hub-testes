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

const duplicate = JSON.parse(JSON.stringify(clean));
duplicate.finance.accounts.push({ id: 'acc1' });
const duplicateFindings = validateStateRelationships(duplicate);
assert.ok(duplicateFindings.some(x => x.code === 'DUPLICATE_ID' && x.path === 'finance.accounts[1].id'));
assert.strictEqual(duplicateFindings.find(x => x.code === 'DUPLICATE_ID').severity, 'warning');

const orphanChildren = JSON.parse(JSON.stringify(clean));
orphanChildren.finance.cardPurchases[0].cardId = 'missing-card';
orphanChildren.finance.cardInvoicePayments[0].cardId = 'missing-card-2';
orphanChildren.finance.investmentEvents[0].investmentId = 'missing-investment';
const orphanFindings = validateStateRelationships(orphanChildren);
assert.strictEqual(orphanFindings.filter(x => x.code === 'POSSIBLE_ORPHAN_REFERENCE').length, 3);
assert.ok(orphanFindings.every(x => x.severity === 'warning'));

const before = JSON.stringify(orphanChildren);
validateStateRelationships(orphanChildren);
assert.strictEqual(JSON.stringify(orphanChildren), before, 'O diagnóstico não pode modificar o estado.');

assert.strictEqual(validateStateRelationships(null)[0].code, 'STATE_NOT_OBJECT');
console.log('PASS: relationship diagnostics remain read-only and tolerate ambiguous legacy/history references.');
