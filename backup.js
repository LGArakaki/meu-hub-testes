// Meu Hub - Backup Criptografado (.mhbk) e JSON (Transacional com Rollback)

const MHBK_MAGIC_V1 = 'MHBK1';
const MHBK_MAGIC_V2 = 'MHBK2';
const te = new TextEncoder();
const td = new TextDecoder();

const SIG_STORAGE_KEY = 'meu_hub_testes_sig_v1';

function isValidEncryptedSigPayload(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 3) return false;
    const [salt, iv, data] = parsed;
    if (!Array.isArray(salt) || salt.length !== 16) return false;
    if (!Array.isArray(iv) || iv.length !== 12) return false;
    if (!Array.isArray(data) || data.length === 0) return false;
    const isByteArr = (arr) => arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
    return isByteArr(salt) && isByteArr(iv) && isByteArr(data);
  } catch (e) {
    return false;
  }
}

function isValidPageTypes(doc) {
  if (!doc || doc.pageTypes === undefined) return true; // legacy backup without MIME metadata
  if (!Array.isArray(doc.pageTypes)) return false;
  const pagesLen = Array.isArray(doc.pages) ? doc.pages.length : 0;
  if (doc.pageTypes.length !== pagesLen) return false;
  return doc.pageTypes.every((m) => m === null || m === '' || (typeof m === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(m)));
}

function stableBackupStringify(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(item => stableBackupStringify(item)).join(',') + ']';
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort();
    return '{' + keys.map(key => JSON.stringify(key) + ':' + stableBackupStringify(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

// Confere os bytes persistidos, não apenas os identificadores dos registros.
async function backupBlobsEqual(expected, actual) {
  if (expected === null || expected === undefined) return actual === expected || actual === null || actual === undefined;
  if (!(expected instanceof Blob) || !(actual instanceof Blob)) return false;
  if (expected.size !== actual.size || expected.type !== actual.type) return false;
  // Comparação em blocos de 1 MiB limita o pico de memória em dispositivos móveis.
  const chunkSize = 1024 * 1024;
  for (let offset = 0; offset < expected.size; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, expected.size);
    const [leftBuffer, rightBuffer] = await Promise.all([
      expected.slice(offset, end).arrayBuffer(),
      actual.slice(offset, end).arrayBuffer()
    ]);
    const left = new Uint8Array(leftBuffer);
    const right = new Uint8Array(rightBuffer);
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return false;
    }
  }
  return true;
}

async function verifyRestoredDocuments(expectedDocs, actualDocs) {
  if (!Array.isArray(expectedDocs) || !Array.isArray(actualDocs) || expectedDocs.length !== actualDocs.length) return false;
  const actualById = new Map();
  for (const record of actualDocs) {
    if (!record || (typeof record.id !== 'string' && typeof record.id !== 'number') || actualById.has(record.id)) return false;
    actualById.set(record.id, record);
  }
  for (const expected of expectedDocs) {
    if (!expected || (typeof expected.id !== 'string' && typeof expected.id !== 'number')) return false;
    const actual = actualById.get(expected.id);
    if (!actual) return false;
    const expectedMeta = { ...expected };
    const actualMeta = { ...actual };
    delete expectedMeta.pages;
    delete actualMeta.pages;
    if (stableBackupStringify(expectedMeta) !== stableBackupStringify(actualMeta)) return false;
    const expectedPages = Array.isArray(expected.pages) ? expected.pages : [];
    const actualPages = Array.isArray(actual.pages) ? actual.pages : [];
    if (expectedPages.length !== actualPages.length) return false;
    for (let i = 0; i < expectedPages.length; i++) {
      if (!await backupBlobsEqual(expectedPages[i], actualPages[i])) return false;
    }
  }
  return actualById.size === expectedDocs.length;
}

function verifyRestoredPayslips(expectedPayslips, actualPayslips) {
  if (!Array.isArray(expectedPayslips) || !Array.isArray(actualPayslips) || expectedPayslips.length !== actualPayslips.length) return false;
  const key = record => String(record && record.id !== undefined ? typeof record.id + ':' + String(record.id) : '') + '\u0000' + stableBackupStringify(record);
  const expected = expectedPayslips.slice().sort((a, b) => key(a).localeCompare(key(b)));
  const actual = actualPayslips.slice().sort((a, b) => key(a).localeCompare(key(b)));
  return stableBackupStringify(expected) === stableBackupStringify(actual);
}


async function deriveAesKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function askEncryptedBackupPass(isCreate, onRun, options = {}) {
  const recoveryOnly = Boolean(options && options.recoveryOnly);
  document.getElementById('enc-pass-title').textContent = recoveryOnly ? 'Proteger cópia de recuperação' : (isCreate ? 'Criar Backup Criptografado' : 'Restaurar Backup Criptografado');
  document.getElementById('enc-pass-help').textContent = recoveryOnly
    ? 'Defina uma senha com 8 ou mais caracteres. Ela protegerá a cópia local de recuperação e será necessária para restaurá-la.'
    : (isCreate ? 'Use 8 ou mais caracteres. Sem essa senha não é possível recuperar o arquivo.' : 'Digite a senha usada ao gerar este backup (.mhbk).');
  document.getElementById('enc-pass-2-wrap').classList.toggle('hidden', !isCreate);
  document.getElementById('enc-pass-1').value = '';
  document.getElementById('enc-pass-2').value = '';
  document.getElementById('enc-pass-msg').textContent = '';
  document.getElementById('btn-enc-pass-ok').disabled = false;

  document.getElementById('btn-enc-pass-ok').onclick = async () => {
    const p1 = document.getElementById('enc-pass-1').value;
    const p2 = document.getElementById('enc-pass-2').value;
    if (isCreate && p1.length < 8) { document.getElementById('enc-pass-msg').textContent = 'A senha precisa ter 8+ caracteres.'; return; }
    if (isCreate && p1 !== p2) { document.getElementById('enc-pass-msg').textContent = 'As senhas não conferem.'; return; }
    document.getElementById('btn-enc-pass-ok').disabled = true;
    document.getElementById('enc-pass-msg').textContent = 'Processando...';
    window.isCriticalOpRunning = true;
    try {
      await onRun(p1);
      closeModal('modal-enc-pass');
    } catch (err) {
      document.getElementById('btn-enc-pass-ok').disabled = false;
      document.getElementById('enc-pass-msg').textContent = isCreate
        ? (err && err.message ? err.message : 'Erro ao gerar backup.')
        : (err && err.message ? err.message : 'Senha incorreta ou arquivo inválido/corrompido.');
    } finally {
      window.isCriticalOpRunning = false;
      if (typeof window.notifyCriticalOpFinished === 'function') window.notifyCriticalOpFinished();
    }
  };
  document.getElementById('modal-enc-pass').classList.remove('hidden');
}

async function createUnifiedEncryptedBackup(pass, options = {}) {
  window.isCriticalOpRunning = true;
  try {
  if (idbDocsTemporary) {
    throw new Error('Armazenamento de documentos está em modo temporário. Não é possível garantir backup completo.');
  }
  if (idbPayslipsTemporary) {
    throw new Error('Armazenamento de holerites/fotos está em modo temporário. Não é possível garantir backup completo.');
  }
  let allDocs = [];
  let allPayslips = [];
  try {
    allDocs = await listAllDocRecordsStrict();
  } catch (e) {
    throw new Error('Falha ao ler documentos do IndexedDB para backup.');
  }
  if (idbDocsTemporary || (Array.isArray(memoryDocsFallback) && memoryDocsFallback.length > 0 && allDocs.length === 0)) {
    throw new Error('Documentos apenas em memória temporária: backup completo bloqueado para evitar falsa confirmação.');
  }
  allPayslips = await listAllPayslipRecords();
  if (idbPayslipsTemporary) {
    throw new Error('Armazenamento de holerites/fotos está em modo temporário.');
  }

  const blobs = [];
  const docMeta = [];
  let totalPagesCount = 0;
  for (const r of allDocs) {
    const pageSizes = [];
    const pageTypes = [];
    for (const b of (r.pages || [])) {
      if (!b) {
        pageSizes.push(0);
        pageTypes.push(null);
        continue;
      }
      if (!(b instanceof Blob) || !(b.size > 0)) {
        throw new Error(`Documento "${r.name || r.id}" possui página inválida ou vazia.`);
      }
      // O Blob é anexado diretamente ao payload; não materializar uma cópia descartável em memória.
      blobs.push(b);
      pageSizes.push(b.size);
      pageTypes.push(b.type || 'image/jpeg');
      totalPagesCount++;
    }
    docMeta.push({ ...r, pages: pageSizes, pageTypes });
  }

  let encryptedSignature = null;
  let rawSig = null;
  try {
    rawSig = localStorage.getItem(SIG_STORAGE_KEY);
  } catch (e) {
    throw new Error('Falha ao ler a assinatura digital local. Backup completo cancelado para evitar perda silenciosa da assinatura.');
  }
  if (rawSig !== null && rawSig !== '') {
    if (!isValidEncryptedSigPayload(rawSig)) {
      throw new Error('A assinatura digital salva localmente está com estrutura inválida. Backup completo cancelado para evitar perda silenciosa (a assinatura original não foi alterada).');
    }
    encryptedSignature = rawSig;
  }

  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    manifest: {
      docsCount: docMeta.length,
      pagesCount: totalPagesCount,
      payslipsCount: allPayslips.length,
      companiesCount: (state.companies || []).length,
      recordsCount: (state.records || []).length,
      transactionsCount: ((state.finance && state.finance.transactions) || []).length,
      hasSignature: Boolean(encryptedSignature)
    },
    state,
    payslips: allPayslips,
    docs: docMeta,
    ...(encryptedSignature ? { extras: { encryptedSignature } } : {})
  };
  const jsonBytes = te.encode(JSON.stringify(payload));
  const bodyBuf = await new Blob([new Uint32Array([jsonBytes.length]), jsonBytes, ...blobs]).arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bodyBuf));
  const fullPlain = await new Blob([digest, bodyBuf]).arrayBuffer();

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveAesKey(pass, salt), fullPlain);
  const fileBlob = new Blob([MHBK_MAGIC_V2, salt, iv, cipher], { type: 'application/octet-stream' });

  // Uso interno: permite criar a cópia de recuperação sem disparar download
  // nem alterar os metadados do último backup externo.
  if (options && options.returnBlob === true) return fileBlob;

  const url = URL.createObjectURL(fileBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meu-hub-backup_${toLocalDateStr()}.mhbk`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  const report = {
    ok: true,
    formatVersion: 'MHBK2',
    recordsCount: (state.records || []).length,
    docsCount: docMeta.length,
    pagesCount: totalPagesCount,
    payslipsCount: allPayslips.length,
    totalBytes: fileBlob.size,
    validationStatus: 'VALIDADO (AES-GCM + SHA-256)'
  };
  if (typeof saveBackupMeta === 'function') {
    saveBackupMeta({
      lastBackupAt: new Date().toISOString(),
      formatVersion: 'MHBK2',
      recordsCount: report.recordsCount,
      docsCount: report.docsCount,
      pagesCount: report.pagesCount,
      payslipsCount: report.payslipsCount,
      totalBytes: report.totalBytes,
      validationStatus: report.validationStatus
    });
  }
  showToast(`Backup salvo (${report.recordsCount} pts, ${report.docsCount} docs, ${report.pagesCount} págs, ${report.payslipsCount} holerites, ${(report.totalBytes / 1024).toFixed(1)} KB)!`, 'success');
  return report;
  } finally {
    window.isCriticalOpRunning = false;
    if (typeof window.notifyCriticalOpFinished === 'function') window.notifyCriticalOpFinished();
  }
}

// Produz um resumo de impacto sem expor valores pessoais. Deve ser chamado
// somente após a validação/descriptografia do arquivo e antes de qualquer escrita.
const RESTORE_PREVIEW_COLLECTIONS = [
  ['companies', 'Empresas'],
  ['records', 'Registros de ponto'],
  ['history', 'Histórico'],
  ['dependents', 'Dependentes'],
  ['payments', 'Pagamentos'],
  ['paymentConferences', 'Conferências de pagamento'],
  ['payslipStatements', 'Demonstrativos de holerite'],
  ['expenses', 'Despesas'],
  ['trash', 'Lixeira']
];
const RESTORE_PREVIEW_FINANCE_COLLECTIONS = [
  'accounts', 'transactions', 'investments', 'otherAssets', 'debts', 'goals',
  'fxRates', 'netWorthSnapshots', 'investmentEvents', 'investmentOperations',
  'investmentQuotes', 'investmentCorporateActions', 'cards',
  'cardPurchases', 'cardInvoicePayments', 'finHistory', 'trash'
];

function countRestorePreviewArray(source, key) {
  return source && Array.isArray(source[key]) ? source[key].length : null;
}

function formatRestoreImpactPreviewMessage(preview) {
  const count = value => value === null || value === undefined ? 'não informado' : String(value);
  const action = effect => ({
    replace: 'será substituído',
    preserve: 'será preservado',
    'schema-default': 'seguirá o padrão da versão do aplicativo'
  }[effect] || 'ação não identificada');
  const exportedAt = preview.exportedAt && !Number.isNaN(Date.parse(preview.exportedAt))
    ? new Date(preview.exportedAt).toLocaleString('pt-BR') : 'não informada';
  const lines = [
    'Confira o que será afetado antes de confirmar:',
    `Arquivo: ${preview.fileName || 'não informado'}`,
    `Formato: ${preview.format === 'JSON' ? 'backup JSON' : 'backup criptografado (.mhbk)'}`,
    `Exportado em: ${exportedAt}`,
    `Tamanho: ${count(preview.totalBytes)} bytes`,
    `Versão dos dados: ${preview.schemaVersion || 'não informada'}`,
    '',
    'DADOS PRINCIPAIS'
  ];
  for (const item of Object.values(preview.collections || {})) {
    lines.push(`• ${item.label}: backup ${count(item.backupCount)} | atual ${count(item.currentCount)} — ${action(item.effect)}`);
  }
  const financeItems = Object.entries(preview.finance || {});
  if (financeItems.length) {
    lines.push('', 'FINANÇAS');
    for (const [key, item] of financeItems) {
      lines.push(`• ${key}: backup ${count(item.backupCount)} | atual ${count(item.currentCount)} — ${action(item.effect)}`);
    }
  }
  lines.push(
    '',
    'DOCUMENTOS',
    `• Documentos: backup ${count(preview.documents.backupCount)} | atual ${count(preview.documents.currentCount)} — ${action(preview.documents.effect)}`,
    `• Páginas: backup ${count(preview.documents.backupPagesCount)} | atual ${count(preview.documents.currentPagesCount)}`,
    '',
    'HOLERITES',
    `• Registros: backup ${count(preview.payslips.backupCount)} | atual ${count(preview.payslips.currentCount)} — ${action(preview.payslips.effect)}`,
    '',
    'ASSINATURA DIGITAL',
    `• Incluída no backup: ${preview.signature.backupIncluded ? 'sim' : 'não'} | atual: ${preview.signature.currentPresent === null ? 'não verificado' : (preview.signature.currentPresent ? 'presente' : 'ausente')} — ${action(preview.signature.effect)}`,
    '',
    ...preview.warnings.map(warning => `ATENÇÃO: ${warning}`),
    '',
    'Se cancelar, nenhum dado será alterado.'
  );
  return lines.join('\n');
}

function buildRestoreImpactPreview(format, backupPayload, currentSnapshot = {}) {
  if (format !== 'MHBK' && format !== 'JSON') {
    throw new Error('Formato de restauração não reconhecido para a prévia.');
  }
  if (!backupPayload || typeof backupPayload !== 'object' || Array.isArray(backupPayload)) {
    throw new Error('Payload inválido para gerar a prévia de restauração.');
  }
  const isUnified = format === 'MHBK';
  if (isUnified) {
    for (const field of ['docs', 'payslips']) {
      if (!Object.prototype.hasOwnProperty.call(backupPayload, field) || !Array.isArray(backupPayload[field])) {
        throw new Error(`Backup MHBK incompleto: campo "${field}" ausente ou inválido; restauração cancelada para evitar substituição por lista vazia.`);
      }
    }
  }
  const backupState = isUnified ? backupPayload.state : backupPayload;
  const currentState = currentSnapshot.state && typeof currentSnapshot.state === 'object'
    ? currentSnapshot.state : {};
  if (!backupState || typeof backupState !== 'object' || Array.isArray(backupState)) {
    throw new Error('Estado do backup inválido para gerar a prévia.');
  }

  const collections = {};
  for (const [key, label] of RESTORE_PREVIEW_COLLECTIONS) {
    const backupCount = countRestorePreviewArray(backupState, key);
    const currentCount = countRestorePreviewArray(currentState, key);
    if (backupCount !== null || currentCount !== null) {
      collections[key] = {
        label,
        backupCount,
        currentCount,
        effect: backupCount === null ? 'schema-default' : 'replace'
      };
    }
  }

  const backupFinance = backupState.finance && typeof backupState.finance === 'object'
    ? backupState.finance : null;
  const currentFinance = currentState.finance && typeof currentState.finance === 'object'
    ? currentState.finance : null;
  const finance = {};
  for (const key of RESTORE_PREVIEW_FINANCE_COLLECTIONS) {
    const backupCount = countRestorePreviewArray(backupFinance, key);
    const currentCount = countRestorePreviewArray(currentFinance, key);
    if (backupCount !== null || currentCount !== null) {
      finance[key] = { backupCount, currentCount, effect: backupCount === null ? 'schema-default' : 'replace' };
    }
  }

  const backupDocs = isUnified && Array.isArray(backupPayload.docs) ? backupPayload.docs : null;
  const backupPayslips = isUnified && Array.isArray(backupPayload.payslips) ? backupPayload.payslips : null;
  const backupPages = backupDocs === null ? null : backupDocs.reduce(
    (sum, doc) => sum + (doc && Array.isArray(doc.pages) ? doc.pages.filter(size => size !== null && size !== undefined && size !== 0).length : 0), 0
  );
  const currentDocs = Array.isArray(currentSnapshot.docs) ? currentSnapshot.docs : null;
  const currentPayslips = Array.isArray(currentSnapshot.payslips) ? currentSnapshot.payslips : null;
  const backupHasSignature = Boolean(isUnified && backupPayload.extras
    && Object.prototype.hasOwnProperty.call(backupPayload.extras, 'encryptedSignature')
    && backupPayload.extras.encryptedSignature !== null
    && backupPayload.extras.encryptedSignature !== undefined);

  return {
    format,
    exportedAt: typeof backupPayload.exportedAt === 'string' ? backupPayload.exportedAt : null,
    schemaVersion: typeof backupState.schemaVersion === 'string' ? backupState.schemaVersion : null,
    totalBytes: Number.isFinite(currentSnapshot.fileSize) ? currentSnapshot.fileSize : null,
    scope: isUnified ? 'state-documents-payslips' : 'state-only',
    collections,
    finance,
    documents: {
      backupCount: backupDocs === null ? null : backupDocs.length,
      backupPagesCount: backupPages,
      currentCount: currentDocs === null ? null : currentDocs.length,
      currentPagesCount: currentDocs === null ? null : currentDocs.reduce(
        (sum, doc) => sum + (doc && Array.isArray(doc.pages) ? doc.pages.filter(Boolean).length : 0), 0
      ),
      effect: isUnified ? 'replace' : 'preserve'
    },
    payslips: {
      backupCount: backupPayslips === null ? null : backupPayslips.length,
      currentCount: currentPayslips === null ? null : currentPayslips.length,
      effect: isUnified ? 'replace' : 'preserve'
    },
    signature: {
      backupIncluded: backupHasSignature,
      currentPresent: typeof currentSnapshot.signaturePresent === 'boolean' ? currentSnapshot.signaturePresent : null,
      effect: isUnified ? (backupHasSignature ? 'replace' : 'preserve') : 'preserve'
    },
    warnings: isUnified
      ? ['Esta operação substitui os dados principais, documentos e holerites atuais; não é uma mesclagem.']
      : ['Este JSON substitui somente os dados principais. Documentos, holerites e assinatura digital atuais serão preservados.']
  };
}

async function restoreUnifiedEncryptedBackup(file, pass, impactConfirmed = false) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.byteLength < 38) throw new Error('Arquivo corrompido ou incompleto.');
  const magic = td.decode(buf.slice(0, 5));
  if (magic !== MHBK_MAGIC_V1 && magic !== MHBK_MAGIC_V2) {
    throw new Error('Formato de arquivo inválido.');
  }

  const salt = buf.slice(5, 21);
  const iv = buf.slice(21, 33);
  const cipher = buf.slice(33);
  let decrypted;
  try {
    decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await deriveAesKey(pass, salt), cipher);
  } catch (e) {
    throw new Error('Senha incorreta ou arquivo adulterado.');
  }

  let plainBuf = decrypted;
  if (magic === MHBK_MAGIC_V2) {
    if (decrypted.byteLength < 36) throw new Error('Integridade do backup inválida.');
    const expectedHash = new Uint8Array(decrypted.slice(0, 32));
    plainBuf = decrypted.slice(32);
    const actualHash = new Uint8Array(await crypto.subtle.digest('SHA-256', plainBuf));
    for (let i = 0; i < 32; i++) {
      if (expectedHash[i] !== actualHash[i]) throw new Error('Integridade do arquivo comprometida.');
    }
  }

  if (plainBuf.byteLength < 4) throw new Error('Conteúdo corrompido.');
  const jsonLen = new DataView(plainBuf).getUint32(0, true);
  if (4 + jsonLen > plainBuf.byteLength) throw new Error('Cabeçalho de backup inválido.');
  const info = JSON.parse(td.decode(plainBuf.slice(4, 4 + jsonLen)));
  if (!info || typeof info !== 'object' || Array.isArray(info) || !info.state || typeof info.state !== 'object' || Array.isArray(info.state) || !Array.isArray(info.state.companies)) {
    throw new Error('Estrutura de dados inválida.');
  }
  // Um backup unificado precisa declarar explicitamente as duas stores.
  // Campo ausente não significa coleção vazia: rejeitar evita apagar dados atuais
  // ao restaurar arquivos antigos/incompletos ou payloads malformados.
  for (const field of ['docs', 'payslips']) {
    if (!Object.prototype.hasOwnProperty.call(info, field) || !Array.isArray(info[field])) {
      throw new Error(`Backup MHBK incompleto: campo "${field}" ausente ou inválido. Nenhum dado foi alterado.`);
    }
  }
  const payloadTreeValidation = validateJsonBackupTree(info);
  if (!payloadTreeValidation.ok) throw new Error(payloadTreeValidation.reason);
  const stateValidation = validateLegacyJsonBackup(info.state);
  if (!stateValidation.ok) {
    throw new Error('Estado do backup inválido: ' + stateValidation.reason);
  }
  if (info.docs !== undefined && info.docs !== null) {
    const docsValidation = validateBackupObjectArray(info.docs, 'docs');
    if (!docsValidation.ok) throw new Error(docsValidation.reason);
  }
  if (info.payslips !== undefined && info.payslips !== null) {
    const payslipsValidation = validateBackupObjectArray(info.payslips, 'payslips');
    if (!payslipsValidation.ok) throw new Error(payslipsValidation.reason);
  }

  let pos = 4 + jsonLen;
  const restoredDocs = [];
  const hasSigField = Boolean(info.extras && Object.prototype.hasOwnProperty.call(info.extras, 'encryptedSignature') && info.extras.encryptedSignature !== null && info.extras.encryptedSignature !== undefined);
  const restoredSigRaw = hasSigField ? info.extras.encryptedSignature : null;
  if (hasSigField && !isValidEncryptedSigPayload(restoredSigRaw)) {
    throw new Error('Assinatura digital no backup possui estrutura inválida ou corrompida.');
  }

  if (Array.isArray(info.docs)) {
    for (const d of info.docs) {
      if (!isValidPageTypes(d)) {
        throw new Error(`Metadados de MIME inválidos para o documento "${(d && (d.name || d.id)) || 'sem nome'}".`);
      }
      const pages = [];
      const rawTypes = Array.isArray(d.pageTypes) ? d.pageTypes : null;
      if (d.pages !== undefined && d.pages !== null && !Array.isArray(d.pages)) {
        throw new Error(`Lista de páginas inválida para o documento "${(d && (d.name || d.id)) || 'sem nome'}".`);
      }
      const pageSizes = d.pages || [];
      for (let idx = 0; idx < pageSizes.length; idx++) {
        const sz = pageSizes[idx];
        if (sz === null || sz === undefined || sz === 0) {
          pages.push(null);
          continue;
        }
        if (typeof sz !== 'number' || !Number.isInteger(sz) || sz < 0) {
          throw new Error(`Tamanho de página inválido para o documento "${(d && (d.name || d.id)) || 'sem nome'}".`);
        }
        if (sz > plainBuf.byteLength - pos) throw new Error('Arquivo de documentos truncado ou corrompido.');
        const mime = (rawTypes && rawTypes[idx]) ? rawTypes[idx] : 'image/jpeg';
        pages.push(new Blob([plainBuf.slice(pos, pos + sz)], { type: mime }));
        pos += sz;
      }
      restoredDocs.push({ ...d, pages });
    }
  }
  // O payload binário deve ser consumido integralmente; sobras indicam estrutura inconsistente.
  if (pos !== plainBuf.byteLength) {
    throw new Error('Arquivo de backup contém bytes excedentes ou dados não referenciados pelos metadados.');
  }
  const restoredPayslips = Array.isArray(info.payslips) ? info.payslips : [];
  if (info.manifest) {
    if (info.manifest.docsCount !== undefined && restoredDocs.length !== info.manifest.docsCount) {
      throw new Error(`Contagem de documentos divergente (${restoredDocs.length}/${info.manifest.docsCount}).`);
    }
    if (info.manifest.payslipsCount !== undefined && restoredPayslips.length !== info.manifest.payslipsCount) {
      throw new Error(`Contagem de holerites divergente (${restoredPayslips.length}/${info.manifest.payslipsCount}).`);
    }
  }

  // Never replace a degraded IndexedDB store while it may contain session-only records.
  // Those records are not part of the strict durable snapshot used by rollback.
  if (idbDocsTemporary || idbPayslipsTemporary) {
    throw new Error('Armazenamento temporário detectado em documentos ou holerites. Restauração cancelada sem alterar dados; recupere ou exporte os registros temporários primeiro.');
  }

  // Snapshot previous state & IndexedDB stores for transactional rollback
  const prevStateSnapshot = JSON.parse(JSON.stringify(state));
  const prevWasCorrupted = storageRecoveryState.corrupted;
  let restoredPrimaryStateSnapshot = null;
  let prevSigRaw = null;
  let prevSigReadOk = true;
  if (hasSigField) {
    try {
      prevSigRaw = localStorage.getItem(SIG_STORAGE_KEY);
    } catch (e) {
      throw new Error('Não foi possível ler a assinatura digital atual para garantir o rollback. Restauração cancelada preventivamente sem alterar seus dados.');
    }
  } else {
    try {
      prevSigRaw = localStorage.getItem(SIG_STORAGE_KEY);
    } catch (e) {
      prevSigReadOk = false;
    }
  }
  let prevDocs = [];
  let prevPayslips = [];
  try {
    prevDocs = await listAllDocRecordsStrict();
    prevPayslips = await listAllPayslipRecordsStrict();
  } catch (e) {
    throw new Error('IndexedDB indisponível: restauração cancelada para evitar gravação apenas temporária.');
  }

  if (!impactConfirmed) {
    if (typeof openConfirm !== 'function') {
      throw new Error('Não foi possível abrir a confirmação da prévia. Nenhum dado foi alterado.');
    }
    const preview = buildRestoreImpactPreview('MHBK', info, {
      state,
      docs: prevDocs,
      payslips: prevPayslips,
      signaturePresent: prevSigRaw !== null,
      fileSize: file.size
    });
    preview.fileName = file.name || 'arquivo selecionado';
    openConfirm(
      'Revisar impacto da restauração',
      formatRestoreImpactPreviewMessage(preview),
      async () => {
        try {
          await restoreUnifiedEncryptedBackup(file, pass, true);
        } catch (restoreError) {
          if (typeof showToast === 'function') {
            showToast(restoreError && restoreError.message ? restoreError.message : 'Falha ao restaurar o backup.', 'error');
          }
        }
      }
    );
    return { ok: false, stage: 'confirmation-required', preview };
  }

  // Antes da primeira escrita operacional, persistir e reler uma cópia MHBK
  // criptografada do estado atual. Se qualquer etapa falhar, a restauração para aqui.
  if (storageRecoveryState && storageRecoveryState.corrupted) {
    throw new Error('O estado principal está sinalizado como corrompido. A cópia automática não pode ser tratada como confiável; restauração bloqueada preventivamente.');
  }
  if (!window.MeuHubRecoveryStore || typeof window.MeuHubRecoveryStore.createVerifiedCopy !== 'function') {
    throw new Error('Armazenamento independente de recuperação indisponível. Nenhum dado foi alterado.');
  }
  const recoveryBlob = await createUnifiedEncryptedBackup(pass, { returnBlob: true });
  await window.MeuHubRecoveryStore.createVerifiedCopy(recoveryBlob, { source: 'MHBK' });

  window.isCriticalOpRunning = true;
  try {
    state = migrateState(info.state);
    // Keep a detached copy so an incomplete multi-store restore can leave the
    // in-memory primary state aligned with the durable primary state, if verified.
    restoredPrimaryStateSnapshot = JSON.parse(JSON.stringify(state));
    if (!saveState(true)) {
      throw new Error('Falha ao gravar dados principais no navegador.');
    }
    const savedPayslipsCount = await replaceAllPayslipsTransactional(restoredPayslips);
    const savedDocsCount = await replaceAllDocsTransactional(restoredDocs);
    // Verificação pós-gravação integral: metadados, páginas Blob, MIME e bytes.
    const verifiedDocs = await listAllDocRecordsStrict();
    const verifiedPayslips = await listAllPayslipRecordsStrict();
    if (!await verifyRestoredDocuments(restoredDocs, verifiedDocs)) {
      throw new Error('Conferência integral de metadados e bytes dos documentos restaurados falhou.');
    }
    if (!verifyRestoredPayslips(restoredPayslips, verifiedPayslips)) {
      throw new Error('Conferência integral do conteúdo dos holerites restaurados falhou.');
    }
    if (hasSigField) {
      localStorage.setItem(SIG_STORAGE_KEY, restoredSigRaw);
      const verifySig = localStorage.getItem(SIG_STORAGE_KEY);
      if (verifySig !== restoredSigRaw) {
        throw new Error('Falha na verificação da assinatura digital restaurada.');
      }
    }
    memoryDocsFallback = [...restoredDocs];
    memoryPayslipsFallback = [...restoredPayslips];

    if (typeof applyTheme === 'function') applyTheme();
    if (typeof renderHome === 'function') renderHome();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (!document.getElementById('view-finance-hub').classList.contains('hidden') && typeof renderFinanceHub === 'function') renderFinanceHub();
    if (!document.getElementById('view-docs-hub').classList.contains('hidden') && typeof loadAndRenderDocs === 'function') loadAndRenderDocs();
    // Discard the preserved corrupt source only after all restore steps above succeed.
    clearCorruptionState();
    const recModal = document.getElementById('modal-data-recovery');
    if (recModal) recModal.classList.add('hidden');
    const totalPagesRestored = restoredDocs.reduce((s, d) => s + (d.pages || []).filter(Boolean).length, 0);
    const report = {
      ok: true,
      formatVersion: magic,
      recordsCount: (state.records || []).length,
      docsCount: savedDocsCount,
      pagesCount: totalPagesRestored,
      payslipsCount: savedPayslipsCount,
      totalBytes: file.size,
      validationStatus: 'RESTAURAÇÃO CONFIRMADA'
    };
    if (typeof saveBackupMeta === 'function') {
      saveBackupMeta({
        lastRestoreAt: new Date().toISOString(),
        lastRestoreResult: `Sucesso (${magic}: ${report.recordsCount} pts, ${report.docsCount} docs, ${report.payslipsCount} holerites)`
      });
    }
    showToast(`Backup restaurado (${report.recordsCount} pts, ${report.docsCount} docs, ${report.pagesCount} págs, ${report.payslipsCount} holerites)!`, 'success');
    return report;
  } catch (err) {
    if (typeof saveBackupMeta === 'function') {
      saveBackupMeta({
        lastRestoreAt: new Date().toISOString(),
        lastRestoreResult: `Revertida: ${err && err.message ? err.message : 'erro de gravação'}`
      });
    }
    // Rollback transacional com rastreamento explícito por componente
    const rollbackErrors = [];
    if (prevWasCorrupted) {
      // The prior durable primary state was already corrupt, so it cannot be
      // restored as a trustworthy snapshot. If the attempted restore did commit,
      // keep memory aligned with that exact durable value rather than displaying
      // a different in-memory state. Otherwise retain the pre-operation session
      // snapshot and keep the corruption lockout active.
      let durablePrimaryMatchesRestored = false;
      if (restoredPrimaryStateSnapshot) {
        try {
          durablePrimaryMatchesRestored =
            localStorage.getItem(STORAGE_KEY) === JSON.stringify(restoredPrimaryStateSnapshot);
        } catch (e) {}
      }
      state = durablePrimaryMatchesRestored
        ? restoredPrimaryStateSnapshot
        : prevStateSnapshot;
    } else {
      state = prevStateSnapshot;
    }
    if (!prevWasCorrupted) {
      try {
        if (!saveState(true)) rollbackErrors.push('dados principais');
      } catch (e1) {
        console.error('[Rollback] Falha ao reverter dados principais:', e1);
        rollbackErrors.push('dados principais');
      }
    } else {
      // There is no trustworthy prior state snapshot to restore. Preserve the
      // corruption evidence and report the primary-state rollback as incomplete.
      rollbackErrors.push('dados principais (estado anterior corrompido; rollback indisponível)');
    }
    try {
      await replaceAllPayslipsTransactional(prevPayslips);
    } catch (e2) {
      console.error('[Rollback] Falha ao reverter holerites:', e2);
      rollbackErrors.push('holerites');
    }
    try {
      await replaceAllDocsTransactional(prevDocs);
    } catch (e3) {
      console.error('[Rollback] Falha ao reverter documentos:', e3);
      rollbackErrors.push('documentos');
    }
    if (hasSigField && prevSigReadOk) {
      try {
        if (prevSigRaw === null) {
          localStorage.removeItem(SIG_STORAGE_KEY);
        } else {
          localStorage.setItem(SIG_STORAGE_KEY, prevSigRaw);
          if (localStorage.getItem(SIG_STORAGE_KEY) !== prevSigRaw) {
            throw new Error('Verificação de rollback da assinatura falhou');
          }
        }
      } catch (e4) {
        console.error('[Rollback] Falha ao reverter assinatura digital:', e4);
        rollbackErrors.push('assinatura digital');
      }
    }
    const baseMsg = err && err.message ? err.message : 'erro de gravação';
    if (rollbackErrors.length > 0) {
      const detail = `Atenção: restauração falhou (${baseMsg}) e o rollback automático NÃO pôde ser concluído integralmente para: ${rollbackErrors.join(', ')}. Não feche o app e exporte seus dados atuais para diagnóstico.`;
      if (typeof saveBackupMeta === 'function') {
        saveBackupMeta({ lastRestoreResult: `Falha com rollback incompleto (${rollbackErrors.join(', ')})` });
      }
      throw new Error(detail);
    }
    throw new Error(`Restauração revertida: ${baseMsg}`);
  } finally {
    window.isCriticalOpRunning = false;
    if (typeof window.notifyCriticalOpFinished === 'function') window.notifyCriticalOpFinished();
  }
}

function validateJsonBackupTree(root) {
  const stack = [{ value: root, depth: 0 }];
  let visited = 0;
  const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor']);
  while (stack.length) {
    const current = stack.pop();
    const value = current.value;
    if (!value || typeof value !== 'object') continue;
    visited++;
    if (visited > 500000 || current.depth > 50) {
      return { ok: false, reason: 'O backup excede os limites de complexidade permitidos.' };
    }
    if (Array.isArray(value)) {
      if (value.length > 100000) return { ok: false, reason: 'Uma lista do backup excede o limite de 100.000 itens.' };
      for (const item of value) {
        if (item && typeof item === 'object') stack.push({ value: item, depth: current.depth + 1 });
      }
      continue;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      return { ok: false, reason: 'O backup contém um objeto com protótipo inesperado.' };
    }
    for (const key of Object.keys(value)) {
      if (forbiddenKeys.has(key)) {
        return { ok: false, reason: 'O backup contém uma propriedade reservada e potencialmente insegura.' };
      }
      if (key.length > 256) return { ok: false, reason: 'O backup contém um nome de campo excessivamente longo.' };
      const child = value[key];
      if (child && typeof child === 'object') stack.push({ value: child, depth: current.depth + 1 });
    }
  }
  return { ok: true };
}

function validateBackupObjectArray(value, fieldName, maxItems = 100000) {
  if (!Array.isArray(value)) return { ok: false, reason: 'O campo "' + fieldName + '" deve ser uma lista.' };
  if (value.length > maxItems) return { ok: false, reason: 'O campo "' + fieldName + '" excede o limite de ' + maxItems + ' itens.' };
  const seenIds = new Set();
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.getPrototypeOf(item) !== Object.prototype) {
      return { ok: false, reason: 'Item inválido em "' + fieldName + '[' + i + ']".' };
    }
    if (item.id !== undefined && typeof item.id !== 'string' && typeof item.id !== 'number') {
      return { ok: false, reason: 'Identificador inválido em "' + fieldName + '[' + i + ']".' };
    }
    if (typeof item.id === 'string' && (!item.id.trim() || item.id.length > 128)) {
      return { ok: false, reason: 'Identificador vazio ou excessivamente longo em "' + fieldName + '[' + i + ']".' };
    }
    if (typeof item.id === 'number' && !Number.isFinite(item.id)) {
      return { ok: false, reason: 'Identificador numérico inválido em "' + fieldName + '[' + i + ']".' };
    }
    if (item.id !== undefined) {
      const canonicalId = typeof item.id + ':' + String(item.id);
      if (seenIds.has(canonicalId)) {
        return { ok: false, reason: 'Identificador duplicado em "' + fieldName + '[' + i + ']".' };
      }
      seenIds.add(canonicalId);
    }
  }
  return { ok: true };
}

function isRealISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!Number.isInteger(year) || year < 1 || month < 1 || month > 12 || day < 1) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function validatePayslipStatementRecords(value, fieldName = 'payslipStatements') {
  const listCheck = validateBackupObjectArray(value, fieldName);
  if (!listCheck.ok) return listCheck;
  for (let i = 0; i < value.length; i++) {
    const statement = value[i];
    const prefix = fieldName + '[' + i + ']';
    if (typeof statement.companyId !== 'string' || !statement.companyId.trim()) {
      return { ok: false, reason: 'Empresa inválida em "' + prefix + '".' };
    }
    if (typeof statement.referenceMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(statement.referenceMonth)) {
      return { ok: false, reason: 'Mês de referência inválido em "' + prefix + '".' };
    }
    if (typeof statement.currency !== 'string' || !statement.currency.trim()) {
      return { ok: false, reason: 'Moeda inválida em "' + prefix + '".' };
    }
    if (!Array.isArray(statement.earnings) || !Array.isArray(statement.deductions) || statement.earnings.length === 0) {
      return { ok: false, reason: 'Proventos ou descontos inválidos em "' + prefix + '".' };
    }
    for (const kind of ['earnings', 'deductions']) {
      if (statement[kind].length > 100) return { ok: false, reason: 'Muitas linhas em "' + prefix + '.' + kind + '".' };
      for (let j = 0; j < statement[kind].length; j++) {
        const line = statement[kind][j];
        if (!line || typeof line !== 'object' || Array.isArray(line) || typeof line.description !== 'string' || !line.description.trim() || line.description.length > 120 || typeof line.amount !== 'number' || !Number.isFinite(line.amount) || line.amount < 0) {
          return { ok: false, reason: 'Linha inválida em "' + prefix + '.' + kind + '[' + j + ']".' };
        }
      }
    }
    const gross = statement.earnings.reduce((sum, line) => sum + line.amount, 0);
    const deductions = statement.deductions.reduce((sum, line) => sum + line.amount, 0);
    if (!Number.isFinite(statement.grossTotal) || !Number.isFinite(statement.deductionsTotal) || !Number.isFinite(statement.netTotal)
      || Math.abs(gross - statement.grossTotal) > 0.01
      || Math.abs(deductions - statement.deductionsTotal) > 0.01
      || Math.abs((gross - deductions) - statement.netTotal) > 0.01) {
      return { ok: false, reason: 'Totais divergentes em "' + prefix + '".' };
    }
    if (statement.paymentDate !== null && statement.paymentDate !== undefined && statement.paymentDate !== '' && (typeof statement.paymentDate !== 'string' || !isRealISODate(statement.paymentDate))) {
      return { ok: false, reason: 'Data de pagamento inválida em "' + prefix + '".' };
    }
    if (statement.notes !== undefined && (typeof statement.notes !== 'string' || statement.notes.length > 2000)) {
      return { ok: false, reason: 'Observações inválidas em "' + prefix + '".' };
    }
  }
  return { ok: true };
}

function parseSchemaVersionParts(ver) {
  if (typeof ver !== 'string') return null;
  const trimmed = ver.trim();
  const m = /^(\d+)\.(\d+)$/.exec(trimmed);
  if (!m) return null;
  return [Number(m[1]), Number(m[2])];
}

function validateLegacyJsonBackup(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'INVALID_ROOT', reason: 'A raiz do arquivo JSON não é um objeto válido.' };
  }

  const treeValidation = validateJsonBackupTree(parsed);
  if (!treeValidation.ok) {
    return { ok: false, code: 'UNSAFE_JSON_TREE', reason: treeValidation.reason };
  }

  const currentParts = parseSchemaVersionParts(typeof CURRENT_SCHEMA_VERSION === 'string' ? CURRENT_SCHEMA_VERSION : '3.7') || [3, 7];
  let legacyNoSchema = false;
  let schemaLabel = 'sem versão (legado)';
  const warnings = [];

  if (parsed.schemaVersion === undefined || parsed.schemaVersion === null || parsed.schemaVersion === '') {
    legacyNoSchema = true;
    warnings.push('Backup sem campo schemaVersion (será migrado como legado).');
  } else {
    const fileParts = parseSchemaVersionParts(parsed.schemaVersion);
    if (!fileParts) {
      return { ok: false, code: 'INVALID_SCHEMA_FORMAT', reason: `Formato de schemaVersion inválido: "${String(parsed.schemaVersion)}".` };
    }
    schemaLabel = `v${parsed.schemaVersion.trim()}`;
    if (fileParts[0] !== currentParts[0] || fileParts[1] > currentParts[1]) {
      return {
        ok: false,
        code: 'INCOMPATIBLE_SCHEMA',
        reason: `Versão de schema incompatível (${schemaLabel}). Versões suportadas: ${currentParts[0]}.0 até ${currentParts[0]}.${currentParts[1]}.`
      };
    }
  }

  const companiesValidation = validateBackupObjectArray(parsed.companies, 'companies', 10000);
  if (!companiesValidation.ok) {
    return { ok: false, code: 'INVALID_COMPANY_LIST', reason: companiesValidation.reason };
  }

  if (!Array.isArray(parsed.companies)) {
    return { ok: false, code: 'INVALID_COMPANIES', reason: 'O campo obrigatório "companies" está ausente ou não é uma lista.' };
  }
  for (let i = 0; i < parsed.companies.length; i++) {
    const comp = parsed.companies[i];
    if (!comp || typeof comp !== 'object' || Array.isArray(comp)) {
      return { ok: false, code: 'INVALID_COMPANY_ITEM', reason: `Item inválido em "companies[${i}]".` };
    }
    const hasName = typeof comp.name === 'string' && comp.name.trim().length > 0;
    const hasId = typeof comp.id === 'string' && comp.id.trim().length > 0;
    if (!hasName && !hasId) {
      return { ok: false, code: 'COMPANY_MISSING_ID_OR_NAME', reason: `Empresa em "companies[${i}]" sem nome ou identificador válido.` };
    }
  }

  const optionalArrays = ['records', 'history', 'dependents', 'payments', 'paymentConferences', 'payslipStatements', 'expenses', 'trash'];
  for (const key of optionalArrays) {
    if (parsed[key] === undefined || parsed[key] === null) continue;
    const check = validateBackupObjectArray(parsed[key], key);
    if (!check.ok) return { ok: false, code: 'INVALID_ARRAY_ITEM', reason: check.reason };
  }
  if (parsed.payslipStatements !== undefined && parsed.payslipStatements !== null) {
    const payslipCheck = validatePayslipStatementRecords(parsed.payslipStatements);
    if (!payslipCheck.ok) return { ok: false, code: 'INVALID_PAYSLIP_STATEMENT', reason: payslipCheck.reason };
  }

  for (const key of optionalArrays) {
    if (parsed[key] !== undefined && parsed[key] !== null && !Array.isArray(parsed[key])) {
      return { ok: false, code: 'INVALID_ARRAY_FIELD', reason: `O campo "${key}" deve ser uma lista.` };
    }
  }

  if (parsed.finance !== undefined && parsed.finance !== null) {
    if (typeof parsed.finance !== 'object' || Array.isArray(parsed.finance)) {
      return { ok: false, code: 'INVALID_FINANCE_OBJECT', reason: 'O campo "finance" deve ser um objeto válido.' };
    }
    const finArrays = [
      'accounts', 'transactions', 'investments', 'otherAssets', 'debts', 'goals',
      'fxRates', 'netWorthSnapshots', 'investmentEvents', 'investmentOperations',
      'investmentQuotes', 'investmentCorporateActions', 'cards',
      'cardPurchases', 'cardInvoicePayments', 'finHistory', 'trash'
    ];
    for (const key of finArrays) {
      if (parsed.finance[key] === undefined || parsed.finance[key] === null) continue;
      const check = validateBackupObjectArray(parsed.finance[key], 'finance.' + key);
      if (!check.ok) return { ok: false, code: 'INVALID_FINANCE_ARRAY_ITEM', reason: check.reason };
    }
    if (parsed.finance.emergencyReserve && parsed.finance.emergencyReserve.entries !== undefined) {
      const check = validateBackupObjectArray(parsed.finance.emergencyReserve.entries, 'finance.emergencyReserve.entries');
      if (!check.ok) return { ok: false, code: 'INVALID_FINANCE_ARRAY_ITEM', reason: check.reason };
    }
  }

  const summary = {
    schemaLabel,
    legacyNoSchema,
    companiesCount: parsed.companies.length,
    recordsCount: Array.isArray(parsed.records) ? parsed.records.length : 0,
    hasFinance: Boolean(parsed.finance && typeof parsed.finance === 'object'),
    accountsCount: parsed.finance && Array.isArray(parsed.finance.accounts) ? parsed.finance.accounts.length : 0,
    transactionsCount: parsed.finance && Array.isArray(parsed.finance.transactions) ? parsed.finance.transactions.length : 0
  };
  return { ok: true, warnings, summary };
}

async function prepareRecoveryCopyForLegacyJsonRestore(pass) {
  if (storageRecoveryState && storageRecoveryState.corrupted) {
    throw new Error('O estado principal está sinalizado como corrompido. Não é seguro gerar uma cópia automática; restauração JSON bloqueada.');
  }
  if (!window.MeuHubRecoveryStore || typeof window.MeuHubRecoveryStore.createVerifiedCopy !== 'function') {
    throw new Error('Armazenamento independente de recuperação indisponível. Nenhum dado foi alterado.');
  }
  const recoveryBlob = await createUnifiedEncryptedBackup(pass, { returnBlob: true });
  await window.MeuHubRecoveryStore.createVerifiedCopy(recoveryBlob, { source: 'JSON' });
}

function executeLegacyJsonRestore(parsed) {
  const validation = validateLegacyJsonBackup(parsed);
  if (!validation.ok) {
    console.warn('[MeuHub JSON Restore] Validação rejeitou backup:', validation.code, validation.reason);
    if (typeof showToast === 'function') showToast(`Backup JSON inválido: ${validation.reason}`, 'error');
    return { ok: false, stage: 'validate', error: validation.reason, code: validation.code };
  }

  window.isCriticalOpRunning = true;
  let prev = null;
  let candidateSnapshot = null;
  let durableCommitConfirmed = false;
  const candidateMatchesDurableStorage = () => {
    if (!candidateSnapshot) return false;
    try {
      return localStorage.getItem(STORAGE_KEY) === JSON.stringify(candidateSnapshot);
    } catch (e) {
      return false;
    }
  };
  try {
    prev = JSON.parse(JSON.stringify(state));
    const workingCopy = JSON.parse(JSON.stringify(parsed));
    let migrated;
    try {
      migrated = migrateState(workingCopy);
      if (!migrated || typeof migrated !== 'object' || !Array.isArray(migrated.companies)) {
        throw new Error('migrateState retornou estrutura inválida.');
      }
    } catch (migErr) {
      console.error('[MeuHub JSON Restore] Erro em migrateState():', migErr);
      state = prev;
      if (typeof showToast === 'function') {
        showToast('Não foi possível migrar o backup JSON. Seus dados atuais foram preservados.', 'error');
      }
      return { ok: false, stage: 'migrate', error: migErr && migErr.message ? migErr.message : String(migErr) };
    }

    state = migrated;
    candidateSnapshot = JSON.parse(JSON.stringify(migrated));
    let saved = false;
    try {
      saved = Boolean(saveState(true));
    } catch (saveErr) {
      console.error('[MeuHub JSON Restore] Exceção ao gravar backup:', saveErr);
      state = candidateMatchesDurableStorage() ? candidateSnapshot : prev;
      if (typeof showToast === 'function') {
        showToast(
          candidateMatchesDurableStorage()
            ? 'O backup foi gravado, mas a confirmação da gravação falhou. Os dados foram mantidos alinhados ao armazenamento; recarregue o aplicativo antes de continuar.'
            : 'Erro ao salvar o backup restaurado. Os dados anteriores da sessão foram preservados e a gravação deve ser verificada.',
          'error'
        );
      }
      return { ok: false, stage: 'save', error: saveErr && saveErr.message ? saveErr.message : String(saveErr) };
    }

    if (!saved) {
      const durableCandidate = candidateMatchesDurableStorage();
      state = durableCandidate ? candidateSnapshot : prev;
      return {
        ok: false,
        stage: 'save',
        error: durableCandidate
          ? 'A gravação não foi confirmada, mas o conteúdo restaurado está presente no armazenamento. Recarregue o aplicativo antes de continuar.'
          : 'saveState(true) retornou false'
      };
    }

    durableCommitConfirmed = true;
    if (typeof clearCorruptionState === 'function') clearCorruptionState();
    const recModal = document.getElementById('modal-data-recovery');
    if (recModal) recModal.classList.add('hidden');
    if (typeof closeModal === 'function') closeModal('modal-general-settings');
    if (typeof applyTheme === 'function') applyTheme();
    if (typeof renderHome === 'function') renderHome();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (typeof showToast === 'function') showToast('Backup JSON restaurado com sucesso!', 'success');
    return { ok: true, summary: validation.summary, warnings: validation.warnings };
  } catch (err) {
    console.error('[MeuHub JSON Restore] Erro inesperado na restauração JSON:', err);
    if (prev !== null) {
      state = durableCommitConfirmed || candidateMatchesDurableStorage()
        ? candidateSnapshot
        : prev;
    }
    if (typeof showToast === 'function') {
      showToast(
        durableCommitConfirmed
          ? 'O backup foi gravado, mas houve falha ao atualizar a interface. Recarregue o aplicativo para concluir a atualização visual.'
          : candidateMatchesDurableStorage()
            ? 'O backup está presente no armazenamento, mas a confirmação final falhou. Recarregue o aplicativo antes de continuar.'
            : 'Falha inesperada na restauração JSON. Os dados anteriores da sessão foram preservados.',
        'error'
      );
    }
    return { ok: false, stage: 'unexpected', error: err && err.message ? err.message : String(err) };
  } finally {
    window.isCriticalOpRunning = false;
    if (typeof window.notifyCriticalOpFinished === 'function') window.notifyCriticalOpFinished();
  }
}

function initBackupListeners() {
  document.getElementById('btn-export-enc-backup').addEventListener('click', () => {
    askEncryptedBackupPass(true, createUnifiedEncryptedBackup);
  });
  document.getElementById('input-restore-enc-backup').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    askEncryptedBackupPass(false, (p) => restoreUnifiedEncryptedBackup(f, p));
  });

  const btnDiag = document.getElementById('btn-open-backup-diag');
  if (btnDiag) {
    btnDiag.addEventListener('click', () => {
      const meta = typeof getBackupMeta === 'function' ? getBackupMeta() : {};
      const box = document.getElementById('backup-diag-content');
      if (box) {
        const fmtDt = (iso) => iso ? new Date(iso).toLocaleString('pt-BR') : 'Nenhum registro';
        box.innerHTML = `
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Último backup</p><p class="font-bold text-slate-800 mt-0.5">${esc(fmtDt(meta.lastBackupAt))}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Formato</p><p class="font-bold text-slate-800 mt-0.5">${esc(meta.formatVersion || '--')}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Registros de Ponto</p><p class="font-bold text-slate-800 mt-0.5">${esc(meta.recordsCount !== undefined ? meta.recordsCount : (state.records || []).length)}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Documentos / Páginas</p><p class="font-bold text-slate-800 mt-0.5">${esc(meta.docsCount ?? '--')} docs / ${esc(meta.pagesCount ?? '--')} págs</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Holerites / Fotos</p><p class="font-bold text-slate-800 mt-0.5">${esc(meta.payslipsCount ?? '--')}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Armazenamento IDB</p><p class="font-bold ${(idbDocsTemporary || idbPayslipsTemporary) ? 'text-rose-600' : 'text-emerald-700'} mt-0.5">${(idbDocsTemporary || idbPayslipsTemporary) ? 'Temporário (risco)' : 'Persistente OK'}</p></div>
          </div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs space-y-1 mt-2">
            <p><span class="text-slate-400 font-bold uppercase text-[10px]">Validação:</span> <strong class="text-slate-800">${esc(meta.validationStatus || 'Aguardando primeiro backup')}</strong></p>
            <p><span class="text-slate-400 font-bold uppercase text-[10px]">Última restauração:</span> <strong class="text-slate-800">${esc(meta.lastRestoreAt ? `${fmtDt(meta.lastRestoreAt)} · ${meta.lastRestoreResult || ''}` : 'Nenhuma restauração executada')}</strong></p>
          </div>
        `;
      }
      document.getElementById('modal-backup-diag').classList.remove('hidden');
    });
  }

  document.getElementById('btn-export-backup').addEventListener('click', () => {
    downloadFile(`backup_meu_hub_${toLocalDateStr()}.json`, JSON.stringify(state, null, 2), 'application/json');
    showToast('Backup JSON baixado!', 'success');
  });

  document.getElementById('input-restore-backup').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      e.target.value = '';
      showToast('Backup JSON excede o limite de 25 MB. Use o Backup Unificado criptografado (.mhbk).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      let parsed;
      try {
        parsed = JSON.parse(reader.result);
      } catch (err) {
        console.warn('[MeuHub JSON Restore] JSON malformado:', err);
        showToast('Arquivo de backup inválido ou corrompido.', 'error');
        return;
      }
      const validation = validateLegacyJsonBackup(parsed);
      if (!validation.ok) {
        console.warn('[MeuHub JSON Restore] Backup rejeitado:', validation.code, validation.reason);
        showToast(`Backup JSON inválido: ${validation.reason}`, 'error');
        return;
      }
      let currentDocs = null;
      let currentPayslips = null;
      let signaturePresent = null;
      try { currentDocs = await listAllDocRecordsStrict(); } catch (e) {}
      try { currentPayslips = await listAllPayslipRecordsStrict(); } catch (e) {}
      try { signaturePresent = localStorage.getItem(SIG_STORAGE_KEY) !== null; } catch (e) {}
      const preview = buildRestoreImpactPreview('JSON', parsed, {
        state,
        docs: currentDocs,
        payslips: currentPayslips,
        signaturePresent,
        fileSize: file.size
      });
      preview.fileName = file.name || 'arquivo selecionado';
      openConfirm(
        'Revisar impacto da restauração JSON',
        formatRestoreImpactPreviewMessage(preview),
        () => {
          askEncryptedBackupPass(true, async (recoveryPass) => {
            await prepareRecoveryCopyForLegacyJsonRestore(recoveryPass);
            const result = executeLegacyJsonRestore(parsed);
            if (!result || !result.ok) {
              throw new Error(result && result.error ? result.error : 'A restauração JSON não foi confirmada.');
            }
          }, { recoveryOnly: true });
        }
      );
    };
    reader.onerror = () => {
      console.warn('[MeuHub JSON Restore] Falha ao ler arquivo selecionado.');
      showToast('Não foi possível ler o arquivo de backup.', 'error');
    };
    reader.readAsText(file);
    e.target.value = '';
  });
}
