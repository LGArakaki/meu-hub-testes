(function (root) {
  'use strict';

  const DB_VERSION = 1;
  const STORES = Object.freeze({ meta: 'meta', records: 'records' });

  function validStore(store) {
    return typeof store === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(store) &&
      store !== 'meta' && store !== 'records';
  }

  function hasExactKeys(value, expected) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const actual = Object.keys(value).sort();
    const keys = expected.slice().sort();
    return actual.length === keys.length && actual.every((key, index) => key === keys[index]);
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
    if (!root.MeuHubRevisionIntegrity ||
        typeof root.MeuHubRevisionIntegrity.seal !== 'function' ||
        typeof root.MeuHubRevisionIntegrity.open !== 'function' ||
        typeof root.MeuHubRevisionIntegrity.equal !== 'function') {
      throw new Error('Módulo de integridade autenticada da revisão indisponível.');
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

    async function readRevisionRows() {
      const database = await ensureOpen();
      const tx = database.transaction(STORES.meta, 'readonly');
      const done = transactionDone(tx);
      const store = tx.objectStore(STORES.meta);
      const revisionRequest = store.get('revision');
      const envelopeRequest = store.get('revisionEnvelope');
      const rows = await Promise.all([
        requestResult(revisionRequest),
        requestResult(envelopeRequest)
      ]);
      await done;
      return { revisionRow: rows[0], envelopeRow: rows[1] };
    }

    async function authenticatedRevision(secret) {
      let rows;
      try {
        rows = await readRevisionRows();
      } catch (error) {
        return { ok: false, code: 'STORAGE', error: error.message };
      }
      const row = rows.revisionRow;
      const envelopeRow = rows.envelopeRow;
      if (!hasExactKeys(row, ['key', 'value']) || row.key !== 'revision' ||
          !Number.isSafeInteger(row.value) || row.value < 0 ||
          !hasExactKeys(envelopeRow, ['key', 'envelope']) || envelopeRow.key !== 'revisionEnvelope' ||
          !envelopeRow.envelope) {
        return { ok: false, code: 'CORRUPT' };
      }
      let authenticated;
      try {
        authenticated = await root.MeuHubRevisionIntegrity.open(envelopeRow.envelope, secret);
      } catch (_) {
        return { ok: false, code: 'CORRUPT' };
      }
      if (authenticated !== row.value) return { ok: false, code: 'CORRUPT' };
      return {
        ok: true,
        revision: authenticated,
        revisionRow: { key: 'revision', value: row.value },
        envelope: root.MeuHubRevisionIntegrity.snapshot(envelopeRow.envelope)
      };
    }

    function invalidateSession(secret, generation) {
      if (passphrase === secret && sessionGeneration === generation) {
        passphrase = null;
        sessionGeneration += 1;
      }
    }

    async function initialize(secret) {
      if (typeof secret !== 'string' || secret.length < 12 || secret.length > 1024) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      passphrase = null;
      const attempt = ++sessionGeneration;
      let database;
      let verifier;
      let revisionRows;
      try {
        database = await ensureOpen();
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        verifier = await readMeta('verifier');
        revisionRows = await readRevisionRows();
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      } catch (error) {
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        return { ok: false, code: 'STORAGE', error: error.message };
      }

      if (verifier || revisionRows.revisionRow || revisionRows.envelopeRow) {
        if (!verifier || !revisionRows.revisionRow || !revisionRows.envelopeRow) {
          return { ok: false, code: 'CORRUPT' };
        }
        return unlock(secret);
      }

      let verifierEnvelope;
      let revisionEnvelope;
      try {
        verifierEnvelope = await root.MeuHubVault.sealRecord(
          { purpose: 'MeuHubEncryptedStorageVerifier', version: 1 },
          secret, '1', undefined,
          { store: 'meta', id: 'verifier', revision: 1 }
        );
        revisionEnvelope = await root.MeuHubRevisionIntegrity.seal(0, secret);
      } catch (error) {
        return { ok: false, code: 'ENCODING_OR_CRYPTO', error: error.message };
      }
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };

      const tx = database.transaction(STORES.meta, 'readwrite');
      activeTransactions.add(tx);
      const done = transactionDone(tx);
      try {
        const store = tx.objectStore(STORES.meta);
        store.add({ key: 'verifier', envelope: verifierEnvelope });
        store.add({ key: 'revision', value: 0 });
        store.add({ key: 'revisionEnvelope', envelope: revisionEnvelope });
        await done;
      } catch (error) {
        // A synchronous IndexedDB request error does not guarantee transaction abort.
        // Explicitly abort so a failure on any initialization write cannot persist a
        // partially-created verifier/revision state.
        try { tx.abort(); } catch (_) {}
        try { await done; } catch (_) {}
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        let current;
        try { current = await readMeta('verifier'); } catch (_) {}
        if (!current) return { ok: false, code: 'STORAGE', error: error.message };
      } finally {
        activeTransactions.delete(tx);
      }
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      const result = await unlock(secret);
      return result.ok ? { ok: true, revision: 0, created: true } : result;
    }

    async function unlock(secret) {
      if (typeof secret !== 'string' || secret.length < 12 || secret.length > 1024) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      passphrase = null;
      const attempt = ++sessionGeneration;
      let verifier;
      try {
        verifier = await readMeta('verifier');
      } catch (error) {
        return { ok: false, code: 'STORAGE', error: error.message };
      }
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      if (!verifier) return { ok: false, code: 'NOT_INITIALIZED' };
      if (!hasExactKeys(verifier, ['key', 'envelope']) || verifier.key !== 'verifier' || !verifier.envelope) {
        return { ok: false, code: 'CORRUPT' };
      }

      try {
        const opened = await root.MeuHubVault.openRecord(
          verifier.envelope, secret,
          { store: 'meta', id: 'verifier', revision: 1 }
        );
        if (!opened.value || typeof opened.value !== 'object' || Array.isArray(opened.value) ||
            Object.keys(opened.value).length !== 2 ||
            !Object.prototype.hasOwnProperty.call(opened.value, 'purpose') ||
            !Object.prototype.hasOwnProperty.call(opened.value, 'version') ||
            opened.value.purpose !== 'MeuHubEncryptedStorageVerifier' ||
            opened.value.version !== 1) return { ok: false, code: 'CORRUPT' };
      } catch (_) {
        return { ok: false, code: 'BAD_PASSPHRASE_OR_CORRUPT' };
      }
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };

      const state = await authenticatedRevision(secret);
      if (!state.ok) return state;
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      passphrase = secret;
      return { ok: true, revision: state.revision };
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
      const state = await authenticatedRevision(secret);
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      if (!state.ok) {
        if (state.code === 'CORRUPT') invalidateSession(secret, generation);
        return state;
      }
      return { ok: true, revision: state.revision };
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
        const tx = database.transaction([STORES.meta, STORES.records], 'readonly');
        const done = transactionDone(tx);
        const meta = tx.objectStore(STORES.meta);
        const recordStore = tx.objectStore(STORES.records);
        const revisionRequest = meta.get('revision');
        const envelopeRequest = meta.get('revisionEnvelope');
        const recordRequest = recordStore.get(key);
        const rows = await Promise.all([
          requestResult(revisionRequest),
          requestResult(envelopeRequest),
          requestResult(recordRequest)
        ]);
        await done;
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };

        const revisionRow = rows[0];
        const envelopeRow = rows[1];
        const row = rows[2];
        if (!hasExactKeys(revisionRow, ['key', 'value']) || revisionRow.key !== 'revision' ||
            !Number.isSafeInteger(revisionRow.value) || revisionRow.value < 0 ||
            !hasExactKeys(envelopeRow, ['key', 'envelope']) || envelopeRow.key !== 'revisionEnvelope' ||
            !envelopeRow.envelope) {
          invalidateSession(secret, generation);
          return { ok: false, code: 'CORRUPT' };
        }

        stage = 'revision-authentication';
        let authenticatedRevision;
        try {
          authenticatedRevision = await root.MeuHubRevisionIntegrity.open(envelopeRow.envelope, secret);
        } catch (_) {
          invalidateSession(secret, generation);
          return { ok: false, code: 'CORRUPT' };
        }
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        if (authenticatedRevision !== revisionRow.value) {
          invalidateSession(secret, generation);
          return { ok: false, code: 'CORRUPT' };
        }

        if (!row) return { ok: true, found: false, value: null, revision: authenticatedRevision };
        if (!hasExactKeys(row, ['key', 'store', 'id', 'revision', 'envelope']) ||
            row.key !== key || row.store !== storeName || row.id !== id ||
            !Number.isSafeInteger(row.revision) || row.revision < 1 ||
            row.revision > authenticatedRevision) {
          invalidateSession(secret, generation);
          return { ok: false, code: 'CORRUPT' };
        }

        stage = 'record-authentication';
        const opened = await root.MeuHubVault.openStructuredRecord(
          row.envelope, secret,
          { store: storeName, id, revision: row.revision }
        );
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return {
          ok: true,
          found: true,
          value: opened.value,
          revision: row.revision,
          globalRevision: authenticatedRevision
        };
      } catch (error) {
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        if (stage === 'revision-authentication' || stage === 'record-authentication') {
          invalidateSession(secret, generation);
          return { ok: false, code: 'CORRUPT' };
        }
        return { ok: false, code: 'STORAGE', error: error.message };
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

      const snapshot = await authenticatedRevision(secret);
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      if (!snapshot.ok) {
        if (snapshot.code === 'CORRUPT') invalidateSession(secret, generation);
        return snapshot;
      }
      if (snapshot.revision !== expectedRevision) {
        return { ok: false, code: 'CONFLICT', revision: snapshot.revision };
      }

      let recordEnvelope;
      let nextRevisionEnvelope;
      try {
        recordEnvelope = await root.MeuHubVault.sealStructuredRecord(
          value, secret, '1',
          { store: storeName, id, revision: nextRevision }
        );
        nextRevisionEnvelope = await root.MeuHubRevisionIntegrity.seal(nextRevision, secret);
      } catch (error) {
        return { ok: false, code: 'ENCODING_OR_CRYPTO', error: error.message };
      }
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };

      let tx = null;
      let conflict = false;
      let writeError = null;
      try {
        const database = await ensureOpen();
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        tx = database.transaction([STORES.meta, STORES.records], 'readwrite');
        const done = transactionDone(tx);
        activeTransactions.add(tx);
        const meta = tx.objectStore(STORES.meta);
        const records = tx.objectStore(STORES.records);
        const revisionRequest = meta.get('revision');
        const envelopeRequest = meta.get('revisionEnvelope');
        let revisionReady = false;
        let envelopeReady = false;
        let currentRevision;
        let currentEnvelope;

        const compareAndWrite = () => {
          if (!revisionReady || !envelopeReady) return;
          if (!sessionIsCurrent(secret, generation)) {
            try { tx.abort(); } catch (_) {}
            return;
          }
          if (!currentRevision || currentRevision.value !== snapshot.revision ||
              !currentEnvelope || !currentEnvelope.envelope ||
              !root.MeuHubRevisionIntegrity.equal(currentEnvelope.envelope, snapshot.envelope)) {
            conflict = true;
            try { tx.abort(); } catch (_) {}
            return;
          }
          try {
            records.put({
              key: JSON.stringify([storeName, id]),
              store: storeName,
              id,
              revision: nextRevision,
              envelope: recordEnvelope
            });
            meta.put({ key: 'revision', value: nextRevision });
            meta.put({ key: 'revisionEnvelope', envelope: nextRevisionEnvelope });
          } catch (error) {
            // Synchronous request creation errors inside IDB callbacks do not
            // reliably abort the transaction. Abort explicitly to preserve atomicity.
            writeError = error;
            try { tx.abort(); } catch (_) {}
          }
        };

        revisionRequest.onsuccess = () => {
          currentRevision = revisionRequest.result;
          revisionReady = true;
          compareAndWrite();
        };
        envelopeRequest.onsuccess = () => {
          currentEnvelope = envelopeRequest.result;
          envelopeReady = true;
          compareAndWrite();
        };
        await done;
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        return { ok: true, revision: nextRevision };
      } catch (error) {
        if (tx) {
          // The original transactionDone promise is already being consumed by
          // the awaited operation above; abort any still-active transaction.
          try { tx.abort(); } catch (_) {}
        }
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        if (conflict) return { ok: false, code: 'CONFLICT' };
        const failure = writeError || error;
        return { ok: false, code: 'STORAGE', error: failure.message };
      } finally {
        if (tx) activeTransactions.delete(tx);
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
