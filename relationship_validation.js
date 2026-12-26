'use strict';

/**
 * Conservative, read-only relationship diagnostics for Meu Hub state.
 *
 * This module intentionally does not mutate state and does not decide whether
 * an import/save must be blocked. Rules are limited to high-confidence
 * structural relationships; ambiguous historical links are left untouched.
 */
function validateStateRelationships(input) {
  const findings = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return [{ code: 'STATE_NOT_OBJECT', severity: 'error', path: '$', message: 'O estado deve ser um objeto.' }];
  }

  const add = (code, severity, path, message) => findings.push({ code, severity, path, message });
  const root = input;
  const finance = root.finance && typeof root.finance === 'object' && !Array.isArray(root.finance)
    ? root.finance
    : {};

  const collections = [
    ['companies', root.companies],
    ['records', root.records],
    ['payments', root.payments],
    ['paymentConferences', root.paymentConferences],
    ['payslipStatements', root.payslipStatements],
    ['finance.accounts', finance.accounts],
    ['finance.transactions', finance.transactions],
    ['finance.investments', finance.investments],
    ['finance.investmentEvents', finance.investmentEvents],
    ['finance.cards', finance.cards],
    ['finance.cardPurchases', finance.cardPurchases],
    ['finance.cardInvoicePayments', finance.cardInvoicePayments]
  ];

  const indexes = Object.create(null);
  for (const [path, rows] of collections) {
    if (!Array.isArray(rows)) continue;
    const seen = new Map();
    const ids = new Set();
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.id === undefined || row.id === null || row.id === '') return;
      const id = String(row.id);
      // Match the import validator's typed identity: numeric 1 and string "1"
      // are distinct legacy identifiers and must not be diagnosed as duplicates.
      const canonicalId = typeof row.id + ':' + id;
      if (seen.has(canonicalId)) {
        add('DUPLICATE_ID', 'warning', path + '[' + index + '].id',
          'ID duplicado na coleção ' + path + ' (primeira ocorrência no índice ' + seen.get(canonicalId) + ').');
      } else {
        seen.set(canonicalId, index);
      }
      // Keep string-normalized lookup for conservative legacy relationship matching.
      ids.add(id);
    });
    indexes[path] = ids;
  }

  const checkActiveParent = (childPath, rows, field, parentPath, parentLabel) => {
    if (!Array.isArray(rows)) return;
    const parentIds = indexes[parentPath];
    if (!parentIds) return;
    rows.forEach((row, index) => {
      if (!row || typeof row !== 'object' || row[field] === undefined || row[field] === null || row[field] === '') return;
      if (!parentIds.has(String(row[field]))) {
        add('POSSIBLE_ORPHAN_REFERENCE', 'warning', childPath + '[' + index + '].' + field,
          'Referência para ' + parentLabel + ' ausente na coleção ativa. Pode ser um vínculo legado ou histórico; revise antes de qualquer reparo.');
      }
    });
  };

  // These are operational child collections that the current delete-to-trash
  // handlers move together with their active parent. Findings remain warnings.
  checkActiveParent('finance.cardPurchases', finance.cardPurchases, 'cardId', 'finance.cards', 'cartão');
  checkActiveParent('finance.cardInvoicePayments', finance.cardInvoicePayments, 'cardId', 'finance.cards', 'cartão');
  checkActiveParent('finance.investmentEvents', finance.investmentEvents, 'investmentId', 'finance.investments', 'investimento');

  // Deliberately not checked here:
  // - transaction.accountId / toAccountId / invEventId (legacy and external flows)
  // - paymentConferences.recordId, Ponto company links and payslip companyId
  // - history/finHistory references and snapshots
  // - nested trash payloads (restoration packages)
  // Their semantics require further source and fixture review.

  return findings;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateStateRelationships };
}
