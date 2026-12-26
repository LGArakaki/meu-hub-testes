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
  const CATALOG_KEY = 'catalog';
  const CATALOG_MAX_ENTRIES = 4096;
  const CATALOG_MAX_JSON_LENGTH = 1024 * 1024;
  function catalogRecordKey(store, id) { return JSON.stringify([store, id]); }
  function validCatalogPayload(value, revision) {
    if (!hasExactKeys(value, ['format', 'revision', 'entries']) || value.format !== 1 ||
        value.revision !== revision || !Array.isArray(value.entries) ||
        value.entries.length > CATALOG_MAX_ENTRIES) return false;
    let previous = null;
    for (const entry of value.entries) {
      if (typeof entry !== 'string' || entry.length > 1600 || (previous !== null && entry <= previous)) return false;
      let identity;
      try { identity = JSON.parse(entry); } catch (_) { return false; }
      if (!Array.isArray(identity) || identity.length !== 2 || !validStore(identity[0]) ||
          !validId(identity[1]) || catalogRecordKey(identity[0], identity[1]) !== entry) return false;
      previous = entry;
    }
    try { return JSON.stringify(value).length <= CATALOG_MAX_JSON_LENGTH; } catch (_) { return false; }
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

    const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
    const IDLE_WARNING_MS = 30 * 1000;
    const HIDDEN_GRACE_MS = 60 * 1000;
    let idleMonitor = null;

    function clearIdleMonitor() {
      if (!idleMonitor) return;
      const monitor = idleMonitor;
      idleMonitor = null;
      if (monitor.timer !== null) root.clearTimeout(monitor.timer);
      if (root.document && monitor.listeners) {
        for (const [type, listener, options] of monitor.listeners)
          root.document.removeEventListener(type, listener, options);
      }
    }

    function dispatchIdleEvent(type, remainingMs) {
      if (!root.document || typeof root.document.dispatchEvent !== 'function' ||
          typeof root.CustomEvent !== 'function') return;
      try {
        root.document.dispatchEvent(new root.CustomEvent(type, {
          detail: { remainingMs: Math.max(0, remainingMs) }
        }));
      } catch (_) {}
    }

    function idleElapsedMs(monitor, nowWall, nowMono) {
      let elapsed = nowMono - monitor.lastActivityMono;
      if (!Number.isFinite(elapsed) || elapsed < 0) return Infinity;
      let correction = monitor.hiddenCompensation;
      if (monitor.hiddenWall !== null) {
        const hiddenWallElapsed = nowWall - monitor.hiddenWall;
        const hiddenMonoElapsed = nowMono - monitor.hiddenMono;
        if (!Number.isFinite(hiddenWallElapsed) || !Number.isFinite(hiddenMonoElapsed) ||
            hiddenWallElapsed < 0 || hiddenMonoElapsed < 0) return Infinity;
        correction += Math.max(0, hiddenWallElapsed - hiddenMonoElapsed);
      }
      return elapsed + correction;
    }

    function expireIdleSession(monitor) {
      if (!monitor || idleMonitor !== monitor || sessionGeneration !== monitor.generation) return;
      lock();
      dispatchIdleEvent('meuhub:vault-idle-expired', 0);
    }

    function startIdleMonitor(generation) {
      clearIdleMonitor();
      if (!root.document || typeof root.document.addEventListener !== 'function' ||
          !root.performance || typeof root.performance.now !== 'function' ||
          typeof root.Date.now !== 'function') {
        passphrase = null;
        releaseSessionLock(generation);
        return false;
      }
      const wall = root.Date.now();
      const mono = root.performance.now();
      if (!Number.isFinite(wall) || !Number.isFinite(mono)) {
        passphrase = null;
        releaseSessionLock(generation);
        return false;
      }
      const monitor = {
        generation, lastWall: wall, lastMono: mono,
        lastActivityMono: mono, hiddenWall: null, hiddenMono: null,
        hiddenCompensation: 0, warned: false, timer: null, listeners: []
      };
      if (root.document.visibilityState === 'hidden') {
        monitor.hiddenWall = wall;
        monitor.hiddenMono = mono;
      }
      idleMonitor = monitor;

      const check = () => {
        if (monitor.timer !== null) { root.clearTimeout(monitor.timer); monitor.timer = null; }
        if (idleMonitor !== monitor || sessionGeneration !== generation || !passphrase) return;
        const nowWall = root.Date.now();
        const nowMono = root.performance.now();
        if (!Number.isFinite(nowWall) || !Number.isFinite(nowMono) ||
            nowWall < monitor.lastWall || nowMono < monitor.lastMono) {
          expireIdleSession(monitor);
          return;
        }
        monitor.lastWall = nowWall;
        monitor.lastMono = nowMono;
        if (monitor.hiddenWall !== null) {
          const hiddenElapsed = nowWall - monitor.hiddenWall;
          if (!Number.isFinite(hiddenElapsed) || hiddenElapsed < 0 || hiddenElapsed >= HIDDEN_GRACE_MS) {
            expireIdleSession(monitor);
            return;
          }
        }
        const elapsed = idleElapsedMs(monitor, nowWall, nowMono);
        if (!Number.isFinite(elapsed) || elapsed >= IDLE_TIMEOUT_MS) {
          expireIdleSession(monitor);
          return;
        }
        const remaining = IDLE_TIMEOUT_MS - elapsed;
        if (remaining <= IDLE_WARNING_MS && !monitor.warned) {
          monitor.warned = true;
          dispatchIdleEvent('meuhub:vault-idle-warning', remaining);
        } else if (remaining > IDLE_WARNING_MS) {
          monitor.warned = false;
        }
        monitor.timer = root.setTimeout(check, Math.min(1000, Math.max(50, remaining)));
      };

      const activity = event => {
        if (idleMonitor !== monitor || sessionGeneration !== generation ||
            !event || event.isTrusted !== true || root.document.visibilityState === 'hidden') return;
        const nowWall = root.Date.now();
        const nowMono = root.performance.now();
        if (!Number.isFinite(nowWall) || !Number.isFinite(nowMono) ||
            nowWall < monitor.lastWall || nowMono < monitor.lastMono ||
            idleElapsedMs(monitor, nowWall, nowMono) >= IDLE_TIMEOUT_MS ||
            (monitor.hiddenWall !== null &&
             (nowWall - monitor.hiddenWall < 0 || nowWall - monitor.hiddenWall >= HIDDEN_GRACE_MS))) {
          expireIdleSession(monitor);
          return;
        }
        monitor.lastWall = nowWall;
        monitor.lastMono = nowMono;
        monitor.lastActivityMono = nowMono;
        monitor.hiddenCompensation = 0;
        monitor.warned = false;
      };
      const visibility = () => {
        if (idleMonitor !== monitor || sessionGeneration !== generation) return;
        const nowWall = root.Date.now();
        const nowMono = root.performance.now();
        if (!Number.isFinite(nowWall) || !Number.isFinite(nowMono) ||
            nowWall < monitor.lastWall || nowMono < monitor.lastMono) {
          expireIdleSession(monitor);
          return;
        }
        monitor.lastWall = nowWall;
        monitor.lastMono = nowMono;
        if (root.document.visibilityState === 'hidden') {
          if (monitor.hiddenWall === null) {
            monitor.hiddenWall = nowWall;
            monitor.hiddenMono = nowMono;
          }
          check();
        } else {
          if (monitor.hiddenWall !== null &&
              (!Number.isFinite(nowWall - monitor.hiddenWall) ||
               nowWall - monitor.hiddenWall < 0 ||
               nowWall - monitor.hiddenWall >= HIDDEN_GRACE_MS)) {
            expireIdleSession(monitor);
            return;
          }
          if (monitor.hiddenWall !== null) {
            const hiddenWallElapsed = nowWall - monitor.hiddenWall;
            const hiddenMonoElapsed = nowMono - monitor.hiddenMono;
            if (!Number.isFinite(hiddenWallElapsed) || !Number.isFinite(hiddenMonoElapsed) ||
                hiddenWallElapsed < 0 || hiddenMonoElapsed < 0) {
              expireIdleSession(monitor);
              return;
            }
            monitor.hiddenCompensation += Math.max(0, hiddenWallElapsed - hiddenMonoElapsed);
            monitor.hiddenWall = null;
            monitor.hiddenMono = null;
          }
          check();
        }
      };
      const focus = () => {
        if (root.document.visibilityState !== 'hidden') check();
      };
      monitor.listeners = [
        ['pointerdown', activity, true], ['keydown', activity, true],
        ['touchstart', activity, true], ['wheel', activity, true],
        ['visibilitychange', visibility, true], ['pageshow', focus, true],
        ['focus', focus, true]
      ];
      for (const [type, listener, options] of monitor.listeners)
        root.document.addEventListener(type, listener, options);
      check();
      return idleMonitor === monitor;
    }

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

    async function readAuthenticatedStateRows() {
      const database = await ensureOpen();
      const tx = database.transaction(STORES.meta, 'readonly');
      const done = transactionDone(tx);
      const store = tx.objectStore(STORES.meta);
      const rows = await Promise.all([
        requestResult(store.get('revision')),
        requestResult(store.get('revisionEnvelope')),
        requestResult(store.get(CATALOG_KEY))
      ]);
      await done;
      return { revisionRow: rows[0], envelopeRow: rows[1], catalogRow: rows[2] };
    }

    async function openCatalogRow(row, revision, secret) {
      if (!hasExactKeys(row, ['key', 'envelope']) || row.key !== CATALOG_KEY || !row.envelope)
        throw new Error('Manifesto autenticado ausente ou malformado.');
      const opened = await root.MeuHubVault.openRecord(row.envelope, secret,
        { store: 'meta', id: CATALOG_KEY, revision: revision + 1 });
      if (!validCatalogPayload(opened.value, revision)) throw new Error('Payload do manifesto inválido.');
      return opened.value;
    }

    async function authenticatedState(secret) {
      let rows;
      try { rows = await readAuthenticatedStateRows(); }
      catch (error) { return { ok: false, code: 'STORAGE', error: error.message }; }
      const rr = rows.revisionRow, er = rows.envelopeRow;
      if (!hasExactKeys(rr, ['key', 'value']) || rr.key !== 'revision' ||
          !Number.isSafeInteger(rr.value) || rr.value < 0 ||
          !hasExactKeys(er, ['key', 'envelope']) || er.key !== 'revisionEnvelope' || !er.envelope)
        return { ok: false, code: 'CORRUPT' };
      let revision, catalog;
      try {
        revision = await root.MeuHubRevisionIntegrity.open(er.envelope, secret);
        if (revision !== rr.value) return { ok: false, code: 'CORRUPT' };
        catalog = await openCatalogRow(rows.catalogRow, revision, secret);
      } catch (_) { return { ok: false, code: 'CORRUPT' }; }
      return { ok: true, revision, envelope: root.MeuHubRevisionIntegrity.snapshot(er.envelope),
        catalogRow: { key: CATALOG_KEY, envelope: rows.catalogRow.envelope }, catalog };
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
        clearIdleMonitor();
        passphrase = null;
        sessionGeneration += 1;
        releaseSessionLock(generation);
      }
    }

    const sessionLockName = 'meuhub:vault-session:' + name;
    let heldSessionRelease = null;
    let heldSessionDone = null;
    let heldSessionAttempt = 0;
    let releasingSessionLock = Promise.resolve();
    let pendingSessionLock = null;

    function releaseSessionLock(attempt) {
      if (pendingSessionLock && (attempt === undefined || pendingSessionLock.attempt === attempt)) {
        pendingSessionLock.cancelled = true;
        if (pendingSessionLock.release) pendingSessionLock.release();
        if (pendingSessionLock.requestPromise) {
          releasingSessionLock = Promise.resolve(pendingSessionLock.requestPromise).catch(() => {});
        }
      }
      if (heldSessionRelease && (attempt === undefined || heldSessionAttempt === attempt)) {
        const release = heldSessionRelease;
        const done = heldSessionDone;
        heldSessionRelease = null;
        heldSessionDone = null;
        heldSessionAttempt = 0;
        try { release(); } catch (_) {}
        if (done) releasingSessionLock = Promise.resolve(done).catch(() => {});
      }
    }

    async function acquireSessionLock(attempt) {
      await releasingSessionLock;
      releasingSessionLock = Promise.resolve();
      const nav = root.navigator;
      if (root.isSecureContext !== true || !nav || !nav.locks ||
          typeof nav.locks.request !== 'function') {
        return { ok: false, code: 'COORDINATION_UNAVAILABLE' };
      }
      if (pendingSessionLock || heldSessionRelease) {
        return { ok: false, code: 'SESSION_IN_USE' };
      }

      let resolveGrant;
      const grant = new Promise(resolve => { resolveGrant = resolve; });
      const pending = {
        attempt,
        cancelled: false,
        release: null,
        releaseHold: null
      };
      pendingSessionLock = pending;

      let requestPromise;
      try {
        requestPromise = nav.locks.request(sessionLockName,
          { mode: 'exclusive', ifAvailable: true }, async lock => {
            if (!lock) {
              resolveGrant({ acquired: false });
              return;
            }
            if (pending.cancelled || closed || sessionGeneration !== attempt) {
              resolveGrant({ acquired: true, cancelled: true });
              return;
            }
            let released = false;
            const hold = new Promise(resolve => { pending.releaseHold = resolve; });
            pending.release = () => {
              if (released) return;
              released = true;
              pending.releaseHold();
            };
            resolveGrant({ acquired: true, cancelled: false });
            await hold;
          });
        pending.requestPromise = requestPromise;
      requestPromise.catch(error => resolveGrant({ error }));
      } catch (error) {
        resolveGrant({ error });
      }

      const result = await grant;
      if (pendingSessionLock === pending) pendingSessionLock = null;
      if (result.error) return { ok: false, code: 'COORDINATION_UNAVAILABLE', error: result.error.message };
      if (!result.acquired) return { ok: false, code: 'SESSION_IN_USE' };
      if (result.cancelled || pending.cancelled || closed || sessionGeneration !== attempt) {
        if (pending.release) pending.release();
        // Do not report cancellation until the Web Locks callback has returned and
        // the browser has actually released the lock. A different adapter instance
        // may retry immediately after this promise settles.
        await requestPromise.catch(() => {});
        return { ok: false, code: 'LOCKED' };
      }
      heldSessionRelease = pending.release;
      heldSessionDone = requestPromise;
      heldSessionAttempt = attempt;
      return { ok: true };
    }

    async function unlockWithHeldLock(secret, attempt) {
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

      const state = await authenticatedState(secret);
      if (!state.ok) return state;
      if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
      passphrase = secret;
      if (!startIdleMonitor(attempt)) return { ok: false, code: 'COORDINATION_UNAVAILABLE' };
      return { ok: true, revision: state.revision };
    }

    async function initialize(secret) {
      if (typeof secret !== 'string' || secret.length < 12 || secret.length > 1024) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      if (closed) return { ok: false, code: 'LOCKED' };
      lock();
      const attempt = ++sessionGeneration;
      let keepLock = false;
      try {
        const acquired = await acquireSessionLock(attempt);
        if (!acquired.ok) return acquired;
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };

        let database;
        let verifier;
        let revisionRows;
        let catalogRow;
        try {
          database = await ensureOpen();
          if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
          verifier = await readMeta('verifier');
          revisionRows = await readRevisionRows();
          catalogRow = await readMeta(CATALOG_KEY);
          if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        } catch (error) {
          if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
          return { ok: false, code: 'STORAGE', error: error.message };
        }

        if (verifier || revisionRows.revisionRow || revisionRows.envelopeRow || catalogRow) {
          if (!verifier || !revisionRows.revisionRow || !revisionRows.envelopeRow || !catalogRow) {
            return { ok: false, code: 'CORRUPT' };
          }
          const result = await unlockWithHeldLock(secret, attempt);
          if (result.ok) keepLock = true;
          return result;
        }

        let verifierEnvelope;
        let revisionEnvelope;
        let catalogEnvelope;
        try {
          verifierEnvelope = await root.MeuHubVault.sealRecord(
            { purpose: 'MeuHubEncryptedStorageVerifier', version: 1 },
            secret, '1', undefined,
            { store: 'meta', id: 'verifier', revision: 1 }
          );
          revisionEnvelope = await root.MeuHubRevisionIntegrity.seal(0, secret);
          catalogEnvelope = await root.MeuHubVault.sealRecord({ format: 1, revision: 0, entries: [] },
            secret, '1', undefined, { store: 'meta', id: CATALOG_KEY, revision: 1 });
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
          store.add({ key: CATALOG_KEY, envelope: catalogEnvelope });
          await done;
        } catch (error) {
          try { tx.abort(); } catch (_) {}
          try { await done; } catch (_) {}
          if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
          return { ok: false, code: 'STORAGE', error: error.message };
        } finally {
          activeTransactions.delete(tx);
        }
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        const result = await unlockWithHeldLock(secret, attempt);
        if (result.ok) keepLock = true;
        return result.ok ? { ok: true, revision: 0, created: true } : result;
      } finally {
        if (!keepLock) {
          passphrase = null;
          releaseSessionLock(attempt);
          await releasingSessionLock;
        }
      }
    }

    async function unlock(secret) {
      if (typeof secret !== 'string' || secret.length < 12 || secret.length > 1024) {
        return { ok: false, code: 'INVALID_PASSPHRASE' };
      }
      if (closed) return { ok: false, code: 'LOCKED' };
      lock();
      const attempt = ++sessionGeneration;
      let keepLock = false;
      try {
        const acquired = await acquireSessionLock(attempt);
        if (!acquired.ok) return acquired;
        if (closed || sessionGeneration !== attempt) return { ok: false, code: 'LOCKED' };
        const result = await unlockWithHeldLock(secret, attempt);
        if (result.ok) keepLock = true;
        return result;
      } finally {
        if (!keepLock) {
          passphrase = null;
          releaseSessionLock(attempt);
          await releasingSessionLock;
        }
      }
    }

    function lock() {
      clearIdleMonitor();
      sessionGeneration += 1;
      passphrase = null;
      releaseSessionLock();
      for (const tx of activeTransactions) {
        try { tx.abort(); } catch (_) {}
      }
      return { ok: true };
    }

    function sessionIsCurrent(secret, generation) {
      if (closed || passphrase !== secret || sessionGeneration !== generation) return false;
      const monitor = idleMonitor;
      if (!monitor || monitor.generation !== generation) return false;
      const nowWall = root.Date.now();
      const nowMono = root.performance.now();
      if (!Number.isFinite(nowWall) || !Number.isFinite(nowMono) ||
          nowWall < monitor.lastWall || nowMono < monitor.lastMono ||
          idleElapsedMs(monitor, nowWall, nowMono) >= IDLE_TIMEOUT_MS ||
          (monitor.hiddenWall !== null &&
           (nowWall - monitor.hiddenWall < 0 || nowWall - monitor.hiddenWall >= HIDDEN_GRACE_MS))) {
        expireIdleSession(monitor);
        return false;
      }
      monitor.lastWall = nowWall;
      monitor.lastMono = nowMono;
      return true;
    }

    async function getRevision() {
      if (!passphrase) return { ok: false, code: 'LOCKED' };
      const secret = passphrase;
      const generation = sessionGeneration;
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      const state = await authenticatedState(secret);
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
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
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
        const catalogRequest = meta.get(CATALOG_KEY);
        const recordRequest = recordStore.get(key);
        const rows = await Promise.all([requestResult(revisionRequest), requestResult(envelopeRequest),
          requestResult(catalogRequest), requestResult(recordRequest)]);
        await done;
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };

        const revisionRow = rows[0];
        const envelopeRow = rows[1];
        const catalogRow = rows[2];
        const row = rows[3];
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

        stage = 'catalog-authentication';
        let catalog;
        try { catalog = await openCatalogRow(catalogRow, authenticatedRevision, secret); }
        catch (_) { invalidateSession(secret, generation); return { ok: false, code: 'CORRUPT' }; }
        if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
        const listed = catalog.entries.includes(key);
        if ((!row && listed) || (row && !listed)) {
          invalidateSession(secret, generation); return { ok: false, code: 'CORRUPT' };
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
        if (stage === 'revision-authentication' || stage === 'catalog-authentication' || stage === 'record-authentication') {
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
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      if (!validStore(storeName) || !validId(id) ||
          !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        return { ok: false, code: 'INVALID_ARGUMENT' };
      }
      const nextRevision = expectedRevision + 1;
      if (!Number.isSafeInteger(nextRevision)) return { ok: false, code: 'INVALID_ARGUMENT' };

      const priorRecord = await read(storeName, id);
      if (!priorRecord.ok) return priorRecord;
      const snapshot = await authenticatedState(secret);
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };
      if (!snapshot.ok) {
        if (snapshot.code === 'CORRUPT') invalidateSession(secret, generation);
        return snapshot;
      }
      if (snapshot.revision !== expectedRevision) {
        return { ok: false, code: 'CONFLICT', revision: snapshot.revision };
      }

      const recordKey = catalogRecordKey(storeName, id);
      const nextEntries = snapshot.catalog.entries.slice();
      if (!nextEntries.includes(recordKey)) { nextEntries.push(recordKey); nextEntries.sort(); }
      const nextCatalogPayload = { format: 1, revision: nextRevision, entries: nextEntries };
      if (nextEntries.length > CATALOG_MAX_ENTRIES ||
          JSON.stringify(nextCatalogPayload).length > CATALOG_MAX_JSON_LENGTH)
        return { ok: false, code: 'CATALOG_LIMIT' };
      let recordEnvelope, nextRevisionEnvelope, nextCatalogEnvelope;
      try {
        recordEnvelope = await root.MeuHubVault.sealStructuredRecord(
          value, secret, '1',
          { store: storeName, id, revision: nextRevision }
        );
        nextRevisionEnvelope = await root.MeuHubRevisionIntegrity.seal(nextRevision, secret);
        nextCatalogEnvelope = await root.MeuHubVault.sealRecord(nextCatalogPayload, secret, '1', undefined,
          { store: 'meta', id: CATALOG_KEY, revision: nextRevision + 1 });
      } catch (error) {
        return { ok: false, code: 'ENCODING_OR_CRYPTO', error: error.message };
      }
      if (!sessionIsCurrent(secret, generation)) return { ok: false, code: 'LOCKED' };

      let tx = null;
      let conflict = false;
      let corrupt = false;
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
        const catalogRequest = meta.get(CATALOG_KEY);
        const existingRecordRequest = records.get(recordKey);
        let revisionReady = false, envelopeReady = false, catalogReady = false, existingRecordReady = false;
        let currentRevision, currentEnvelope, currentCatalog, existingRecord;

        const compareAndWrite = () => {
          if (!revisionReady || !envelopeReady || !catalogReady || !existingRecordReady) return;
          if (!sessionIsCurrent(secret, generation)) {
            try { tx.abort(); } catch (_) {}
            return;
          }
          if (!currentRevision || currentRevision.value !== snapshot.revision ||
              !currentEnvelope || !currentEnvelope.envelope ||
              !root.MeuHubRevisionIntegrity.equal(currentEnvelope.envelope, snapshot.envelope) ||
              !currentCatalog || !currentCatalog.envelope ||
              JSON.stringify(currentCatalog.envelope) !== JSON.stringify(snapshot.catalogRow.envelope)) {
            conflict = true;
            try { tx.abort(); } catch (_) {}
            return;
          }
          if (snapshot.catalog.entries.includes(recordKey) !== !!existingRecord) {
            corrupt = true;
            try { tx.abort(); } catch (_) {}
            return;
          }
          try {
            records.put({
              key: recordKey,
              store: storeName,
              id,
              revision: nextRevision,
              envelope: recordEnvelope
            });
            meta.put({ key: 'revision', value: nextRevision });
            meta.put({ key: 'revisionEnvelope', envelope: nextRevisionEnvelope });
            meta.put({ key: CATALOG_KEY, envelope: nextCatalogEnvelope });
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
        catalogRequest.onsuccess = () => { currentCatalog = catalogRequest.result; catalogReady = true; compareAndWrite(); };
        existingRecordRequest.onsuccess = () => { existingRecord = existingRecordRequest.result; existingRecordReady = true; compareAndWrite(); };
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
        if (corrupt) { invalidateSession(secret, generation); return { ok: false, code: 'CORRUPT' }; }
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
