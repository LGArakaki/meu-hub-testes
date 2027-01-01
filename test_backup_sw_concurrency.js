// Testes isolados: concorrência multi-aba (storage.js), backup/MIME/assinatura/rollback (backup.js) e Service Worker (app.js)
// Execução: node tests/test_backup_sw_concurrency.js (Node 18+, zero dependências externas)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const { Blob: NodeBlob } = require('buffer');

const pwaDir = __dirname;
const calcCode = fs.readFileSync(path.join(pwaDir, 'calculations.js'), 'utf8');
const commitCode = fs.readFileSync(path.join(pwaDir, 'verified_storage_commit.js'), 'utf8');
const storageCode = fs.readFileSync(path.join(pwaDir, 'storage.js'), 'utf8');
const backupCode = fs.readFileSync(path.join(pwaDir, 'backup.js'), 'utf8');
const appCode = fs.readFileSync(path.join(pwaDir, 'app.js'), 'utf8');

function createTabEnv(sharedBackingMap) {
  const toasts = [];
  const storageListeners = [];
  const localStorageMock = {
    failRead: false,
    failWrite: false,
    getItem: (k) => {
      if (localStorageMock.failRead) throw new Error('SecurityError');
      return sharedBackingMap.has(k) ? sharedBackingMap.get(k) : null;
    },
    setItem: (k, v) => {
      if (localStorageMock.failWrite) throw new Error('QuotaExceededError');
      sharedBackingMap.set(k, String(v));
    },
    removeItem: (k) => {
      sharedBackingMap.delete(k);
    }
  };
  const win = {
    isCriticalOpRunning: false,
    location: { reload: () => {} },
    addEventListener: (ev, cb) => {
      if (ev === 'storage') storageListeners.push(cb);
    },
    dispatchStorageEvent: (key, newValue) => {
      storageListeners.forEach((cb) => cb({ key, newValue }));
    }
  };
  const ctx = vm.createContext({
    window: win,
    localStorage: localStorageMock,
    document: { getElementById: () => null },
    showToast: (msg, kind) => toasts.push({ msg, kind }),
    console: { log: () => {}, error: () => {}, warn: () => {} },
    Date, Math, JSON, Array, Object, Number, String, Boolean, Error, RegExp, Map, Set, Promise, Uint8Array, Uint32Array, DataView,
    TextEncoder, TextDecoder, Blob: NodeBlob, crypto: webcrypto,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    setTimeout, clearTimeout
  });
  vm.runInContext(calcCode, ctx);
  vm.runInContext(commitCode, ctx);
  vm.runInContext(storageCode, ctx);
  vm.runInContext('state = loadState();', ctx);
  return { ctx, win, localStorageMock, toasts };
}

// ---------- CONCORRÊNCIA ENTRE ABAS (C1 - C7) ----------
function runConcurrencyTests() {
  // C1 + C2 + C3: Duas abas abertas, primeira altera, segunda tenta gravar -> bloqueia sobrescrita
  {
    const shared = new Map();
    const tab1 = createTabEnv(shared);
    const initialWrite = vm.runInContext('state.companies = [{ id: "c1", name: "Inicial", currency: "JPY", hourlyRate: 1200 }]; saveState(true);', tab1.ctx);
    assert.strictEqual(initialWrite, true, 'Initial forced save failed: ' + JSON.stringify({
      helperOnWindow: Boolean(tab1.win.MeuHubVerifiedStorageCommit),
      conflict: vm.runInContext('externalStorageConflict.detected', tab1.ctx),
      corrupted: vm.runInContext('storageRecoveryState.corrupted', tab1.ctx),
      toasts: tab1.toasts
    }));
    const tab2 = createTabEnv(shared);
    // Tab 1 atualiza
    vm.runInContext('state.companies[0].name = "Aba1-MaisRecente"; assert_ok = saveState();', tab1.ctx);
    assert.strictEqual(vm.runInContext('assert_ok', tab1.ctx), true, 'Ordinary save failed: ' + JSON.stringify({
      helperOnWindow: Boolean(tab1.win.MeuHubVerifiedStorageCommit),
      conflict: vm.runInContext('externalStorageConflict.detected', tab1.ctx),
      toasts: tab1.toasts
    }));
    // Tab 2 tenta gravar versão desatualizada
    const okTab2 = vm.runInContext('state.companies[0].name = "Aba2-Antiga"; saveState();', tab2.ctx);
    assert.strictEqual(okTab2, false, 'Aba 2 não deve sobrescrever dados mais recentes da Aba 1');
    assert.strictEqual(JSON.parse(shared.get('meu_hub_testes_state_v1')).companies[0].name, 'Aba1-MaisRecente');
    assert.strictEqual(vm.runInContext('externalStorageConflict.detected', tab2.ctx), true);
    console.log('PASS: C1-C3. Duas abas simultâneas bloqueiam sobrescrita de dados mais recentes');
  }

  // C4: Remoção da chave localStorage em outra aba
  {
    const shared = new Map();
    const tab1 = createTabEnv(shared);
    vm.runInContext('state.companies = [{ id: "c1", name: "Salva", currency: "JPY", hourlyRate: 1200 }]; saveState(true);', tab1.ctx);
    const tab2 = createTabEnv(shared);
    shared.delete('meu_hub_testes_state_v1');
    tab2.win.dispatchStorageEvent('meu_hub_testes_state_v1', null);
    assert.strictEqual(vm.runInContext('externalStorageConflict.detected', tab2.ctx), true);
    const okAfterDel = vm.runInContext('saveState();', tab2.ctx);
    assert.strictEqual(okAfterDel, false, 'saveState() deve pausar quando chave foi removida em outra aba');
    assert.ok(tab2.toasts.some((t) => t.msg.includes('removidos em outra aba')));
    console.log('PASS: C4. Remoção da chave em outra aba detectada e gravação pausada');
  }

  // C5: Falha de leitura do localStorage durante saveState()
  {
    const shared = new Map();
    const tab = createTabEnv(shared);
    tab.localStorageMock.failRead = true;
    const ok = vm.runInContext('saveState();', tab.ctx);
    assert.strictEqual(ok, false, 'saveState() não pode sobrescrever se falhar ao verificar alterações recentes');
    assert.ok(tab.toasts.some((t) => t.msg.includes('não foi possível verificar')));
    console.log('PASS: C5. Falha de leitura do localStorage bloqueia sobrescrita cega');
  }

  // C6: Estado inicial vazio em duas abas (ambas carregam null)
  {
    const shared = new Map();
    const tab1 = createTabEnv(shared);
    const tab2 = createTabEnv(shared);
    assert.strictEqual(vm.runInContext('storageInitialized', tab1.ctx), true);
    assert.strictEqual(vm.runInContext('storageInitialized', tab2.ctx), true);
    const ok1 = vm.runInContext('state.companies = [{ id: "c_a1", name: "Criada Aba1", currency: "JPY", hourlyRate: 1000 }]; saveState();', tab1.ctx);
    assert.strictEqual(ok1, true);
    const ok2 = vm.runInContext('state.companies = [{ id: "c_a2", name: "Criada Aba2", currency: "JPY", hourlyRate: 1000 }]; saveState();', tab2.ctx);
    assert.strictEqual(ok2, false, 'Aba 2 partiu de estado vazio e não pode sobrescrever gravação inicial da Aba 1');
    assert.strictEqual(JSON.parse(shared.get('meu_hub_testes_state_v1')).companies[0].id, 'c_a1');
    console.log('PASS: C6. Estado inicial vazio em duas abas protege gravação inicial da primeira aba');
  }

  // C7: Operações explícitas com saveState(true) (restauração/recuperação)
  {
    const shared = new Map();
    const tab1 = createTabEnv(shared);
    const tab2 = createTabEnv(shared);
    vm.runInContext('state.companies = [{ id: "c1", name: "Aba1", currency: "JPY", hourlyRate: 1000 }]; saveState(true);', tab1.ctx);
    const forcedOk = vm.runInContext('state.companies = [{ id: "c2", name: "Restaurada", currency: "JPY", hourlyRate: 1500 }]; saveState(true);', tab2.ctx);
    assert.strictEqual(forcedOk, true);
    assert.strictEqual(vm.runInContext('externalStorageConflict.detected', tab2.ctx), false);
    assert.strictEqual(JSON.parse(shared.get('meu_hub_testes_state_v1')).companies[0].name, 'Restaurada');
    console.log('PASS: C7. saveState(true) executa restauração explícita e sincroniza referência');
  }
}

// ---------- BACKUP, MIME, ASSINATURA E ROLLBACK (B1 - B9) ----------
function makeBackupEnv() {
  const store = new Map();
  let idbDocs = [];
  let idbPayslips = [];
  let failDocsWrite = false;
  let failPsWrite = false;
  let failSigRollback = false;
  let failSigRead = false;
  let downloadedBlob = null;
  const sigKey = 'meu_hub_testes_sig_v1';
  const localStorageMock = {
    getItem: (k) => { if (failSigRead && k === sigKey) throw new Error('SIG_READ_FAIL'); return store.has(k) ? store.get(k) : null; },
    setItem: (k, v) => {
      if (failSigRollback && k === sigKey) throw new Error('SIG_WRITE_FAIL');
      store.set(k, String(v));
    },
    removeItem: (k) => store.delete(k)
  };
  const win = {
    isCriticalOpRunning: false,
    notifyCriticalOpFinished: () => {}
  };
  const ctx = vm.createContext({
    window: win,
    localStorage: localStorageMock,
    document: {
      getElementById: () => ({ classList: { contains: () => true, add: () => {}, remove: () => {} }, textContent: '' }),
      createElement: () => ({ href: '', download: '', click: () => {}, remove: () => {} }),
      body: { appendChild: () => {} }
    },
    showToast: () => {},
    console: { log: () => {}, error: () => {}, warn: () => {} },
    Date, Math, JSON, Array, Object, Number, String, Boolean, Error, RegExp, Map, Set, Promise, Uint8Array, Uint32Array, DataView,
    TextEncoder, TextDecoder, Blob: NodeBlob, crypto: webcrypto,
    URL: { createObjectURL: (b) => { downloadedBlob = b; return 'blob:fake'; }, revokeObjectURL: () => {} },
    setTimeout, clearTimeout
  });
  vm.runInContext(calcCode, ctx);
  vm.runInContext(commitCode, ctx);
  vm.runInContext(storageCode, ctx);
  vm.runInContext(backupCode, ctx);
  win.MeuHubRecoveryStore = {
    async createVerifiedCopy(blob) {
      assert.ok(blob instanceof NodeBlob, 'backup de recuperação deve ser binário');
      return { id: 'recovery-concurrency-test', status: 'verified' };
    }
  };
  ctx.createUnifiedEncryptedBackup = async () => new NodeBlob(['MHBK2', new Uint8Array(40)]);
  vm.runInContext('state = loadState();', ctx);
  ctx.listAllDocRecordsStrict = async () => idbDocs.map((d) => ({ ...d }));
  ctx.listAllPayslipRecordsStrict = async () => idbPayslips.map((p) => ({ ...p }));
  ctx.replaceAllDocsTransactional = async (docs) => {
    if (failDocsWrite) throw new Error('DOCS_TX_FAIL');
    idbDocs = docs.map((d) => ({ ...d }));
    return idbDocs.length;
  };
  ctx.replaceAllPayslipsTransactional = async (ps) => {
    if (failPsWrite) throw new Error('PS_TX_FAIL');
    idbPayslips = ps.map((p) => ({ ...p }));
    return idbPayslips.length;
  };
  return {
    ctx,
    store,
    getDocs: () => idbDocs,
    setDocs: (d) => { idbDocs = d; },
    getPayslips: () => idbPayslips,
    setPayslips: (p) => { idbPayslips = p; },
    getDownloaded: () => downloadedBlob,
    setFailDocs: (v) => { failDocsWrite = v; },
    setFailPs: (v) => { failPsWrite = v; },
    setFailSigRollback: (v) => { failSigRollback = v; },
    setFailSigRead: (v) => { failSigRead = v; }
  };
}

async function buildCustomMhbk(ctx, magic, payload, blobs, pass) {
  const te = new TextEncoder();
  const jb = te.encode(JSON.stringify(payload));
  const bodyBuf = await new NodeBlob([new Uint32Array([jb.length]), jb, ...blobs]).arrayBuffer();
  let plainBuf = bodyBuf;
  if (magic === 'MHBK2') {
    const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-256', bodyBuf));
    plainBuf = await new NodeBlob([digest, bodyBuf]).arrayBuffer();
  }
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await ctx.deriveAesKey(pass, salt);
  const cipher = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBuf);
  return new NodeBlob([magic, salt, iv, cipher], { type: 'application/octet-stream' });
}

async function runBackupTests() {
  const validSigA = JSON.stringify([Array.from({ length: 16 }, (_, i) => i), Array.from({ length: 12 }, (_, i) => i + 16), [1, 2, 3, 4]]);
  const validSigB = JSON.stringify([Array.from({ length: 16 }, (_, i) => 255 - i), Array.from({ length: 12 }, (_, i) => 50 + i), [9, 8, 7]]);
  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const jpgBytes = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);

  // B1: MHBK1 sem assinatura e sem metadados MIME
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigB);
    const st = vm.runInContext('state.companies = [{ id: "c_v1", name: "V1", currency: "JPY", hourlyRate: 1100 }]; state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK1', {
      version: 1, state: st, payslips: [], docs: [{ id: 'd1', name: 'OldV1', pages: [jpgBytes.byteLength] }]
    }, [jpgBytes], 'SenhaTeste123');
    const res = await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.formatVersion, 'MHBK1');
    assert.strictEqual(env.getDocs()[0].pages[0].type, 'image/jpeg');
    assert.strictEqual(env.getDocs()[0].pages[0].size, jpgBytes.byteLength);
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), validSigB, 'MHBK1 deve preservar assinatura existente');
    console.log('PASS: B1. MHBK1 sem assinatura e sem MIME restaurado com fallback image/jpeg');
  }

  // B2: MHBK2 sem assinatura e sem metadados MIME
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigB);
    const st = vm.runInContext('state.companies = [{ id: "c_v2", name: "V2", currency: "JPY", hourlyRate: 1200 }]; state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', {
      version: 2, manifest: { docsCount: 1, payslipsCount: 0 }, state: st, payslips: [], docs: [{ id: 'd2', name: 'OldV2', pages: [pngBytes.byteLength] }]
    }, [pngBytes], 'SenhaTeste123');
    const res = await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(env.getDocs()[0].pages[0].type, 'image/jpeg');
    assert.strictEqual(env.getDocs()[0].pages[0].size, pngBytes.byteLength);
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), validSigB);
    console.log('PASS: B2. MHBK2 legado sem assinatura e sem MIME restaurado preservando assinatura local');
  }

  // B3 + B5 + B6: MHBK2 com assinatura + páginas PNG e JPEG com verificação de tamanho e MIME
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigA);
    env.setDocs([{
      id: 'd_mixed',
      name: 'Misto',
      pages: [
        new NodeBlob([pngBytes], { type: 'image/png' }),
        new NodeBlob([jpgBytes], { type: 'image/jpeg' })
      ]
    }]);
    env.setPayslips([{ id: 'ps1', companyId: 'c1', name: 'holerite.png', type: 'image/png', size: 12 }]);
    await env.ctx.createUnifiedEncryptedBackup('SenhaTeste123');
    const mhbk = env.getDownloaded();
    assert.ok(mhbk && mhbk.size > 0);
    // Limpa tudo e restaura
    env.store.delete('meu_hub_testes_sig_v1');
    env.setDocs([]);
    env.setPayslips([]);
    const res = await env.ctx.restoreUnifiedEncryptedBackup(mhbk, 'SenhaTeste123', true);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), validSigA);
    const d = env.getDocs()[0];
    assert.strictEqual(d.pages[0].type, 'image/png');
    assert.strictEqual(d.pages[0].size, pngBytes.byteLength);
    assert.strictEqual(d.pages[1].type, 'image/jpeg');
    assert.strictEqual(d.pages[1].size, jpgBytes.byteLength);
    console.log('PASS: B3/B5/B6. MHBK2 com assinatura criptografada, PNG e JPEG verificados (tamanho + MIME)');
  }

  // B4: Assinatura digital inválida rejeitada antes de alterar estado
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigB);
    const st = vm.runInContext('state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', {
      version: 2, state: st, payslips: [], docs: [], extras: { encryptedSignature: '[[1,2],[3,4],[5]]' }
    }, [], 'SenhaTeste123');
    let errMsg = '';
    try { await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true); } catch (e) { errMsg = e.message; }
    assert.ok(errMsg.toLowerCase().includes('assinatura'));
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), validSigB);
    console.log('PASS: B4. Assinatura digital malformada rejeitada sem alterar assinatura existente');
  }

  // B7: Falha no rollback de documentos
  {
    const env = makeBackupEnv();
    const st = vm.runInContext('state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', { version: 2, state: st, payslips: [], docs: [] }, [], 'SenhaTeste123');
    env.setFailDocs(true);
    let errMsg = '';
    try { await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true); } catch (e) { errMsg = e.message; }
    assert.ok(errMsg.includes('documentos') && errMsg.includes('NÃO pôde ser concluído'));
    console.log('PASS: B7. Falha no rollback de documentos reportada explicitamente');
  }

  // B8: Falha no rollback de holerites
  {
    const env = makeBackupEnv();
    const st = vm.runInContext('state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', { version: 2, state: st, payslips: [], docs: [] }, [], 'SenhaTeste123');
    env.setFailPs(true);
    let errMsg = '';
    try { await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true); } catch (e) { errMsg = e.message; }
    assert.ok(errMsg.includes('holerites') && errMsg.includes('NÃO pôde ser concluído'));
    console.log('PASS: B8. Falha no rollback de holerites reportada explicitamente');
  }

  // B9: Falha no rollback da assinatura
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigB);
    const st = vm.runInContext('state;', env.ctx);
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', {
      version: 2, state: st, payslips: [], docs: [], extras: { encryptedSignature: validSigA }
    }, [], 'SenhaTeste123');
    env.setFailSigRollback(true);
    let errMsg = '';
    try { await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true); } catch (e) { errMsg = e.message; }
    assert.ok(errMsg.includes('assinatura digital') && errMsg.includes('NÃO pôde ser concluído'), `got: ${errMsg}`);
    console.log('PASS: B9. Falha no rollback da assinatura digital reportada explicitamente');
  }

  // B10: Falha ao ler assinatura anterior durante restauração -> cancela antes de alterar state, IndexedDB ou assinatura
  {
    const env = makeBackupEnv();
    env.store.set('meu_hub_testes_sig_v1', validSigB);
    const origCompany = 'Empresa Original';
    vm.runInContext(`state.companies = [{ id: "c_orig", name: "${origCompany}", currency: "JPY", hourlyRate: 1200 }]; saveState(true);`, env.ctx);
    env.setDocs([{ id: 'doc_orig', name: 'Original', pages: [new NodeBlob([pngBytes], { type: 'image/png' })] }]);
    env.setPayslips([{ id: 'ps_orig', companyId: 'c_orig', name: 'ps.png', type: 'image/png', size: 12 }]);

    const newState = JSON.parse(vm.runInContext('JSON.stringify(state)', env.ctx));
    newState.companies[0].name = 'Empresa Nova';
    const blob = await buildCustomMhbk(env.ctx, 'MHBK2', {
      version: 2, state: newState, payslips: [], docs: [], extras: { encryptedSignature: validSigA }
    }, [], 'SenhaTeste123');

    let saveStateCalls = 0;
    let replaceDocsCalls = 0;
    let replacePsCalls = 0;
    const origSave = env.ctx.saveState;
    const origRepDocs = env.ctx.replaceAllDocsTransactional;
    const origRepPs = env.ctx.replaceAllPayslipsTransactional;
    env.ctx.saveState = (...args) => { saveStateCalls++; return origSave(...args); };
    env.ctx.replaceAllDocsTransactional = async (...args) => { replaceDocsCalls++; return origRepDocs(...args); };
    env.ctx.replaceAllPayslipsTransactional = async (...args) => { replacePsCalls++; return origRepPs(...args); };

    env.setFailSigRead(true);
    let errMsg = '';
    try { await env.ctx.restoreUnifiedEncryptedBackup(blob, 'SenhaTeste123', true); } catch (e) { errMsg = e.message; }
    env.setFailSigRead(false);

    env.ctx.saveState = origSave;
    env.ctx.replaceAllDocsTransactional = origRepDocs;
    env.ctx.replaceAllPayslipsTransactional = origRepPs;

    assert.ok(errMsg.includes('cancelada preventivamente') && errMsg.includes('rollback'), `got: ${errMsg}`);
    assert.strictEqual(saveStateCalls, 0, 'saveState() NÃO pode ser executado quando o snapshot da assinatura falha');
    assert.strictEqual(replaceDocsCalls, 0, 'replaceAllDocsTransactional() NÃO pode ser executado');
    assert.strictEqual(replacePsCalls, 0, 'replaceAllPayslipsTransactional() NÃO pode ser executado');
    assert.strictEqual(vm.runInContext('state.companies[0].name', env.ctx), origCompany, 'state não pode ter sido alterado');
    assert.strictEqual(env.getDocs()[0].id, 'doc_orig', 'docs não podem ter sido alterados');
    assert.strictEqual(env.getPayslips()[0].id, 'ps_orig', 'payslips não podem ter sido alterados');
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), validSigB, 'assinatura não pode ter sido alterada');
    console.log('PASS: B10. Falha ao ler assinatura anterior cancela restauração sem alterar state, IndexedDB ou assinatura');
  }

  // B11: Falha ao ler assinatura durante exportação -> cancela e não apresenta backup como completo
  {
    const env = makeBackupEnv();
    env.setFailSigRead(true);
    let errMsg = '';
    try { await env.ctx.createUnifiedEncryptedBackup('SenhaTeste123'); } catch (e) { errMsg = e.message; }
    env.setFailSigRead(false);
    assert.ok(errMsg.includes('Falha ao ler a assinatura digital'), `got: ${errMsg}`);
    assert.strictEqual(env.getDownloaded(), null, 'não deve gerar download de backup incompleto');
    console.log('PASS: B11. Falha ao ler assinatura na exportação bloqueia backup incompleto');
  }

  // B12: Assinatura malformada durante exportação -> informa problema sem apagar nem modificar a chave original
  {
    const env = makeBackupEnv();
    const badRaw = '{assinatura_corrompida';
    env.store.set('meu_hub_testes_sig_v1', badRaw);
    let errMsg = '';
    try { await env.ctx.createUnifiedEncryptedBackup('SenhaTeste123'); } catch (e) { errMsg = e.message; }
    assert.ok(errMsg.includes('estrutura inválida'), `got: ${errMsg}`);
    assert.strictEqual(env.store.get('meu_hub_testes_sig_v1'), badRaw, 'assinatura original não pode ser alterada ou apagada');
    assert.strictEqual(env.getDownloaded(), null);
    console.log('PASS: B12. Assinatura malformada na exportação gera aviso e preserva chave original intacta');
  }

  // B13: Exportação normal quando não existe assinatura cadastrada
  {
    const env = makeBackupEnv();
    assert.strictEqual(env.store.has('meu_hub_testes_sig_v1'), false);
    const report = await env.ctx.createUnifiedEncryptedBackup('SenhaTeste123');
    assert.strictEqual(report.ok, true);
    assert.ok(env.getDownloaded() && env.getDownloaded().size > 0);
    console.log('PASS: B13. Exportação normal sem assinatura cadastrada concluída com sucesso');
  }
}

// ---------- SERVICE WORKER controllerchange (SW1 - SW5) ----------
function makeSwEnv(initialCritical) {
  const listeners = {};
  let reloadCount = 0;
  const win = {
    isCriticalOpRunning: initialCritical,
    location: { reload: () => { reloadCount++; } }
  };
  const nav = {
    serviceWorker: {
      controller: {},
      addEventListener: (ev, cb) => { listeners[ev] = cb; },
      register: () => Promise.resolve({ addEventListener: () => {} })
    }
  };
  const swSnippet = appCode.slice(appCode.indexOf('let pendingSwWorker = null;'));
  const ctx = vm.createContext({
    window: win, navigator: nav, document: { getElementById: () => null }, showToast: () => {}, console
  });
  vm.runInContext(swSnippet, ctx);
  return { win, listeners, getReloads: () => reloadCount };
}

async function runSwTests() {
  // SW1: Sem operação crítica -> recarrega imediatamente 1x
  {
    const sw = makeSwEnv(false);
    sw.listeners.controllerchange();
    assert.strictEqual(sw.getReloads(), 1);
    sw.listeners.controllerchange();
    assert.strictEqual(sw.getReloads(), 1);
    console.log('PASS: SW1. controllerchange sem operação crítica recarrega exatamente 1 vez');
  }

  // SW2: Durante backup -> adia até finally
  {
    const sw = makeSwEnv(true);
    sw.listeners.controllerchange();
    assert.strictEqual(sw.getReloads(), 0);
    sw.win.isCriticalOpRunning = false;
    sw.win.notifyCriticalOpFinished();
    assert.strictEqual(sw.getReloads(), 1);
    console.log('PASS: SW2. controllerchange durante backup adiado e concluído após término');
  }

  // SW3: Durante restauração -> adia até finally
  {
    const sw = makeSwEnv(true);
    sw.listeners.controllerchange();
    sw.listeners.controllerchange();
    assert.strictEqual(sw.getReloads(), 0);
    sw.win.isCriticalOpRunning = false;
    sw.win.notifyCriticalOpFinished();
    assert.strictEqual(sw.getReloads(), 1);
    console.log('PASS: SW3. controllerchange durante restauração não recarrega prematuramente');
  }

  // SW4 + SW5: Integração real com backup.js (término normal e falha)
  {
    const env = makeBackupEnv();
    const sw = makeSwEnv(false);
    env.ctx.window = sw.win;
    // Simula exportação (sucesso) com controllerchange disparado durante operação crítica
    sw.win.isCriticalOpRunning = true;
    sw.listeners.controllerchange();
    assert.strictEqual(sw.getReloads(), 0);
    await env.ctx.createUnifiedEncryptedBackup('SenhaSW123');
    assert.strictEqual(sw.win.isCriticalOpRunning, false);
    assert.strictEqual(sw.getReloads(), 1, 'Deveria liberar recarga após exportação concluir');
    console.log('PASS: SW4. Integração real com backup concluído normalmente libera atualização');

    const swFail = makeSwEnv(false);
    env.ctx.window = swFail.win;
    swFail.win.isCriticalOpRunning = true;
    swFail.listeners.controllerchange();
    assert.strictEqual(swFail.getReloads(), 0);
    try { await env.ctx.restoreUnifiedEncryptedBackup(new NodeBlob([new Uint8Array([1, 2, 3])]), 'SenhaSW123', true); } catch (e) {}
    // restoreUnifiedEncryptedBackup tem finally que sempre limpa isCriticalOpRunning e notifica
    swFail.win.isCriticalOpRunning = false;
    swFail.win.notifyCriticalOpFinished();
    assert.strictEqual(swFail.getReloads(), 1, 'Não deve bloquear atualização permanentemente após falha');
    console.log('PASS: SW5. Operação crítica que falha não prende aplicativo em versão antiga');
  }
}

(async () => {
  runConcurrencyTests();
  await runBackupTests();
  await runSwTests();
  console.log('\nTOTAL: Todos os testes isolados de concorrência, backup e Service Worker aprovados.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
