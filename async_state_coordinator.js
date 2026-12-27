'use strict';

/**
 * Application-level async transaction coordinator.
 *
 * This module is intentionally not wired into the UI. It provides a safe
 * transition primitive for replacing synchronous atomicStateUpdate(): a
 * mutation is applied to a detached draft, persisted durably, and only then
 * published as the new in-memory state.
 */
(function attachAsyncStateCoordinator(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MeuHubAsyncStateCoordinator = api;
}(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : null), function createApi() {
  function jsonClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function create(options) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('Coordinator options are required.');
    }
    const getState = options.getState;
    const setState = options.setState;
    const persist = options.persist;
    const validateState = typeof options.validateState === 'function'
      ? options.validateState
      : (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
    const clone = typeof options.clone === 'function' ? options.clone : jsonClone;
    const onLock = typeof options.onLock === 'function' ? options.onLock : null;
    const onClose = typeof options.onClose === 'function' ? options.onClose : null;

    if (typeof getState !== 'function' || typeof setState !== 'function' || typeof persist !== 'function') {
      throw new TypeError('getState, setState and persist must be functions.');
    }

    let phase = 'open';
    let recoveryLocked = false;
    let queue = Promise.resolve();
    let lockPromise = null;
    let closePromise = null;

    function enqueue(operation) {
      const result = queue.then(operation);
      queue = result.then(() => undefined, () => undefined);
      return result;
    }

    function transact(mutator) {
      if (phase !== 'open') return Promise.resolve({ ok: false, code: 'LOCKED' });
      if (typeof mutator !== 'function') {
        return Promise.resolve({ ok: false, code: 'INVALID_MUTATOR' });
      }

      return enqueue(async () => {
        if (recoveryLocked) return { ok: false, code: 'LOCKED' };
        let draft;
        try {
          draft = clone(getState());
        } catch (error) {
          return { ok: false, code: 'CLONE_FAILED', error };
        }

        let mutationResult;
        try {
          mutationResult = mutator(draft);
        } catch (error) {
          return { ok: false, code: 'MUTATOR_FAILED', error };
        }
        if (mutationResult && typeof mutationResult.then === 'function') {
          return { ok: false, code: 'ASYNC_MUTATOR_NOT_SUPPORTED' };
        }
        if (mutationResult === false) return { ok: false, code: 'REJECTED' };

        try {
          if (!validateState(draft)) return { ok: false, code: 'INVALID_STATE' };
        } catch (error) {
          return { ok: false, code: 'VALIDATION_FAILED', error };
        }

        let persisted;
        try {
          persisted = await persist(clone(draft));
        } catch (error) {
          return { ok: false, code: 'PERSIST_FAILED', error };
        }
        if (persisted === false || (persisted && persisted.ok === false)) {
          if (persisted && persisted.recoveryRequired === true) {
            // Persistence may have changed durable storage without allowing
            // the coordinator to advance its baseline or publish memory.
            // Stop accepting transactions until the caller reloads/reconciles.
            recoveryLocked = true;
            phase = 'locked';
            return {
              ok: false,
              code: persisted.code || 'PERSIST_RECOVERY_REQUIRED',
              recoveryRequired: true,
              durable: persisted.durable === true
            };
          }
          return {
            ok: false,
            code: persisted && persisted.code ? persisted.code : 'PERSIST_FAILED'
          };
        }

        let publishedState;
        try {
          // Never publish the mutator-owned draft: a retained reference must
          // not be able to mutate committed in-memory state after this call.
          publishedState = clone(draft);
        } catch (error) {
          recoveryLocked = true;
          phase = 'locked';
          return { ok: false, code: 'PUBLISH_CLONE_FAILED', durable: true, requiresReload: true, error };
        }
        try {
          setState(publishedState);
        } catch (error) {
          // Durable storage may now be ahead of memory. Stop further writes;
          // the caller must reload the persisted state before resuming.
          recoveryLocked = true;
          phase = 'locked';
          return { ok: false, code: 'PUBLISH_FAILED', durable: true, requiresReload: true, error };
        }
        return { ok: true, state: clone(publishedState) };
      });
    }

    function lock() {
      if (lockPromise) return lockPromise;
      if (phase === 'closed') return Promise.resolve({ ok: false, code: 'CLOSED' });
      if (phase === 'closing') return Promise.resolve({ ok: false, code: 'CLOSING' });
      phase = 'locking';
      lockPromise = enqueue(async () => {
        try {
          if (onLock) await onLock();
          phase = 'locked';
          return { ok: true };
        } catch (error) {
          phase = 'locked';
          return { ok: false, code: 'LOCK_FAILED', error };
        }
      });
      return lockPromise;
    }

    function close() {
      if (closePromise) return closePromise;
      if (phase === 'closed') return Promise.resolve({ ok: true });
      phase = 'closing';
      closePromise = enqueue(async () => {
        let failure = null;
        try {
          if (onClose) await onClose();
        } catch (error) {
          failure = error;
        }
        phase = 'closed';
        return failure ? { ok: false, code: 'CLOSE_FAILED', error: failure } : { ok: true };
      });
      return closePromise;
    }

    return Object.freeze({
      transact,
      lock,
      close,
      getStatus: () => ({ phase })
    });
  }

  return Object.freeze({ create });
}));
