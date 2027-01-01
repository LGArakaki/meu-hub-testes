/* Meu Hub — cópias locais independentes de recuperação.
 * Este módulo não possui fallback em memória: qualquer falha bloqueia a operação.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'meu_hub_testes_recovery_db_v1';
  const STORE_NAME = 'recoveryCopies';
  const DB_VERSION = 1;

  function fail(message) { throw new Error(message); }

  function openRecoveryDatabase() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB || typeof root.indexedDB.open !== 'function') {
        reject(new Error('IndexedDB indisponível. A cópia de recuperação não pode ser garantida.'));
        return;
      }
      let request;
      try { request = root.indexedDB.open(DB_NAME, DB_VERSION); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('Falha ao abrir o banco de recuperação.'));
      request.onblocked = () => reject(new Error('Banco de recuperação bloqueado por outra conexão. Feche outras abas e tente novamente.'));
    });
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Falha na operação do banco de recuperação.'));
    });
  }

  async function withStore(mode, operation) {
    const db = await openRecoveryDatabase();
    try {
      return await new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction(STORE_NAME, mode); }
        catch (error) { reject(error); return; }
        const store = tx.objectStore(STORE_NAME);
        let result;
        try { result = operation(store); }
        catch (error) { try { tx.abort(); } catch (_) {} reject(error); return; }
        tx.oncomplete = () => resolve(result && result.__request ? result.__request.result : result);
        tx.onerror = () => reject(tx.error || new Error('Transação do banco de recuperação falhou.'));
        tx.onabort = () => reject(tx.error || new Error('Transação do banco de recuperação foi cancelada.'));
      });
    } finally {
      db.close();
    }
  }

  async function sha256(blob) {
    const bytes = await blob.arrayBuffer();
    const digest = await root.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function checkStorageCapacity(requiredBytes) {
    if (!Number.isFinite(requiredBytes) || requiredBytes <= 0) fail('Tamanho inválido para a cópia de recuperação.');
    if (root.navigator && root.navigator.storage && typeof root.navigator.storage.estimate === 'function') {
      let estimate;
      try { estimate = await root.navigator.storage.estimate(); }
      catch (_) { fail('Não foi possível estimar o espaço disponível. Restauração bloqueada preventivamente.'); }
      if (Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage)) {
        const available = estimate.quota - estimate.usage;
        // Reserva adicional de 20% ou 1 MiB para variações do navegador.
        const margin = Math.max(1024 * 1024, Math.ceil(requiredBytes * 0.2));
        if (available < requiredBytes + margin) {
          fail('Espaço local insuficiente para criar uma cópia de recuperação verificada. Libere espaço ou exporte cópias antigas; nenhuma cópia será apagada automaticamente.');
        }
      }
    }
  }

  function makeId() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    const bytes = root.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  async function createVerifiedCopy(encryptedBlob, metadata = {}) {
    if (!(encryptedBlob instanceof Blob) || encryptedBlob.size < 38) {
      fail('Artefato de recuperação inválido ou incompleto.');
    }
    await checkStorageCapacity(encryptedBlob.size);
    const id = makeId();
    const createdAt = new Date().toISOString();
    const hash = await sha256(encryptedBlob);
    const record = {
      id,
      createdAt,
      formatVersion: 'MHBK2',
      size: encryptedBlob.size,
      sha256: hash,
      status: 'pending',
      verifiedAt: null,
      blob: encryptedBlob,
      source: metadata.source === 'JSON' ? 'JSON' : 'MHBK'
    };

    // add() é intencional: nunca substituir uma cópia existente.
    await withStore('readwrite', store => ({ __request: store.add(record) }));

    // O primeiro fechamento/reopen e read-back confirmam persistência real.
    const persisted = await getCopy(id);
    if (!persisted || persisted.status !== 'pending' || persisted.size !== encryptedBlob.size
      || persisted.sha256 !== hash || !(persisted.blob instanceof Blob)) {
      fail('A cópia de recuperação não passou na conferência após a gravação.');
    }
    if (await sha256(persisted.blob) !== hash) {
      fail('O conteúdo da cópia de recuperação divergiu após a gravação.');
    }

    const verifiedAt = new Date().toISOString();
    const verifiedRecord = { ...persisted, status: 'verified', verifiedAt };
    await withStore('readwrite', store => ({ __request: store.put(verifiedRecord) }));

    // Segundo read-back: só retornar sucesso depois de reler o estado verificado.
    const finalRecord = await getCopy(id);
    if (!finalRecord || finalRecord.status !== 'verified' || finalRecord.verifiedAt !== verifiedAt
      || finalRecord.size !== encryptedBlob.size || finalRecord.sha256 !== hash
      || !(finalRecord.blob instanceof Blob) || await sha256(finalRecord.blob) !== hash) {
      fail('A cópia de recuperação não pôde ser confirmada como verificada.');
    }
    return {
      id: finalRecord.id,
      createdAt: finalRecord.createdAt,
      verifiedAt: finalRecord.verifiedAt,
      size: finalRecord.size,
      sha256: finalRecord.sha256,
      status: finalRecord.status
    };
  }

  async function getCopy(id) {
    if (typeof id !== 'string' || !id) fail('Identificador de cópia inválido.');
    const db = await openRecoveryDatabase();
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      return await requestResult(tx.objectStore(STORE_NAME).get(id));
    } finally { db.close(); }
  }

  async function listCopies() {
    const db = await openRecoveryDatabase();
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const records = await requestResult(tx.objectStore(STORE_NAME).getAll());
      return (Array.isArray(records) ? records : []).map(record => ({
        id: record.id,
        createdAt: record.createdAt,
        verifiedAt: record.verifiedAt,
        size: record.size,
        sha256: record.sha256,
        status: record.status,
        source: record.source
      })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    } finally { db.close(); }
  }

  async function exportCopy(id) {
    const record = await getCopy(id);
    if (!record || record.status !== 'verified' || !(record.blob instanceof Blob)) {
      fail('Cópia inexistente ou ainda não verificada; exportação bloqueada.');
    }
    if (await sha256(record.blob) !== record.sha256 || record.blob.size !== record.size) {
      fail('A cópia armazenada está corrompida. Exportação bloqueada.');
    }
    return { blob: record.blob, fileName: 'meu-hub-recuperacao-' + record.createdAt.slice(0, 10) + '.mhbk' };
  }

  async function deleteCopy(id) {
    if (typeof id !== 'string' || !id) fail('Identificador de cópia inválido.');
    await withStore('readwrite', store => ({ __request: store.delete(id) }));
    const remaining = await getCopy(id);
    if (remaining) fail('Não foi possível confirmar a exclusão da cópia selecionada.');
    return true;
  }

  root.MeuHubRecoveryStore = Object.freeze({
    createVerifiedCopy,
    listCopies,
    getCopy,
    exportCopy,
    deleteCopy,
    databaseName: DB_NAME
  });
})(typeof window !== 'undefined' ? window : globalThis);
