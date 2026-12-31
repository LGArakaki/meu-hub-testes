'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const storageCode = fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8');
const docsCode = fs.readFileSync(path.join(__dirname, 'documentos.js'), 'utf8');
const financeCode = fs.readFileSync(path.join(__dirname, 'financas.js'), 'utf8');
const pontoCode = fs.readFileSync(path.join(__dirname, 'ponto.js'), 'utf8');
const swCode = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
const indexCode = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const appCode = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const fallbackCode = fs.readFileSync(path.join(__dirname, 'fallbacks.js'), 'utf8');
assert.ok(storageCode.includes("const STORAGE_KEY = 'meu_hub_testes_state_v1';"));
assert.ok(storageCode.includes("const IDB_NAME = 'meu_hub_testes_files_db_v1';"));
assert.ok(storageCode.includes("const DOCS_DB_NAME = 'meu_hub_testes_docs_db_v1';"));
assert.ok(storageCode.includes('async function migrateLegacyIndexedDBStore('));
assert.ok(storageCode.includes('targetStore.put(record)'));
assert.ok(storageCode.includes('legacy-documents-v1'));
assert.ok(storageCode.includes('legacy-payslips-v1'));

assert.ok(indexCode.includes('Content-Security-Policy'));
assert.ok(indexCode.includes("script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'"));
assert.ok(!indexCode.includes("script-src 'self' 'unsafe-inline'"), 'Inline script execution must remain blocked by CSP.');
assert.ok(!indexCode.includes('<script>'), 'Inline script block detected in index.html.');
assert.ok(indexCode.includes('fallbacks.js?v=1'));
assert.ok(fallbackCode.includes('window.lucide'));

assert.match(swCode, /const CACHE_NAME = 'meu-hub-testes-v\d+';/);
assert.ok(swCode.includes("const CDN_CACHE = 'meu-hub-testes-cdn-v3';"));
const visualCssAsset = (indexCode.match(/hub-visual-refresh\.css\?v=\d+/) || [])[0];
assert.ok(visualCssAsset, 'The progressive visual layer must be linked.');
assert.ok(swCode.includes("'./" + visualCssAsset + "'"), 'The progressive visual layer must be precached for offline use.');
assert.ok(indexCode.includes('data-hub-nav="view-dashboard"') && indexCode.includes('data-hub-nav="view-docs-hub"'));
assert.ok(indexCode.includes('data-hub-action="holerites"') && indexCode.includes('id="dash-date-label"'));
assert.ok(appCode.includes('function navigateHubMain(targetId)'));
assert.ok(appCode.includes("switchFinanceTab('holerites')"), 'The payslip shortcut must open the existing payslips module.');
assert.ok(swCode.includes("'./dashboard.js?v=50'") && swCode.includes("'./app.js?v=53'"));
assert.ok(swCode.includes("./verified_storage_commit.js?v=2"), 'Verified commit primitive must be precached for offline use.');
assert.ok(indexCode.includes('documentos.js?v=51'));
const storageAsset = (indexCode.match(/storage\.js\?v=\d+/) || [])[0];
assert.ok(storageAsset && swCode.includes('./' + storageAsset));
assert.ok(swCode.includes('./documentos.js?v=51'));
assert.ok(indexCode.includes('ponto.js?v=51'));
assert.ok(swCode.includes('./ponto.js?v=51'));
assert.ok(swCode.includes("'./financas.js?v=68'") && swCode.includes("'./documentos.js?v=51'"), 'Current navigation assets must be precached.');
assert.ok(indexCode.includes('id="form-market-investment-operation"') && indexCode.includes('id="modal-market-investment-operation"'), 'Market investment operation form and modal must exist in the DOM.');
assert.ok(financeCode.includes("const marketOperationForm = document.getElementById('form-market-investment-operation');") && financeCode.includes('if (marketOperationForm) marketOperationForm.addEventListener'), 'Market operation listener must be guarded against missing DOM.');
assert.ok(financeCode.includes('w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation'), 'Investment actions must have mobile-sized touch targets.');
assert.ok(financeCode.includes('pointer-events-none'), 'Investment icon graphics must not intercept button taps.');
assert.ok(financeCode.includes('invalidOperationCount') && financeCode.includes('Posição e rentabilidade ocultadas até a revisão do histórico.'), 'Invalid market trade history must be visibly flagged and must not display partial position values.');
assert.ok(!indexCode.includes('id="btn-dash-open-drawer"') && !indexCode.includes('id="btn-open-drawer"') && !indexCode.includes('id="btn-fin-open-drawer"') && !indexCode.includes('id="btn-docs-open-drawer"'), 'Duplicate hamburger buttons must remain removed.');
assert.ok(indexCode.includes('data-hub-nav="more"') && appCode.includes("if (targetId === 'more') {") && appCode.includes('openDrawer();'), 'The bottom Mais navigation must continue opening the side drawer.');
assert.ok(indexCode.indexOf('verified_storage_commit.js?v=2') < indexCode.indexOf(storageAsset), 'Commit primitive must load before storage.js.');

assert.ok(swCode.includes("k.startsWith('meu-hub-testes-')"));
assert.ok(!swCode.includes("k.startsWith('meu-hub-')"));


const sandbox = vm.createContext({ String, console, module: { exports: {} } });
vm.runInContext(storageCode, sandbox);
const escaped = vm.runInContext('esc(String.fromCharCode(34, 62, 60) + "img src=x onerror=alert(1)" + String.fromCharCode(62, 38, 39))', sandbox);
assert.strictEqual(escaped, '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&amp;&#39;', 'esc() must encode HTML-sensitive characters');

// Regression guards for dynamic HTML sinks fixed in this security pass.
for (const snippet of [
  'data-open-doc="${esc(r.id)}"',
  'data-doc-restore="${esc(r.id)}"',
  'data-doc-purge="${esc(r.id)}"',
  'data-doc-fav="${esc(r.id)}"',
  '<option value="${esc(c.id)}">${esc(c.name)}</option>'
]) assert.ok(docsCode.includes(snippet), `Missing escaped document template: ${snippet}`);
assert.ok(pontoCode.includes('class="text-xl font-extrabold">${esc(compInitials)}</span>'));
assert.ok(pontoCode.includes('data-cal-day="${esc(isoPrefix)}"'));
assert.strictEqual((pontoCode.match(/const ok = atomicStateUpdate\(/g) || []).length, 4,
  'As quatro ações de lixeira do Ponto devem verificar o resultado da persistência atômica.');
assert.strictEqual((pontoCode.match(/if \(!ok\) \{/g) || []).length >= 4, true,
  'As ações de lixeira devem interromper a interface quando a gravação atômica falhar.');
assert.ok(pontoCode.includes('Os dados foram preservados.'),
  'Falhas de persistência devem informar que os dados foram preservados.');
assert.ok(pontoCode.includes('version: 2,'), 'New company trash entries must identify the complete related-data package format.');
for (const snippet of [
  'paymentConferences: JSON.parse(JSON.stringify(compConferences))',
  'payslipStatements: JSON.parse(JSON.stringify(compPayslipStatements))',
  'financeTransactions: JSON.parse(JSON.stringify(compFinanceTransactions))',
  'st.paymentConferences = (st.paymentConferences || []).filter(item => item.companyId !== id)',
  'st.payslipStatements = (st.payslipStatements || []).filter(item => item.companyId !== id)',
  'paymentIds.has(item.linkedPaymentId)'
]) assert.ok(pontoCode.includes(snippet), `Company deletion must preserve/remove related records: ${snippet}`);



// Trash restore must reject identity collisions, incomplete linked packages, and keep the archived item on failure.
assert.ok(financeCode.includes('const hasIdCollision = (list, item) =>'));
assert.ok(financeCode.includes('hasLinkedIdCollision(st.finance[collection.name], collection.items)'));
assert.ok(financeCode.includes("!Array.isArray(entry.extra.investmentEvents)) return false;"),
  'Missing investment event package must block restoration.');
assert.ok(financeCode.includes("!Array.isArray(entry.extra.cardPurchases) || !Array.isArray(entry.extra.cardInvoicePayments)) return false;"),
  'Incomplete card package must block restoration.');
assert.ok(financeCode.includes("!Array.isArray(entry.extra.records) || !Array.isArray(entry.extra.payments)) return false;"),
  'Incomplete company package must block restoration.');
for (const snippet of [
  "Object.prototype.hasOwnProperty.call(entry.extra, 'version')",
  'if (hasPackageVersion && entry.extra.version !== 2) return false;',
  'entry.extra.paymentConferences !== undefined',
  'const isVersion2 = entry.extra.version === 2',
  '!Array.isArray(entry.extra.paymentConferences)',
  '!Array.isArray(entry.extra.payslipStatements)',
  '!Array.isArray(entry.extra.financeTransactions)',
  'hasLinkedIdCollision(st.paymentConferences || [], conferences)',
  'hasLinkedIdCollision(st.payslipStatements || [], payslipStatements)',
  'hasLinkedIdCollision((st.finance && st.finance.transactions) || [], financeTransactions)',
  'financeTransactions.some(item => !item.linkedPaymentId || !paymentIds.has(item.linkedPaymentId))',
  'st.paymentConferences.push(...conferences)',
  'st.payslipStatements.push(...payslipStatements)',
  'st.finance.transactions.push(...financeTransactions)'
]) assert.ok(financeCode.includes(snippet), `Company restoration must validate/restore the complete package: ${snippet}`);


assert.ok(financeCode.includes('hasLinkedIdCollision(st.finance.cardPurchases, purchases)'));
assert.ok(financeCode.includes('hasLinkedIdCollision(st.records, records)'));
assert.ok(financeCode.includes('hasLinkedIdCollision(st.payments, payments)'));
assert.ok(financeCode.includes('if (!collectionName) return false;'));
assert.ok(financeCode.includes('if (hasIdCollision(st.finance[collectionName], entry.item)) return false;'));
assert.ok(financeCode.includes('if (hasIdCollision(st.records, entry.item)'));
assert.ok(financeCode.includes('O item continua na lixeira.'));
assert.ok(/else\s*\{\s*return false;\s*\}\s*st\.trash/.test(financeCode),
  'Unknown trash entity types must remain in the trash.');


for (const snippet of [
  'data-edit-goal="${esc(g.id)}"',
  'data-del-goal="${esc(g.id)}"',
  '<option value="${esc(a.id)}">${esc(a.name)}</option>'
]) assert.ok(financeCode.includes(snippet), `Missing escaped finance template: ${snippet}`);
// Legacy localStorage values are copied once into the isolated test namespace without deleting originals.
const legacyRaw = JSON.stringify({ schemaVersion: '3.7', companies: [], records: [], finance: { accounts: [], transactions: [], investments: [] } });
const migrationMap = new Map([
  ['meu_ponto_empresas_v1', legacyRaw],
  ['meu_ponto_pin', JSON.stringify({ salt: [1, 2], hash: 'legacy-pin-hash' })],
  ['meu_ponto_sig', 'legacy-signature-payload']
]);
const migrationStorage = {
  getItem: (key) => migrationMap.has(key) ? migrationMap.get(key) : null,
  setItem: (key, value) => migrationMap.set(key, String(value)),
  removeItem: (key) => migrationMap.delete(key)
};
const migrationSandbox = vm.createContext({ String, console, localStorage: migrationStorage, window: {} });
vm.runInContext(storageCode, migrationSandbox);
assert.strictEqual(migrationMap.get('meu_hub_testes_state_v1'), legacyRaw);
assert.ok(migrationMap.has('meu_hub_testes_pin_v1'));
assert.strictEqual(migrationMap.get('meu_hub_testes_sig_v1'), 'legacy-signature-payload');
assert.strictEqual(migrationMap.get('meu_ponto_empresas_v1'), legacyRaw, 'Legacy state must remain untouched.');
assert.strictEqual(migrationMap.get('meu_ponto_pin'), JSON.stringify({ salt: [1, 2], hash: 'legacy-pin-hash' }));
assert.strictEqual(migrationMap.get('meu_ponto_sig'), 'legacy-signature-payload');
assert.strictEqual(migrationMap.get('meu_hub_testes_legacy_storage_migrated_v1'), '1');
assert.strictEqual(migrationMap.get('meu_hub_testes_signature_storage_migrated_v1'), '1');
// Legacy JSON backup validation rejects prototype-pollution keys and malformed list entries.
const backupCode = fs.readFileSync(path.join(__dirname, 'backup.js'), 'utf8');
sandbox.TextEncoder = TextEncoder;
sandbox.TextDecoder = TextDecoder;
vm.runInContext(backupCode, sandbox);
sandbox.inputJson = JSON.stringify({ schemaVersion: '3.8', companies: [{ id: 'c1', name: 'Empresa' }], records: [], finance: { accounts: [], transactions: [], investments: [] } });
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).ok', sandbox), true);
sandbox.inputJson = '{"schemaVersion":"3.8","companies":[{"id":"c1","name":"Empresa"}],"records":[],"finance":{"accounts":[{"id":"a1","__proto__":{"polluted":true}}],"transactions":[],"investments":[]}}';
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).code', sandbox), 'UNSAFE_JSON_TREE');
sandbox.inputJson = '{"schemaVersion":"3.8","companies":[{"id":"c1","name":"Empresa"}],"records":[null],"finance":{"accounts":[],"transactions":[],"investments":[]}}';
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).code', sandbox), 'INVALID_ARRAY_ITEM');
assert.strictEqual(Object.prototype.polluted, undefined);
assert.ok(backupCode.includes('25 * 1024 * 1024'), 'Legacy JSON import must enforce a size limit.');
sandbox.inputJson = JSON.stringify({ schemaVersion: '3.8', companies: [{ id: 'c1', name: 'Empresa' }], records: [], finance: { accounts: [], transactions: [], investments: [] }, payslipStatements: [{ id: 'ps1', companyId: 'c1', companyNameSnapshot: 'Empresa', employmentTypeSnapshot: 'outsourced', staffingAgencySnapshot: 'Agência Alfa', currency: 'JPY', referenceMonth: '2026-11', paymentDate: '2026-12-05', earnings: [{ id: 'e1', description: 'Salário base', amount: 250000 }], deductions: [{ id: 'd1', description: 'Seguro', amount: 15000 }], grossTotal: 250000, deductionsTotal: 15000, netTotal: 235000, notes: '' }] });
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).ok', sandbox), true);
sandbox.inputJson = JSON.stringify({ schemaVersion: '3.8', companies: [{ id: 'c1', name: 'Empresa' }], records: [], finance: { accounts: [], transactions: [], investments: [] }, payslipStatements: [{ id: 'ps1', companyId: 'c1', currency: 'JPY', referenceMonth: '2026-11', earnings: [{ description: 'Salário base', amount: 250000 }], deductions: [{ description: 'Seguro', amount: 15000 }], grossTotal: 250000, deductionsTotal: 15000, netTotal: 200000 }] });
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).code', sandbox), 'INVALID_PAYSLIP_STATEMENT');
assert.strictEqual(vm.runInContext('isRealISODate("2024-02-29")', sandbox), true, 'Leap day in a leap year must be accepted.');
assert.strictEqual(vm.runInContext('isRealISODate("2025-02-29")', sandbox), false, 'Leap day in a non-leap year must be rejected.');
assert.strictEqual(vm.runInContext('isRealISODate("2026-02-31")', sandbox), false, 'Impossible calendar dates must be rejected.');
assert.strictEqual(vm.runInContext('isRealISODate("2026-13-01")', sandbox), false, 'Invalid months must be rejected.');
assert.strictEqual(vm.runInContext('isRealISODate("2026-04-30")', sandbox), true, 'Valid month-end date must be accepted.');
sandbox.inputJson = JSON.stringify({ schemaVersion: '3.8', companies: [{ id: 'c1', name: 'Empresa' }], records: [], finance: { accounts: [], transactions: [], investments: [] }, payslipStatements: [{ id: 'ps2', companyId: 'c1', currency: 'JPY', referenceMonth: '2026-02', paymentDate: '2026-02-31', earnings: [{ description: 'Salário base', amount: 100 }], deductions: [], grossTotal: 100, deductionsTotal: 0, netTotal: 100 }] });
assert.strictEqual(vm.runInContext('validateLegacyJsonBackup(JSON.parse(inputJson)).code', sandbox), 'INVALID_PAYSLIP_STATEMENT', 'Legacy JSON must reject impossible payment dates.');
// Regression guards for remaining persisted/imported finance values rendered into HTML text or attributes.
for (const snippet of [
  '${esc(inv.rate)}% a.a.',
  '${esc(Number(inv.profitabilityPct).toFixed(1))}%',
  '${esc(inv.lastValuationDate)}',
  '${esc(d.dueDay)}',
  'Fecha dia ${esc(card.closingDay)} · Vence dia ${esc(card.dueDay)}',
  'Fatura ${esc(inv.ym)}',
  'venc. ${esc(inv.dueDate)}',
  'Meta (${esc(er.targetMonths)}m)',
  '${esc(er.estimatedMonthsToGoal)} mês(es)',
  '${esc(r.amount)}</span>'
]) assert.ok(financeCode.includes(snippet), `Missing contextual escaping for imported finance value: ${snippet}`);

assert.ok(docsCode.includes('${esc(valWarnTxt)}'), 'Imported document validity text must be escaped before HTML rendering.');

// The document preview URL is generated from a local Blob, not accepted as an arbitrary imported URL.
assert.ok(docsCode.includes('url: URL.createObjectURL(blob)'));
assert.ok(docsCode.includes('const thumbUrl = firstBlob ? URL.createObjectURL(firstBlob) :'));

console.log('PASS: HTML escaping helper and dynamic-attribute regression guards.');

// Payslip action controls must remain large enough for mobile touch and icon SVGs must not intercept taps.
assert.ok(financeCode.includes('data-print-payslip="${esc(item.id)}" title="Gerar PDF do holerite" aria-label="Gerar PDF do holerite" class="w-11 h-11') && financeCode.includes('data-edit-payslip="${esc(item.id)}" title="Editar holerite" aria-label="Editar holerite" class="w-11 h-11') && financeCode.includes('data-delete-payslip="${esc(item.id)}" title="Excluir holerite" aria-label="Excluir holerite" class="w-11 h-11'), 'Payslip PDF, edit and delete buttons must have mobile-friendly hit areas.');
assert.ok((financeCode.match(/data-lucide="(?:file-down|pencil|trash-2)" class="w-5 h-5 pointer-events-none"/g) || []).length >= 3, 'Payslip action icons must not intercept touch events.');
