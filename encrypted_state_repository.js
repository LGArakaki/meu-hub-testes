'use strict';

(function attachEncryptedStateRepository(root) {
  function cloneJson(value) {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== 'string') throw new TypeError('Estado não serializável.');
    return JSON.parse(serialized);
  }

  function create(adapter, options = {}) {
    if (!adapter || typeof adapter.read !== 'function' || typeof adapter.commit !== 'function') {
      throw new TypeError('Adaptador criptografado inválido.');
    }
    const clone = typeof options.cloneState === 'function' ? options.cloneState : cloneJson;
    const validate = typeof options.validateState === 'function'
      ? options.validateState
      : value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
    const storeName = 'app_state';
    const recordId = 'root';
    let revision = null;
    let loaded = false;
    let closed = false;
    let closing = false;
    let locking = false;
    let queue = Promise.resolve();

    function enqueue(operation) {
      const task = queue.then(operation, operation);
      queue = task.then(() => undefined, () => undefined);
      return task;
    }

    function stateStatus() {
      return loaded && !closed && !closing && !locking && Number.isSafeInteger(revision)
        ? { ok: true, revision }
        : { ok: false, code: (closed || closing || locking) ? 'LOCKED' : 'NOT_LOADED' };
    }

    function load() {
      if (closed || closing || locking) return Promise.resolve({ ok: false, code: 'LOCKED' });
      return enqueue(async () => {
        if (closed || closing || locking) return { ok: false, code: 'LOCKED' };
        let result;
        try {
          result = await adapter.read(storeName, recordId);
        } catch (error) {
          loaded = false;
          revision = null;
          return { ok: false, code: 'STORAGE', error: error && error.message ? error.message : String(error) };
        }
        if (closed || closing || locking) return { ok: false, code: 'LOCKED' };
        if (!result || !result.ok) {
          loaded = false;
          revision = null;
          return result || { ok: false, code: 'STORAGE' };
        }
        if (typeof result.found !== 'boolean') {
          loaded = false;
          revision = null;
          return { ok: false, code: 'CORRUPT' };
        }
        const currentRevision = Number.isSafeInteger(result.globalRevision)
          ? result.globalRevision
          : result.revision;
        if (!Number.isSafeInteger(currentRevision) || currentRevision < 0) {
          loaded = false;
          revision = null;
          return { ok: false, code: 'CORRUPT' };
        }
        let state = null;
        if (result.found) {
          try {
            state = clone(result.value);
            if (validate && !validate(state)) {
              loaded = false;
              revision = null;
              return { ok: false, code: 'INVALID_STATE' };
            }
          } catch (error) {
            loaded = false;
            revision = null;
            return { ok: false, code: 'INVALID_STATE', error: error && error.message ? error.message : String(error) };
          }
        }
        revision = currentRevision;
        loaded = true;
        return { ok: true, found: Boolean(result.found), state, revision };
      });
    }

    function save(state) {
      if (closed || closing || locking) return Promise.resolve({ ok: false, code: 'LOCKED' });
      if (!loaded || !Number.isSafeInteger(revision)) return Promise.resolve({ ok: false, code: 'NOT_LOADED' });
      let snapshot;
      try {
        snapshot = clone(state);
        if (validate && !validate(snapshot)) return Promise.resolve({ ok: false, code: 'INVALID_STATE' });
      } catch (error) {
        return Promise.resolve({ ok: false, code: 'INVALID_STATE', error: error && error.message ? error.message : String(error) });
      }
      return enqueue(async () => {
        if (closed) return { ok: false, code: 'LOCKED' };
        if (!loaded || !Number.isSafeInteger(revision)) return { ok: false, code: 'NOT_LOADED' };
        const expectedRevision = revision;
        let result;
        try {
          result = await adapter.commit(storeName, recordId, snapshot, expectedRevision);
        } catch (error) {
          return { ok: false, code: 'STORAGE', error: error && error.message ? error.message : String(error) };
        }
        if (closed || !loaded) return { ok: false, code: 'LOCKED' };
        if (result && result.ok) {
          if (!Number.isSafeInteger(result.revision) || result.revision !== expectedRevision + 1) {
            loaded = false;
            revision = null;
            return { ok: false, code: 'CORRUPT' };
          }
          revision = result.revision;
        } else if (result && ['CONFLICT', 'CORRUPT', 'LOCKED'].includes(result.code)) {
          loaded = false;
          revision = null;
        }
        return result || { ok: false, code: 'STORAGE' };
      });
    }

    function flush() {
      return queue.then(() => stateStatus());
    }

    function lock() {
      if (closed || closing) return Promise.resolve({ ok: false, code: 'LOCKED' });
      if (locking) return queue.then(() => ({ ok: true }));
      locking = true;
      return enqueue(async () => {
        loaded = false;
        revision = null;
        locking = false;
        return { ok: true };
      });
    }

    function close() {
      if (closed || closing) return Promise.resolve({ ok: true });
      closing = true;
      return enqueue(async () => {
        closed = true;
        closing = false;
        locking = false;
        loaded = false;
        revision = null;
        return { ok: true };
      });
    }

    return Object.freeze({ load, save, flush, getRevision: stateStatus, lock, close });
  }

  root.MeuHubEncryptedStateRepository = Object.freeze({ create });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.MeuHubEncryptedStateRepository;
  }
})(typeof window !== 'undefined' ? window : globalThis);
