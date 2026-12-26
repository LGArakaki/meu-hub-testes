// Executar com: node test_payslip_validation.js
// Testa o validador de holerites real sem carregar a interface nem dados pessoais.

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('backup.js', 'utf8');

function extractFunction(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Função não encontrada: ' + startMarker);
  return source.slice(start, end).trim();
}

const code = [
  extractFunction('function validateBackupObjectArray(', 'function isRealISODate('),
  extractFunction('function isRealISODate(', 'function validatePayslipStatementRecords('),
  extractFunction('function validatePayslipStatementRecords(', 'function parseSchemaVersionParts(')
].join('\n\n');

// Compartilha Object.prototype para que fixtures plain-object do Node sejam válidas no sandbox.
const sandbox = vm.createContext({ Object });
vm.runInContext(code, sandbox);

const valid = {
  id: 'payslip-1',
  companyId: 'company-1',
  referenceMonth: '2024-02',
  currency: 'JPY',
  earnings: [{ description: 'Salário base', amount: 100.01 }],
  deductions: [{ description: 'Desconto', amount: 10 }],
  grossTotal: 100.01,
  deductionsTotal: 10,
  netTotal: 90.01,
  paymentDate: '2024-02-29',
  notes: 'Registro manual'
};

assert.strictEqual(sandbox.validatePayslipStatementRecords([valid]).ok, true,
  'Holerite válido com valores em centavos, como os persistidos pelo formulário, deve ser aceito.');

const invalidDate = { ...valid, paymentDate: '2023-02-29' };
assert.strictEqual(sandbox.validatePayslipStatementRecords([invalidDate]).ok, false,
  'Data impossível deve ser rejeitada.');

const invalidMonth = { ...valid, referenceMonth: '2024-13' };
assert.strictEqual(sandbox.validatePayslipStatementRecords([invalidMonth]).ok, false,
  'Mês fora do calendário deve ser rejeitado.');

const negativeLine = { ...valid, earnings: [{ description: 'Salário', amount: -1 }] };
assert.strictEqual(sandbox.validatePayslipStatementRecords([negativeLine]).ok, false,
  'Valor negativo em linha deve ser rejeitado.');

const nonFiniteLine = { ...valid, earnings: [{ description: 'Salário', amount: Infinity }] };
assert.strictEqual(sandbox.validatePayslipStatementRecords([nonFiniteLine]).ok, false,
  'Valor não finito deve ser rejeitado.');

const mismatchedTotals = { ...valid, netTotal: 91 };
assert.strictEqual(sandbox.validatePayslipStatementRecords([mismatchedTotals]).ok, false,
  'Totais divergentes devem ser rejeitados.');

const noEarnings = { ...valid, earnings: [] };
assert.strictEqual(sandbox.validatePayslipStatementRecords([noEarnings]).ok, false,
  'Holerite sem proventos deve ser rejeitado.');

const tooManyLines = { ...valid, earnings: Array.from({ length: 101 }, (_, i) => ({ description: 'Item ' + i, amount: 1 })) };
assert.strictEqual(sandbox.validatePayslipStatementRecords([tooManyLines]).ok, false,
  'Mais de 100 linhas por grupo deve ser rejeitado.');

console.log('PASS: validação semântica de holerites, calendário, valores, totais e limites de linhas.');
