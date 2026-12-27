'use strict';

// Read-only diagnostics for financial transactions. Findings are warnings only;
// this module is intentionally not wired into backup import or restore.
const CURRENCY_PRECISION = { JPY: 0, BRL: 2, USD: 2, EUR: 2 };
const CURRENCY_ALIASES = {
  '¥': 'JPY', JPY: 'JPY', IEN: 'JPY', IENE: 'JPY',
  'R$': 'BRL', BRL: 'BRL',
  '$': 'USD', USD: 'USD', 'US$': 'USD',
  '€': 'EUR', EUR: 'EUR'
};

function validCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const date = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function numericValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function validateFinancialTransactions(finance) {
  const findings = [];
  if (!finance || typeof finance !== 'object' || Array.isArray(finance) || !Array.isArray(finance.transactions)) {
    return findings;
  }
  const accountIds = Array.isArray(finance.accounts)
    ? new Set(finance.accounts.filter(a => a && typeof a === 'object' && a.id !== undefined && a.id !== null && a.id !== '').map(a => String(a.id)))
    : null;
  const emitted = new Set();
  const add = (code, path, message) => {
    const key = code + '|' + path;
    if (emitted.has(key)) return;
    emitted.add(key);
    findings.push({ code, severity: 'warning', path, message });
  };
  const currencyCode = value => CURRENCY_ALIASES[String(value || '').trim().toUpperCase()] || null;
  const checkPrecision = (value, currency, path) => {
    const code = currencyCode(currency);
    if (!code) {
      if (currency !== undefined && currency !== null && String(currency).trim() !== '') {
        add('UNKNOWN_TRANSACTION_CURRENCY', path, 'Moeda não reconhecida pelo conjunto atual; revisar sem converter automaticamente.');
      }
      return;
    }
    const amount = numericValue(value);
    if (!Number.isFinite(amount)) return;
    const factor = 10 ** CURRENCY_PRECISION[code];
    const scaled = amount * factor;
    if (!Number.isFinite(scaled) || Math.abs(scaled - Math.round(scaled)) > 1e-7) {
      add('CURRENCY_PRECISION_MISMATCH', path, 'Valor contém casas decimais além da precisão conhecida da moeda.');
    }
  };

  finance.transactions.forEach((tx, index) => {
    const base = 'finance.transactions[' + index + ']';
    if (!tx || typeof tx !== 'object' || Array.isArray(tx)) {
      add('INVALID_TRANSACTION_ROW', base, 'Lançamento não é um objeto simples.');
      return;
    }
    const amount = numericValue(tx.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      add('INVALID_TRANSACTION_AMOUNT', base + '.amount', 'Valor deve ser numérico, finito e positivo.');
    }
    if (!validCalendarDate(tx.date)) {
      add('INVALID_TRANSACTION_DATE', base + '.date', 'Data ausente ou não representa uma data real no formato ISO.');
    }
    if (tx.currency !== undefined && tx.currency !== null && String(tx.currency).trim() !== '') {
      checkPrecision(tx.amount, tx.currency, base + '.amount');
    }

    const checkAccount = (field, required = false) => {
      const value = tx[field];
      const present = value !== undefined && value !== null && value !== '';
      if (required && !present) {
        add('TRANSFER_ACCOUNT_REFERENCE_MISSING', base + '.' + field, 'Transferência deve identificar a conta correspondente.');
        return;
      }
      if (present && accountIds && !accountIds.has(String(value))) {
        add('POSSIBLE_ORPHAN_ACCOUNT_REFERENCE', base + '.' + field, 'Conta referenciada não aparece na coleção, inclusive contas arquivadas.');
      }
    };

    if (tx.accountId !== undefined && tx.accountId !== null && tx.accountId !== '') {
      checkAccount('accountId');
    }
    if (tx.toAccountId !== undefined && tx.toAccountId !== null && tx.toAccountId !== '') {
      checkAccount('toAccountId');
    }

    if (tx.type === 'transfer') {
      checkAccount('accountId', true);
      checkAccount('toAccountId', true);
      if (tx.accountId !== undefined && tx.accountId !== null && tx.accountId !== '' &&
          tx.toAccountId !== undefined && tx.toAccountId !== null && tx.toAccountId !== '' &&
          String(tx.accountId) === String(tx.toAccountId)) {
        add('TRANSFER_SAME_ACCOUNT', base + '.toAccountId', 'Origem e destino da transferência devem ser contas diferentes.');
      }
      const hasToAmount = tx.toAmount !== undefined && tx.toAmount !== null && tx.toAmount !== '';
      const hasToCurrency = tx.toCurrency !== undefined && tx.toCurrency !== null && String(tx.toCurrency).trim() !== '';
      if (hasToAmount || hasToCurrency) {
        const toAmount = numericValue(tx.toAmount);
        if (!hasToAmount || !hasToCurrency || !Number.isFinite(toAmount) || toAmount <= 0) {
          add('INVALID_TRANSFER_DESTINATION_AMOUNT', base + '.toAmount', 'Valor de destino e moeda devem estar presentes e o valor deve ser positivo e finito.');
        } else {
          checkPrecision(tx.toAmount, tx.toCurrency, base + '.toAmount');
        }
      }
      if (tx.fxFee !== undefined && tx.fxFee !== null && tx.fxFee !== '') {
        const fee = numericValue(tx.fxFee);
        if (!Number.isFinite(fee) || fee < 0) {
          add('INVALID_TRANSFER_FEE', base + '.fxFee', 'Tarifa deve ser numérica, finita e não negativa.');
        } else if (fee > 0 && tx.currency) {
          checkPrecision(fee, tx.currency, base + '.fxFee');
        }
      }
    }
  });
  return findings;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { validateFinancialTransactions };
}
