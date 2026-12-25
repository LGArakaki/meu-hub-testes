// Testes de falha por etapa na restauração unificada e verificação do rollback.
// Executar com: node test_backup_restore_faults.js
// Usa backup.js real e adaptadores determinísticos para simular falhas sem dados reais.

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { webcrypto } = require('crypto');
const { Blob } = require('buffer');

const backupCode = fs.readFileSync(require('path').join(__dirname, 'backup.js'), 'utf8');

function makeEnv() {
  const kv = new Map();
  const originalSignature = JSON.stringify([
    Array.from({ length: 16 }, (_, i) => i + 1),
    Array.from({ length: 12 }, (_, i) => i + 20),
    [1, 2, 3, 4]
  ]);
  const newSignature = JSON.stringify([
    Array.from({ length: 16 }, (_, i) => i + 40),
    Array.from({ length: 12 }, (_, i) => i + 60),
    [9, 8, 7, 6]
  ]);
  kv.set('meu_hub_testes_sig_v1', originalSignature);

  let docs = [{ id: 'doc-original', name: 'Documento original', pages: [new Blob(['original'], { type: 'text/plain' })] }];
  let payslips = [{ id: 'pay-original', companyId: 'company-original', name: 'Holerite original' }];
  let failNextDocsWrite = false;
  let failNextPayslipsWrite = false;
  let failNextSignatureWrite = false;
  let failNextDocsRead = false;
  let failNextPayslipsRead = false;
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

  const document = {
    getElementById() {
      return { classList: { contains: () => true, add: () => {}, remove: () => {} }, textContent: '' };
    }
  };

  const ctx = vm.createContext({
    window: { isCriticalOpRunning: false, notifyCriticalOpFinished() {} },
    localStorage,
    document,
    console: { log() {}, warn() {}, error() {} },
    showToast() {},
    state: {
      companies: [{ id: 'company-original', name: 'Estado original' }],
      records: [{ id: 'record-original' }]
    },
    storageRecoveryState: { corrupted: false, rawBackup: null, reason: '' },
    memoryDocsFallback: [],
    memoryPayslipsFallback: [],
    idbDocsTemporary: false,
    idbPayslipsTemporary: false,
    migrateState(value) { return value; },
    saveState() { events.push('save-state'); return true; },
    clearCorruptionState() { ctx.storageRecoveryState = { corrupted: false, rawBackup: null, reason: '' }; },
    applyTheme() {},
    renderHome() {},
    renderDashboard() {},
    renderFinanceHub() {},
    loadAndRenderDocs() {},
    saveBackupMeta() {},
    Date, Math, JSON, Array, Object, Number, String, Boolean, Error, RegExp, Map, Set, Promise,
    Uint8Array, Uint32Array, DataView, TextEncoder, TextDecoder, Blob, crypto: webcrypto,
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
    setTimeout, clearTimeout
  });

  ctx.listAllDocRecordsStrict = async () => {
    events.push('read-docs');
    if (failNextDocsRead) {
      failNextDocsRead = false;
      throw new Error('injected docs read failure');
    }
    return docs.slice();
  };
  ctx.listAllPayslipRecords = async () => {
    events.push('read-payslips');
    if (failNextPayslipsRead) {
      failNextPayslipsRead = false;
      throw new Error('injected payslips read failure');
    }
    return payslips.slice();
  };
  ctx.replaceAllDocsTransactional = async (items) => {
    events.push('write-docs');
    if (failNextDocsWrite) {
      failNextDocsWrite = false;
      throw new Error('injected docs write failure');
    }
    docs = items.slice();
    return docs.length;
  };
  ctx.replaceAllPayslipsTransactional = async (items) => {
    events.push('write-payslips');
    if (failNextPayslipsWrite) {
      failNextPayslipsWrite = false;
      throw new Error('injected payslips write failure');
    }
    payslips = items.slice();
    return payslips.length;
  };

  vm.runInContext(backupCode, ctx);

  return {
    ctx, kv, events, originalSignature, newSignature,
    getDocs: () => docs,
    getPayslips: () => payslips,
    failDocsWrite() { failNextDocsWrite = true; },
    failPayslipsWrite() { failNextPayslipsWrite = true; },
    failSignatureWrite() { failNextSignatureWrite = true; },
    failDocsRead() { failNextDocsRead = true; },
    failPayslipsRead() { failNextPayslipsRead = true; }
  };
}

async function makeBackup(env) {
  const state = {
    companies: [{ id: 'company-restored', name: 'Estado restaurado' }],
    records: [{ id: 'record-restored' }]
  };
  const payload = {
    version: 2,
    state,
    payslips: [{ id: 'pay-restored', companyId: 'company-restored', name: 'Holerite restaurado' }],
    docs: [],
    extras: { encryptedSignature: env.newSignature }
  };
  const json = new TextEncoder().encode(JSON.stringify(payload));
  const body = await new Blob([new Uint32Array([json.length]), json]).arrayBuffer();
  const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-256', body));
  const plain = await new Blob([digest, body]).arrayBuffer();
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await env.ctx.deriveAesKey('FaultTest123', salt);
  const cipher = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return new Blob(['MHBK2', salt, iv, cipher], { type: 'application/octet-stream' });
}

function assertOriginalDataRestored(env, label) {
  assert.strictEqual(vm.runInContext('state.companies[0].id', env.ctx), 'company-original', label + ': state principal');
  assert.deepStrictEqual(env.getDocs().map(x => x.id), ['doc-original'], label + ': documentos');
  assert.deepStrictEqual(env.getPayslips().map(x => x.id), ['pay-original'], label + ': holerites');
  assert.strictEqual(env.kv.get('meu_hub_testes_sig_v1'), env.originalSignature, label + ': assinatura');
}

async function run() {
  // A gravação de holerites falha depois da gravação do estado principal.
  {
    const env = makeEnv();
    const backup = await makeBackup(env);
    env.failPayslipsWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123'), /Restauração revertida/);
    assertOriginalDataRestored(env, 'falha na gravação de holerites');
    console.log('PASS: falha após gravar estado principal restaura state e preserva anexos/assinatura');
  }

  // A gravação de documentos falha depois de state e holerites.
  {
    const env = makeEnv();
    const backup = await makeBackup(env);
    env.failDocsWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123'), /Restauração revertida/);
    assertOriginalDataRestored(env, 'falha na gravação de documentos');
    console.log('PASS: falha após gravar holerites reverte state, holerites e documentos');
  }

  // A assinatura falha ao ser substituída, depois das stores.
  {
    const env = makeEnv();
    const backup = await makeBackup(env);
    env.failSignatureWrite();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123'), /Restauração revertida/);
    assertOriginalDataRestored(env, 'falha na gravação da assinatura');
    console.log('PASS: falha ao gravar assinatura reverte todos os componentes anteriores');
  }

  // A conferência posterior à gravação falha na leitura dos documentos.
  {
    const env = makeEnv();
    const backup = await makeBackup(env);
    env.failDocsRead();
    await assert.rejects(() => env.ctx.restoreUnifiedEncryptedBackup(backup, 'FaultTest123'), /Restauração revertida/);
    assertOriginalDataRestored(env, 'falha na verificação pós-gravação');
    console.log('PASS: falha na verificação pós-gravação aciona rollback completo');
  }

  console.log('TOTAL: testes de falhas por etapa e recuperação concluídos.');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
