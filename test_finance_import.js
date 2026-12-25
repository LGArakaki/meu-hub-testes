const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const backupCode = fs.readFileSync('backup.js', 'utf8');
const financeCode = fs.readFileSync('financas.js', 'utf8');

function extractFunction(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Função não encontrada: ' + startMarker);
  return source.slice(start, end).trim();
}

const dateHelper = extractFunction(backupCode, 'function isRealISODate(value) {', 'function validatePayslipStatementRecords');
const parser = extractFunction(financeCode, 'function parseStatementText(text, fileName = \'\') {', 'function reconcileStatementEntries');
const sandbox = vm.createContext({});
vm.runInContext(dateHelper + '\n' + parser, sandbox);

const parse = sandbox.parseStatementText;

const csv = parse(
  'data;descricao;valor\n31/12/2024;Compra válida;-10,50\n31/02/2024;Data impossível;-20,00\n29/02/2024;Ano bissexto;-30,00',
  'extrato.csv'
);
assert.strictEqual(csv.length, 2, 'CSV deve manter somente datas reais.');
assert.strictEqual(csv[0].date, '2024-12-31');
assert.strictEqual(csv[1].date, '2024-02-29');
assert.strictEqual(csv.invalidDateCount, 1, 'CSV deve contabilizar data inválida.');

const ofx = parse(
  '<OFX><BANKTRANLIST>' +
  '<STMTTRN><DTPOSTED>20240229120000[-3:GMT]</DTPOSTED><TRNAMT>-15.25<NAME>Compra válida</NAME></STMTTRN>' +
  '<STMTTRN><DTPOSTED>20240230120000[-3:GMT]</DTPOSTED><TRNAMT>-25.00<NAME>Data impossível</NAME></STMTTRN>' +
  '<STMTTRN><TRNAMT>-35.00<NAME>Sem data</NAME></STMTTRN>' +
  '</BANKTRANLIST></OFX>',
  'extrato.ofx'
);
assert.strictEqual(ofx.length, 1, 'OFX deve ignorar datas impossíveis ou ausentes.');
assert.strictEqual(ofx[0].date, '2024-02-29');
assert.strictEqual(ofx.invalidDateCount, 2, 'OFX deve contabilizar datas inválidas/ausentes.');

console.log('PASS: importação CSV/OFX rejeita datas impossíveis e não substitui datas ausentes pela data atual.');
