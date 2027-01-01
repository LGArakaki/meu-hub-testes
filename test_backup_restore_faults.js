// Testes de falha por etapa na restauração unificada e verificação do rollback.
// Executar com: node test_backup_restore_faults.js
// Usa backup.js real e adaptadores determinísticos para simular falhas sem dados reais.

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { webcrypto } = require('crypto');
const { Blob } = require('buffer');
const backupCode = fs.readFileSync(require('path').join(__dirname, 'backup.js'), 'utf8');
const documentsCode = fs.readFileSync(require('path').join(__dirname, 'documentos.js'), 'utf8');
assert.ok(backupCode.includes("const SIG_STORAGE_KEY = 'meu_hub_testes_sig_v1';"), 'backup deve usar a chave real da assinatura');
assert.ok(documentsCode.includes("localStorage.setItem('meu_hub_testes_sig_v1'"), 'módulo de documentos deve persistir a assinatura na mesma chave usada pelo backup');

function makeEnv() {
  const kv = new Map();
  const originalSignature = JSON.stringify([Array.from({ length: 16 }, (_, i) => i + 1), Array.from({ length: 12 }, (_, i) => i + 20), [1, 2, 3, 4]]);
  const newSignature = JSON.stringify([Array.from({ length: 16 }, (_, i) => i + 40), Array.from({ length: 12 }, (_, i) => i + 60), [9, 8, 7, 6]]);
  kv.set('meu_hub_testes_sig_v1', originalSignature);
  let docs = [{ id: 'doc-original', name: 'Documento original', pages: [new Blob(['original'], { type: 'text/plain' })] }];
  let payslips = [{ id: 'pay-original', companyId: 'company-original', name: 'Holerite original' }];
  let failNextDocsWrite = false, failNextPayslipsWrite = false, failNextSignatureWrite = false;
  let failSaveAfterWrite = false;
  let corruptDocsAfterNextWrite = false, corruptPayslipsAfterNextWrite = false;
  let docsWriteCount = 0, payslipsWriteCount = 0;
  let failDocsWriteOnCall = 0, failPayslipsWriteOnCall = 0;
  let failDocsReadAt = 0, docsReadCount = 0, failPayslipsRead = false, failRecoveryCopy = false;
  const events = [];
  const localStorage = {
    getItem(key) { return kv.has(key) ? kv.get(key) : null; },
    setItem(key, value) {
      if (key === 'meu_hub_testes_sig_v1' && failNextSignatureWrite) {
        failNextSignatureWrite = false;
        throw new Error('injected signature write failure');
      }
      kv.set(key, String(value));
    },
    removeItem(key) { kv.delete(key); }
  };
  const document = { getElementById() { return { classList: { contains: () => true, add: () => {}, remove: () => {} }, textContent: '' }; } };
  const ctx = vm.createContext({
    window: { isCriticalOpRunning: false, notifyCriticalOpFinished() {} }, localStorage, document,
    CURRENT_SCHEMA_VERSION: '3.8',
    STORAGE_KEY: 'meu_hub_testes_state_v1',
    console: { log() {}, warn() {}, error() {} }, showToast() {},
    state: { companies: [{ id: 'company-original', name: 'Estado original' }], records: [{ id: 'record-original' }] },
    storageRecoveryState: { corrupted: false, rawBackup: null, reason: '' },
    memoryDocsFallback: [], memoryPayslipsFallback: [], idbDocsTemporary: false, idbPayslipsTemporary: false,
    migrateState(value) { return value; }, saveState() {
      events.push('save-state');
      localStorage.setItem('meu_hub_testes_state_v1', JSON.stringify(ctx.state));
      if (failSaveAfterWrite) {
        failSaveAfterWrite = false;
        return false;
      }
      return true;
    },
    clearCorruptionState() { ctx.storageRecoveryState = { corrupted: false, rawBackup: null, reason: '' }; },
    applyTheme() {}, renderHome() {}, renderDashboard() {}, renderFinanceHub() {}, loadAndRenderDocs() {}, saveBackupMeta() {},
    Date, Math, JSON, Array, Object, Number, String, Boolean, Error, RegExp, Map, Set, Promise,
    Uint8Array, Uint32Array, DataView, TextEncoder, TextDecoder, Blob, crypto: webcrypto,
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} }, setTimeout, clearTimeout
  });
  ctx.listAllDocRecordsStrict = async () => {
    docsReadCount++;
    events.push('read-docs');
    if (failDocsReadAt && docsReadCount === failDocsReadAt) throw new Error('injected docs read failure');
    return docs.slice();
  };
  ctx.listAllPayslipRecordsStrict = async () => { events.push('read-payslips-strict'); if (failPayslipsRead) throw new Error('injected payslips read failure'); return payslips.slice(); };
  ctx.replaceAllDocsTransactional = async (items) => {
    events.push('write-docs');
    docsWriteCount++;
    if (failNextDocsWrite || docsWriteCount === failDocsWriteOnCall) { failNextDocsWrite = false; throw new Error('injected docs write failure'); }
    docs = items.slice();
    if (corruptDocsAfterNextWrite && docs.length) {
      corruptDocsAfterNextWrite = false;
      const first = docs[0];
      const pages = Array.isArray(first.pages) ? first.pages.slice() : [];
      if (pages[0] instanceof Blob) {
        const bytes = new Uint8Array(await pages[0].arrayBuffer());
        if (bytes.length) bytes[0] ^= 0x01;
        pages[0] = new Blob([bytes], { type: pages[0].type });
      }
      docs[0] = { ...first, pages, name: String(first.name || 'Documento') + ' adulterado' };
    }
    return docs.length;
  };
  ctx.replaceAllPayslipsTransactional = async (items) => {
    events.push('write-payslips');
    payslipsWriteCount++;
    if (failNextPayslipsWrite || payslipsWriteCount === failPayslipsWriteOnCall) { failNextPayslipsWrite = false; throw new Error('injected payslips write failure'); }
    payslips = items.slice();
    if (corruptPayslipsAfterNextWrite && payslips.length) {
      corruptPayslipsAfterNextWrite = false;
      payslips[0] = { ...payslips[0], name: String(payslips[0].name || 'Holerite') + ' adulterado' };
    }
    return payslips.length;
  };
  ctx.window.MeuHubRecoveryStore = {
    async createVerifiedCopy(blob, metadata) {
      events.push('recovery-copy-attempt');
      if (failRecoveryCopy) throw new Error('injected recovery copy failure');
      events.push('recovery-copy-verified');
      assert.ok(blob instanceof Blob, 'cópia de recuperação deve ser um Blob');
      assert.strictEqual(metadata && metadata.source, 'MHBK');
      return { id: 'recovery-test-id', status: 'verified' };
    }
  };
  vm.runInContext(backupCode, ctx);
  // O teste de restauração injeta a geração do artefato atual para isolar
  // o contrato de ordenação sem depender de APIs de download do navegador.
  ctx.createUnifiedEncryptedBackup = async (_pass, options) => {
    assert.strictEqual(options && options.returnBlob, true);
    events.push('create-recovery-backup');
    return new Blob(['MHBK2', new Uint8Array(40)]);
  };
  return {
    ctx, kv, events, originalSignature, newSignature, getDocs: () => docs, getPayslips: () => payslips,
    failDocsWrite() { failNextDocsWrite = true; },
    failDocsWriteOnCall(call) { failDocsWriteOnCall = call; },
    failPayslipsWriteOnCall(call) { failPayslipsWriteOnCall = call; },
    failPayslipsWrite() { failNextPayslipsWrite = true; },
    failSignatureWrite() { failNextSignatureWrite = true; },
    corruptDocsAfterNextWrite() { corruptDocsAfterNextWrite = true; },
    corruptPayslipsAfterNextWrite() { corruptPayslipsAfterNextWrite = true; },
    failDocsReadDuringVerification() { failDocsReadAt = docsReadCount + 1; },
    failPayslipsReadDuringSnapshot() { failPayslipsRead = true; },
    failSaveAfterWrite() { failSaveAfterWrite = true; },
    failRecoveryCopy() { failRecoveryCopy = true; }
  };
}

async function makeBackup(env, stateOverride = null, trailingBytes = 0, docsFixture = [], payslipsFixture = null, omitFields = []) {
  const encoder = new TextEncoder();
  const docBinaryParts = [];
  const docMetadata = docsFixture.map(({ record, pages }) => ({
    ...record,
    pages: pages.map(page => {
      if (!page) return 0;
      const bytes = encoder.encode(page.bytes);
      docBinaryParts.push(bytes);
      return bytes.byteLength;
    }),
    pageTypes: pages.map(page => page ? page.type : null)
  }));
  const payload = {
    version: 2,
    state: stateOverride || { companies: [{ id: 'company-restored', name: 'Estado restaurado' }], records: [{ id: 'record-restored' }] },
    payslips: payslipsFixture || [{ id: 'pay-restored', companyId: 'company-restored', name: 'Holerite restaurado' }],
    docs: docMetadata, extras: { encryptedSignature: env.newSignature }
  };
  for (const field of omitFields) delete payload[field];
  const json = encoder.encode(JSON.stringify(payload));
  const body = await new Blob([new Uint32Array([json.length]), json, ...docBinaryParts]).arrayBuffer();
  const bodyWithTrailing = trailingBytes > 0
    ? await new Blob([body, new Uint8Array(trailingBytes).fill(0xA5)]).arrayBuffer()
    : body;
  const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-256', bodyWithTrailing));
  const plain = await new Blob([digest, bodyWithTrailing]).arrayBuffer();
  const salt = webcrypto.getRandomValues(new Uint8Array(16)), iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await env.ctx.deriveAesKey('FaultTest123', salt);
  const cipher = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return new Blob(['MHBK2', salt, iv, cipher], { type: 'application/octet-stream' });
}

async function testRecoveryCopyFailureBlocksRestore() {
  const env = makeEnv();
  const backup = await makeBackup(env);
  env.failRecoveryCopy();
  await assert.rejects(
    () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
    /injected recovery copy failure/
  );
  assert.ok(!env.events.some(event => event.startsWith('write-') || event === 'save-state'),
    'falha na cópia independente deve bloquear todas as escritas operacionais');
  await assertOriginalDataRestored(env, 'falha na cópia independente');
  console.log('PASS: falha na cópia independente bloqueia a restauração antes de qualquer escrita');
}

async function assertOriginalDataRestored(env, label) {
  const restoredState = JSON.parse(vm.runInContext('JSON.stringify(state)', env.ctx));
  assert.deepStrictEqual(restoredState, {
    companies: [{ id: 'company-original', name: 'Estado original' }],
    records: [{ id: 'record-original' }]
  }, label + ': conteúdo integral do state principal');
  const docs = env.getDocs();
  assert.deepStrictEqual(docs.map(({ id, name, pages }) => ({ id, name, pageCount: pages.length })), [
    { id: 'doc-original', name: 'Documento original', pageCount: 1 }
  ], label + ': metadados completos dos documentos');
  assert.strictEqual(await docs[0].pages[0].text(), 'original', label + ': bytes do anexo original');
  assert.strictEqual(docs[0].pages[0].type, 'text/plain', label + ': MIME do anexo original');
  assert.deepStrictEqual(env.getPayslips(), [
    { id: 'pay-original', companyId: 'company-original', name: 'Holerite original' }
  ], label + ': conteúdo integral dos holerites');
  assert.strictEqual(env.kv.get('meu_hub_testes_sig_v1'), env.originalSignature, label + ': assinatura');
}

async function run() {
  await testRecoveryCopyFailureBlocksRestore();
  {
    const env = makeEnv();
    const backupPayload = {
      exportedAt: '2026-12-31T12:00:00.000Z',
      state: {
        schemaVersion: '3.8',
        companies: [{ id: 'co-1' }],
        records: [{ id: 'r-1' }, { id: 'r-2' }],
        finance: { accounts: [{ id: 'a-1' }], transactions: [{ id: 't-1' }, { id: 't-2' }] }
      },
      docs: [{ id: 'd-1', pages: [12, 0, 30] }],
      payslips: [{ id: 'p-1' }, { id: 'p-2' }],
      extras: { encryptedSignature: env.newSignature }
    };
    const currentSnapshot = {
      state: {
        companies: [{ id: 'old-co-1' }, { id: 'old-co-2' }],
        records: [{ id: 'old-r-1' }],
        finance: { accounts: [{ id: 'old-a-1' }, { id: 'old-a-2' }], transactions: [] }
      },
      docs: [{ id: 'old-d-1', pages: [new Blob(['one']), new Blob(['two'])] }],
      payslips: [{ id: 'old-p-1' }],
      signaturePresent: true,
      fileSize: 4096
    };
    const preview = JSON.parse(JSON.stringify(
      env.ctx.buildRestoreImpactPreview('MHBK', backupPayload, currentSnapshot)
    ));
    assert.strictEqual(preview.scope, 'state-documents-payslips');
    assert.strictEqual(preview.collections.companies.backupCount, 1);
    assert.strictEqual(preview.collections.companies.currentCount, 2);
    assert.strictEqual(preview.collections.records.backupCount, 2);
    assert.strictEqual(preview.finance.accounts.backupCount, 1);
    assert.strictEqual(preview.finance.transactions.currentCount, 0);
    assert.deepStrictEqual(preview.documents, {
      backupCount: 1, backupPagesCount: 2, currentCount: 1, currentPagesCount: 2, effect: 'replace'
    });
    assert.deepStrictEqual(preview.payslips, { backupCount: 2, currentCount: 1, effect: 'replace' });
    assert.deepStrictEqual(preview.signature, { backupIncluded: true, currentPresent: true, effect: 'replace' });
    assert.strictEqual(preview.totalBytes, 4096);
    const impactMessage = env.ctx.formatRestoreImpactPreviewMessage(preview);
    assert.ok(impactMessage.includes('Empresas: backup 1 | atual 2'));
    assert.ok(impactMessage.includes('Documentos: backup 1 | atual 1'));
    assert.ok(impactMessage.includes('HOLERITES'));
    assert.ok(impactMessage.includes('Se cancelar, nenhum dado será alterado.'));
    assert.ok(impactMessage.includes('\n'), 'a prévia deve apresentar seções em linhas separadas');
    assert.strictEqual(currentSnapshot.state.companies.length, 2, 'a prévia não deve alterar o estado atual');
    console.log('PASS: prévia MHBK resume contagens e substituição sem expor dados nem alterar o estado');
  }
  {
    const env = makeEnv();
    const jsonPayload = {
      schemaVersion: '3.8',
      companies: [{ id: 'json-co' }],
      records: [{ id: 'json-record' }]
    };
    const preview = JSON.parse(JSON.stringify(env.ctx.buildRestoreImpactPreview('JSON', jsonPayload, {
      state: { companies: [{ id: 'old-co' }], records: [{ id: 'old-record' }, { id: 'old-record-2' }] },
      docs: [{ id: 'existing-doc' }],
      payslips: [{ id: 'existing-pay' }],
      signaturePresent: true,
      fileSize: 512
    })));
    assert.strictEqual(preview.scope, 'state-only');
    assert.strictEqual(preview.collections.companies.backupCount, 1);
    assert.strictEqual(preview.collections.records.currentCount, 2);
    assert.deepStrictEqual(preview.documents, {
      backupCount: null, backupPagesCount: null, currentCount: 1, currentPagesCount: 0, effect: 'preserve'
    });
    assert.deepStrictEqual(preview.payslips, { backupCount: null, currentCount: 1, effect: 'preserve' });
    assert.deepStrictEqual(preview.signature, { backupIncluded: false, currentPresent: true, effect: 'preserve' });
    assert.ok(preview.warnings[0].includes('somente os dados principais'));
    const jsonImpactMessage = env.ctx.formatRestoreImpactPreviewMessage(preview);
    assert.ok(jsonImpactMessage.includes('backup JSON'));
    assert.ok(jsonImpactMessage.includes('será preservado'));
    assert.ok(jsonImpactMessage.includes('Documentos: backup não informado | atual 1'));
    assert.ok(jsonImpactMessage.includes('ATENÇÃO: Este JSON substitui somente os dados principais'));
    console.log('PASS: prévia JSON deixa explícito que documentos, holerites e assinatura são preservados');
  }
  {
    const env = makeEnv();
    assert.throws(() => env.ctx.buildRestoreImpactPreview('UNKNOWN', {}, {}), /Formato de restauração não reconhecido/);
    assert.throws(() => env.ctx.buildRestoreImpactPreview('MHBK', null, {}), /Payload inválido/);
    assert.throws(
      () => env.ctx.buildRestoreImpactPreview('MHBK', { state: { companies: [] }, docs: [] }, {}),
      /Backup MHBK incompleto: campo "payslips" ausente ou inválido/
    );
    assert.throws(
      () => env.ctx.buildRestoreImpactPreview('MHBK', { state: { companies: [] }, payslips: [] }, {}),
      /Backup MHBK incompleto: campo "docs" ausente ou inválido/
    );
    console.log('PASS: prévia rejeita formato/payload inválido e MHBK sem coleções obrigatórias');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    let confirmation = null;
    env.ctx.openConfirm = (title, message, onConfirm) => {
      confirmation = { title, message, onConfirm };
    };
    const result = await env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123');
    assert.strictEqual(result.stage, 'confirmation-required');
    assert.ok(confirmation, 'a restauração deve solicitar confirmação da prévia');
    assert.strictEqual(confirmation.title, 'Revisar impacto da restauração');
    assert.ok(confirmation.message.includes('Documentos: backup 0'));
    assert.ok(confirmation.message.includes('HOLERITES'));
    assert.strictEqual(typeof confirmation.onConfirm, 'function');
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'nenhum dado pode ser gravado antes da confirmação da prévia');
    await assertOriginalDataRestored(env, 'prévia antes da confirmação');
    console.log('PASS: restauração apresenta prévia e não grava dados antes da confirmação');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env, null, 0, [], null, ['docs']);
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Backup MHBK incompleto: campo "docs" ausente ou inválido/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'MHBK sem docs deve ser rejeitado antes de qualquer gravação');
    await assertOriginalDataRestored(env, 'MHBK sem campo docs');
    console.log('PASS: restauração rejeita MHBK sem docs sem alterar dados atuais');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env, null, 0, [], null, ['payslips']);
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Backup MHBK incompleto: campo "payslips" ausente ou inválido/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'MHBK sem payslips deve ser rejeitado antes de qualquer gravação');
    await assertOriginalDataRestored(env, 'MHBK sem campo payslips');
    console.log('PASS: restauração rejeita MHBK sem payslips sem alterar dados atuais');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.ctx.idbDocsTemporary = true;
    env.ctx.memoryDocsFallback = [{ id: 'doc-temporary', name: 'Documento apenas em memória' }];
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Armazenamento temporário detectado/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')), 'armazenamento de documentos degradado deve bloquear antes de qualquer gravação');
    assert.strictEqual(env.ctx.memoryDocsFallback[0].id, 'doc-temporary', 'fallback temporário de documentos deve permanecer intacto');
    await assertOriginalDataRestored(env, 'bloqueio por fallback temporário de documentos');
    console.log('PASS: restauração criptografada bloqueia sem alterar dados quando documentos estão em armazenamento temporário');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.ctx.idbPayslipsTemporary = true;
    env.ctx.memoryPayslipsFallback = [{ id: 'pay-temporary', companyId: 'company-original', name: 'Holerite apenas em memória' }];
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Armazenamento temporário detectado/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')), 'armazenamento de holerites degradado deve bloquear antes de qualquer gravação');
    assert.strictEqual(env.ctx.memoryPayslipsFallback[0].id, 'pay-temporary', 'fallback temporário de holerites deve permanecer intacto');
    await assertOriginalDataRestored(env, 'bloqueio por fallback temporário de holerites');
    console.log('PASS: restauração criptografada bloqueia sem alterar dados quando holerites estão em armazenamento temporário');
  }
  {
    const env = makeEnv();
    const docsFixture = [{
      record: { id: 'doc-restored', name: 'Documento restaurado', category: 'Pessoais' },
      pages: [{ bytes: 'A'.repeat(1024 * 1024 + 17), type: 'text/plain' }]
    }];
    const backup = await makeBackup(env, null, 0, docsFixture);
    env.corruptDocsAfterNextWrite();
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Conferência integral de metadados e bytes dos documentos/
    );
    await assertOriginalDataRestored(env, 'detecção de adulteração de bytes após gravação de documentos');
    console.log('PASS: restauração detecta alteração de metadados/bytes de documento após gravação e executa rollback');
  }
  {
    const env = makeEnv();
    const payslipsFixture = [{
      id: 'pay-restored', companyId: 'company-restored', name: 'Holerite restaurado',
      dataUrl: 'data:image/png;base64,AAECAw==', type: 'image/png', size: 4
    }];
    const backup = await makeBackup(env, null, 0, [], payslipsFixture);
    env.corruptPayslipsAfterNextWrite();
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Conferência integral do conteúdo dos holerites/
    );
    await assertOriginalDataRestored(env, 'detecção de adulteração de conteúdo de holerite após gravação');
    console.log('PASS: restauração detecta alteração de metadados/conteúdo de holerite após gravação e executa rollback');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env, null, 7);
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /bytes excedentes ou dados não referenciados/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'backup com bytes excedentes deve ser rejeitado antes de qualquer gravação');
    await assertOriginalDataRestored(env, 'rejeição de bytes excedentes');
    console.log('PASS: restauração MHBK rejeita bytes excedentes antes de alterar qualquer dado');
  }
  {
    const env = makeEnv();
    const duplicateState = {
      schemaVersion: '3.8',
      companies: [{ id: 'company-1', name: 'Empresa' }],
      records: [{ id: 'duplicate-record' }, { id: 'duplicate-record' }]
    };
    const backup = await makeBackup(env, duplicateState);
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Estado do backup inválido: Identificador duplicado/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'backup com IDs duplicados deve ser rejeitado antes de qualquer gravação');
    await assertOriginalDataRestored(env, 'rejeição de IDs duplicados');
    console.log('PASS: restauração MHBK rejeita IDs duplicados antes de alterar qualquer dado');
  }
  {
    const env = makeEnv();
    const emptyIdState = {
      schemaVersion: '3.8',
      companies: [{ id: 'company-1', name: 'Empresa' }],
      finance: { transactions: [{ id: '   ' }] }
    };
    const backup = await makeBackup(env, emptyIdState);
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /Estado do backup inválido: Identificador vazio/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'backup com ID vazio deve ser rejeitado antes de qualquer gravação');
    await assertOriginalDataRestored(env, 'rejeição de ID vazio');
    console.log('PASS: restauração MHBK rejeita IDs vazios antes de alterar qualquer dado');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.ctx.storageRecoveryState = { corrupted: true, rawBackup: '{preserved-corrupt-source', reason: 'fixture corruption' };
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /estado principal está sinalizado como corrompido/
    );
    assert.ok(!env.events.some(event => event.startsWith('write-')),
      'estado principal corrompido deve bloquear antes de qualquer escrita operacional');
    assert.strictEqual(env.ctx.storageRecoveryState.corrupted, true);
    assert.strictEqual(env.ctx.storageRecoveryState.rawBackup, '{preserved-corrupt-source');
    await assertOriginalDataRestored(env, 'bloqueio preventivo por corrupção prévia');
    console.log('PASS: restauração é bloqueada quando o estado principal já está corrompido');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.failPayslipsWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true), /Restauração revertida/);
    await assertOriginalDataRestored(env, 'falha na gravação de holerites');
    console.log('PASS: falha após gravar estado principal restaura state e preserva anexos/assinatura');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.failDocsWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true), /Restauração revertida/);
    await assertOriginalDataRestored(env, 'falha na gravação de documentos');
    console.log('PASS: falha após gravar holerites reverte state, holerites e documentos');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.failSignatureWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true), /Restauração revertida/);
    await assertOriginalDataRestored(env, 'falha na gravação da assinatura');
    console.log('PASS: falha ao gravar assinatura reverte todos os componentes anteriores');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.failDocsReadDuringVerification();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true), /IndexedDB indisponível/);
    await assertOriginalDataRestored(env, 'falha ao capturar snapshot');
    assert.ok(!env.events.some(event => event.startsWith('write-')), 'nenhuma store deve ser alterada se o snapshot falhar');
    console.log('PASS: falha ao capturar snapshot de documentos cancela restauração antes de qualquer gravação');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    env.failPayslipsReadDuringSnapshot();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true), /IndexedDB indisponível/);
    await assertOriginalDataRestored(env, 'falha ao capturar snapshot de holerites');
    assert.ok(!env.events.some(event => event.startsWith('write-')), 'nenhuma store deve ser alterada se o snapshot de holerites falhar');
    console.log('PASS: falha ao capturar snapshot estrito de holerites cancela restauração antes de qualquer gravação');
  }
  {
    const env = makeEnv(), backup = await makeBackup(env);
    // A gravação dos documentos da restauração funciona; a segunda chamada
    // corresponde ao rollback e falha deliberadamente.
    env.failDocsWriteOnCall(2);
    env.failSignatureWrite();
    await assert.rejects(
      () => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123', true),
      /rollback automático NÃO pôde ser concluído integralmente para: documentos/
    );
    assert.strictEqual(vm.runInContext('state.companies[0].id', env.ctx), 'company-original',
      'falha no rollback deve ao menos restaurar state principal');
    assert.deepStrictEqual(env.getPayslips(), [
      { id: 'pay-original', companyId: 'company-original', name: 'Holerite original' }
    ], 'falha no rollback de documentos não deve ocultar a recuperação dos holerites');
    assert.strictEqual(env.getDocs().length, 0,
      'fixture confirma que documentos permaneceram no estado restaurado vazio após falha do rollback');
    console.log('PASS: falha durante rollback é explicitamente reportada como recuperação incompleta');
  }
  {
    const env = makeEnv();
    env.failSaveAfterWrite();
    const jsonBackup = {
      schemaVersion: '3.8',
      companies: [{ id: 'company-json', name: 'Empresa JSON' }],
      records: [{ id: 'record-json' }]
    };
    const result = env.ctx.executeLegacyJsonRestore(jsonBackup);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'save');
    const durable = JSON.parse(env.kv.get('meu_hub_testes_state_v1'));
    assert.deepStrictEqual(
      JSON.parse(vm.runInContext('JSON.stringify(state)', env.ctx)),
      durable,
      'se a escrita do backup JSON ocorreu mas não foi confirmada, memória e armazenamento devem permanecer alinhados'
    );
    assert.strictEqual(durable.companies[0].id, 'company-json');
    console.log('PASS: JSON restore mantém memória alinhada quando a gravação ocorreu mas retornou não confirmada');
  }
  {
    const env = makeEnv();
    const jsonBackup = {
      schemaVersion: '3.8',
      companies: [{ id: 'company-json-ui', name: 'Empresa JSON UI' }],
      records: [{ id: 'record-json-ui' }]
    };
    env.ctx.renderHome = () => { throw new Error('injected UI render failure'); };
    const result = env.ctx.executeLegacyJsonRestore(jsonBackup);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.stage, 'unexpected');
    const durable = JSON.parse(env.kv.get('meu_hub_testes_state_v1'));
    assert.deepStrictEqual(
      JSON.parse(vm.runInContext('JSON.stringify(state)', env.ctx)),
      durable,
      'falha de interface depois do commit não pode reverter apenas a memória'
    );
    assert.strictEqual(durable.companies[0].id, 'company-json-ui');
    console.log('PASS: JSON restore não diverge memória após falha de interface posterior ao commit');
  }
  console.log('TOTAL: testes de falhas por etapa e recuperação concluídos.');
}

run().catch((error) => { console.error(error); process.exit(1); });
