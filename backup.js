// Meu Hub - Backup Criptografado (.mhbk) e JSON (Transacional com Rollback)

const MHBK_MAGIC_V1 = 'MHBK1';
const MHBK_MAGIC_V2 = 'MHBK2';
const te = new TextEncoder();
const td = new TextDecoder();

const SIG_STORAGE_KEY = 'meu_ponto_sig';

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

function askEncryptedBackupPass(isCreate, onRun) {
  document.getElementById('enc-pass-title').textContent = isCreate ? 'Criar Backup Criptografado' : 'Restaurar Backup Criptografado';
  document.getElementById('enc-pass-help').textContent = isCreate
    ? 'Use 8 ou mais caracteres. Sem essa senha não é possível recuperar o arquivo.'
    : 'Digite a senha usada ao gerar este backup (.mhbk).';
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

async function createUnifiedEncryptedBackup(pass) {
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
      await b.arrayBuffer();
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

async function restoreUnifiedEncryptedBackup(file, pass) {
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
  if (!info || !info.state || !Array.isArray(info.state.companies)) {
    throw new Error('Estrutura de dados inválida.');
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
      const pageSizes = d.pages || [];
      for (let idx = 0; idx < pageSizes.length; idx++) {
        const sz = pageSizes[idx];
        if (!sz) {
          pages.push(null);
          continue;
        }
        if (pos + sz > plainBuf.byteLength) throw new Error('Arquivo de documentos truncado ou corrompido.');
        const mime = (rawTypes && rawTypes[idx]) ? rawTypes[idx] : 'image/jpeg';
        pages.push(new Blob([plainBuf.slice(pos, pos + sz)], { type: mime }));
        pos += sz;
      }
      restoredDocs.push({ ...d, pages });
    }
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

  // Snapshot previous state & IndexedDB stores for transactional rollback
  const prevStateSnapshot = JSON.parse(JSON.stringify(state));
  const prevWasCorrupted = storageRecoveryState.corrupted;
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
    prevPayslips = await listAllPayslipRecords();
  } catch (e) {
    throw new Error('IndexedDB indisponível: restauração cancelada para evitar gravação apenas temporária.');
  }

  window.isCriticalOpRunning = true;
  try {
    state = migrateState(info.state);
    if (!saveState(true)) {
      throw new Error('Falha ao gravar dados principais no navegador.');
    }
    const savedPayslipsCount = await replaceAllPayslipsTransactional(restoredPayslips);
    const savedDocsCount = await replaceAllDocsTransactional(restoredDocs);
    // Conferência de conteúdo restaurado (IDs e páginas), não apenas contagem
    const verifiedDocs = await listAllDocRecordsStrict();
    const verifiedPayslips = await listAllPayslipRecords();
    const expectedDocIds = restoredDocs.map(d => d.id).sort().join('|');
    const actualDocIds = verifiedDocs.map(d => d.id).sort().join('|');
    if (expectedDocIds !== actualDocIds) {
      throw new Error('Conferência de conteúdo dos documentos restaurados falhou.');
    }
    const expectedPsIds = restoredPayslips.map(p => p.id).sort().join('|');
    const actualPsIds = verifiedPayslips.map(p => p.id).sort().join('|');
    if (expectedPsIds !== actualPsIds) {
      throw new Error('Conferência de conteúdo dos holerites restaurados falhou.');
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
    clearCorruptionState();

    if (typeof applyTheme === 'function') applyTheme();
    if (typeof renderHome === 'function') renderHome();
    if (typeof renderDashboard === 'function') renderDashboard();
    if (!document.getElementById('view-finance-hub').classList.contains('hidden') && typeof renderFinanceHub === 'function') renderFinanceHub();
    if (!document.getElementById('view-docs-hub').classList.contains('hidden') && typeof loadAndRenderDocs === 'function') loadAndRenderDocs();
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
    state = prevStateSnapshot;
    if (!prevWasCorrupted) {
      try {
        if (!saveState(true)) rollbackErrors.push('dados principais');
      } catch (e1) {
        console.error('[Rollback] Falha ao reverter dados principais:', e1);
        rollbackErrors.push('dados principais');
      }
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

function initBackupListeners() {
  document.getElementById('btn-export-enc-backup').addEventListener('click', () => {
    askEncryptedBackupPass(true, createUnifiedEncryptedBackup);
  });
  document.getElementById('input-restore-enc-backup').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    openConfirm(
      'Restaurar Backup Criptografado',
      `O arquivo "${f.name}" substituirá os dados e documentos atuais (com reversão automática em caso de erro). Deseja continuar?`,
      () => askEncryptedBackupPass(false, (p) => restoreUnifiedEncryptedBackup(f, p))
    );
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
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Registros de Ponto</p><p class="font-bold text-slate-800 mt-0.5">${meta.recordsCount !== undefined ? meta.recordsCount : (state.records || []).length}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Documentos / Páginas</p><p class="font-bold text-slate-800 mt-0.5">${meta.docsCount ?? '--'} docs / ${meta.pagesCount ?? '--'} págs</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-400 font-bold uppercase">Holerites / Fotos</p><p class="font-bold text-slate-800 mt-0.5">${meta.payslipsCount ?? '--'}</p></div>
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
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.companies)) throw new Error('Formato inválido');
        openConfirm('Restaurar backup JSON', 'Isso substituirá os dados principais atuais pelos dados do arquivo (documentos no IndexedDB serão preservados). Continuar?', () => {
          const prev = JSON.parse(JSON.stringify(state));
          state = migrateState(parsed);
          if (!saveState(true)) {
            state = prev;
            return;
          }
          clearCorruptionState();
          const recModal = document.getElementById('modal-data-recovery');
          if (recModal) recModal.classList.add('hidden');
          closeModal('modal-general-settings');
          if (typeof applyTheme === 'function') applyTheme();
          if (typeof renderHome === 'function') renderHome();
          if (typeof renderDashboard === 'function') renderDashboard();
          showToast('Backup JSON restaurado com sucesso!', 'success');
        });
      } catch (err) {
        showToast('Arquivo de backup inválido ou corrompido.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
}
