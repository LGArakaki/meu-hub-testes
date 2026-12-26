(function (root) {
  'use strict';

  const DB_VERSION = 1;
  const STORES = Object.freeze({ meta: 'meta', records: 'records' });

  function validStore(store) {
    return typeof store === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(store) &&
      store !== 'meta' && store !== 'records';
  }

  function validId(id) {
    return (typeof id === 'string' && id.length > 0 && id.length <= 256) ||
      Number.isSafeInteger(id);
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Falha IndexedDB.'));
    });
  }

  function transactionDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('Transação IndexedDB abortada.'));
    });
  }

  function openDatabase(name) {
    return new Promise((resolve, reject) => {
      const request = root.indexedDB.open(name, DB_VERSION);
      let settled = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.meta)) db.createObjectStore(STORES.meta, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STORES.records)) db.createObjectStore(STORES.records, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const database = request.result;
        // Um pedido bloqueado pode concluir mais tarde. Se a Promise já foi
        // rejeitada, a conexão tardia precisa ser fechada para não vazar handles.
        if (settled) {
          database.close();
          return;
        }
        settled = true;
        resolve(database);
      };
      request.onerror = () => {
        if (settled) return;
        settled = true;
        reject(request.error || new Error('Não foi possível abrir o banco do cofre.'));
      };
      request.onblocked = () => {
        if (settled) return;
        settled = true;
        reject(new Error('A abertura do banco do cofre foi bloqueada.'));
      };
    });
  }

  function create(options) {
    const config = options || {};
    const name = config.dbName;
    if (typeof name !== 'string' || !/^mh_vault_test_[a-z0-9_-]{1,48}$/.test(name)) {
      throw new Error('Nome de banco isolado inválido.');
    }

    let db = null;
    let dbPromise = null;
    let passphrase = null;
    let sessionGeneration = 0;
    const activeTransactions = new Set();
    let closed = false;

    async function ensureOpen() {
      if (closed) throw new Error('Adaptador fechado.');
      if (db) return db;
      if (!dbPromise) {
        dbPromise = openDatabase(name).then(database => {
          if (closed) {
            database.close();
            throw new Error('Adaptador fechado durante a abertura do banco.');
          }
          db = database;
          database.onversionchange = () => {
            database.close();
            if (db === database) db = null;
          };
          return database;
        }).finally(() => { dbPromise = null; });
      }
      return dbPromise;
    }

    async function readMeta(key) {
      const database = await ensureOpen();
      const tx = database.transaction(STORES.meta, 'readonly');
      const done = transactionDone(tx);
      const result = await requestResult(tx.objectStore(STORES.meta).get(key));
      await done;
      return result;
    }

    async function initialize(secret) {
      if (typeof secret !== 'string' || secret.length < 12) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      passphrase = null;
      const attempt = ++sessionGeneration;
      let database;
      let existing;
      try {
        database = await ensureOpen();
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        existing = await readMeta('verifier');
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      } catch (error) {
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: 'STORAGE', error: error.message };
      }
      if (existing) return unlock(secret);

      const envelope = await root.MeuHubVault.sealRecord(
        { purpose: 'MeuHubEncryptedStorageVerifier', version: 1 },
        secret, '1', undefined,
        { store: 'meta', id: 'verifier', revision: 1 }
      );
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      const tx = database.transaction(STORES.meta, 'readwrite');
      activeTransactions.add(tx);
      const done = transactionDone(tx);
      try {
        const store = tx.objectStore(STORES.meta);
        store.add({ key: 'verifier', envelope });
        store.add({ key: 'revision', value: 0 });
        await done;
      } catch (error) {
        if (closed || sessionGeneration !== attempt) {
          try { await done; } catch (_) {}
          return { ok: false, code: 'LOCKED' };
        }
        const current = await readMeta('verifier');
        if (!current) return { ok: false, code: 'STORAGE', error: error.message };
      } finally {
        activeTransactions.delete(tx);
      }
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      const result = await unlock(secret);
      return result.ok ? { ok: true, revision: 0, created: !existing } : result;
    }

    async function unlock(secret) {
      if (typeof secret !== 'string' || secret.length < 12) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      passphrase = null;
      const attempt = ++sessionGeneration;
      let stage = 'storage';
      try {
        const verifier = await readMeta('verifier');
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        if (!verifier || !verifier.envelope) return { ok: false, code: 'NOT_INITIALIZED' };
        stage = 'authentication';
        const opened = await root.MeuHubVault.openRecord(
          verifier.envelope, secret,
          { store: 'meta', id: 'verifier', revision: 1 }
        );
        if (!opened.value || opened.value.purpose !== 'MeuHubEncryptedStorageVerifier' ||
            opened.value.version !== 1) return { ok: false, code: 'CORRUPT' };
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        passphrase = secret;
        stage = 'storage';
        const revision = await readMeta('revision');
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        if (!revision || !Number.isSafeInteger(revision.value) || revision.value < 0) {
          passphrase = null;
          return { ok: false, code: 'CORRUPT' };
        }
        return { ok: true, revision: revision.value };
      } catch (error) {
        if (sessionGeneration === attempt) passphrase = null;
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: stage === 'authentication' ? 'BAD_PASSPHRASE_OR_CORRUPT' : 'STORAGE' };
      }
    }

    function lock() {
      sessionGeneration += 1;
      passphrase = null;
      for (const tx of activeTransactions) {
        try { tx.abort(); } catch (_) {}
      }
      return { ok: true };
    }

    function sessionIsCurrent(secret, generation) {
      return !closed && passphrase === secret && sessionGeneration === generation;
    }

    async function getRevision() {
      if (!passphrase) return { ok: false, code: 'LOCKED' };
      const secret = passphrase;
      const generation = sessionGeneration;
      let row;
      try {
        row = await readMeta('revision');
      } catch (error) {
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: 'STORAGE', error: error.message };
      }
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      if (!row || !Number.isSafeInteger(row.value) || row.value < 0) {
        return { ok: false, code: 'CORRUPT' };
      }
      return { ok: true, revision: row.value };
    }

    async function read(storeName, id) {
      if (!passphrase) return { ok: false, code: 'LOCKED' };
      const secret = passphrase;
      const generation = sessionGeneration;
      if (!validStore(storeName) || !validId(id)) return { ok: false, code: 'INVALID_ARGUMENT' };
      let stage = 'storage';
      try {
        const database = await ensureOpen();
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        const key = JSON.stringify([storeName, id]);
        const tx = database.transaction(STORES.records, 'readonly');
        const done = transactionDone(tx);
        const row = await requestResult(tx.objectStore(STORES.records).get(key));
        await done;
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        if (!row) return { ok: true, found: false, value: null };
        if (row.store !== storeName || row.id !== id || !Number.isSafeInteger(row.revision) || row.revision < 1) {
          return { ok: false, code: 'CORRUPT' };
        }
        stage = 'authentication';
        const opened = await root.MeuHubVault.openStructuredRecord(
          row.envelope, secret,
          { store: storeName, id, revision: row.revision }
        );
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: true, found: true, value: opened.value, revision: row.revision };
      } catch (error) {
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: stage === 'authentication' ? 'CORRUPT' : 'STORAGE' };
      }
    }

    async function commit(storeName, id, value, expectedRevision) {
      if (!passphrase) return { ok: false, code: 'LOCKED' };
      const secret = passphrase;
      const generation = sessionGeneration;
      if (!validStore(storeName) || !validId(id) ||
          !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        return { ok: false, code: 'INVALID_ARGUMENT' };
      }

      const nextRevision = expectedRevision + 1;
      if (!Number.isSafeInteger(nextRevision)) return { ok: false, code: 'INVALID_ARGUMENT' };

      // A operação criptográfica ocorre antes da transação IndexedDB.
      let envelope;
      try {
        envelope = await root.MeuHubVault.sealStructuredRecord(
          value, secret, '1',
          { store: storeName, id, revision: nextRevision }
        );
      } catch (error) {
        return { ok: false, code: 'ENCODING_OR_CRYPTO', error: error.message };
      }

      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      let conflict = false;
      let tx = null;
      try {
        const database = await ensureOpen();
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        tx = database.transaction([STORES.meta, STORES.records], 'readwrite');
        const done = transactionDone(tx);
        activeTransactions.add(tx);
        const meta = tx.objectStore(STORES.meta);
        const records = tx.objectStore(STORES.records);
        const revisionRequest = meta.get('revision');
        revisionRequest.onsuccess = () => {
          if (!sessionIsCurrent(secret, generation)) {
            try { tx.abort(); } catch (_) {}
            return;
          }
          const current = revisionRequest.result;
          if (!current || current.value !== expectedRevision) {
            conflict = true;
            try { tx.abort(); } catch (_) {}
            return;
          }
          records.put({
            key: JSON.stringify([storeName, id]),
            store: storeName,
            id,
            revision: nextRevision,
            envelope
          });
          meta.put({ key: 'revision', value: nextRevision });
        };
        try { await done; } finally { activeTransactions.delete(tx); }
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: true, revision: nextRevision };
      } catch (error) {
        if (tx) activeTransactions.delete(tx);
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: conflict ? 'CONFLICT' : 'STORAGE', error: conflict ? undefined : error.message };
      }
    }

    async function close() {
      closed = true;
      lock();
      if (db) db.close();
      db = null;
      return { ok: true };
    }

    return Object.freeze({ initialize, unlock, lock, getRevision, read, commit, close });
  }

  root.MeuHubEncryptedStorage = Object.freeze({ create });
})(typeof window !== 'undefined' ? window : globalThis);
