'use strict';

/**
 * Shared synchronous localStorage write/read-back/conditional-rollback primitive.
 * Does not validate application state or advance the caller's baseline.
 */
(function attachVerifiedStorageCommit(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MeuHubVerifiedStorageCommit = api;
}(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : null), function createApi() {
  function commit(options) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('Commit options are required.');
    }
    const storage = options.storage;
    const key = options.key;
    const serialized = options.serialized;
    const previousRaw = options.previousRaw;

    if (!storage || typeof storage.getItem !== 'function' ||
        typeof storage.setItem !== 'function') {
      throw new TypeError('A readable and writable Storage-compatible adapter is required.');
    }
    if (typeof key !== 'string' || !key || typeof serialized !== 'string') {
      throw new TypeError('A storage key and serialized snapshot are required.');
    }
    if (previousRaw !== null && typeof previousRaw !== 'string') {
      throw new TypeError('previousRaw must be a string or null.');
    }

    let writeError = null;
    try {
      storage.setItem(key, serialized);
    } catch (error) {
      writeError = error;
    }

    let observedRaw;
    try {
      observedRaw = storage.getItem(key);
    } catch (verificationError) {
      return {
        ok: false,
        code: 'VERIFY_READ_FAILED',
        recoveryRequired: true,
        writeError,
        verificationError
      };
    }

    if (!writeError && observedRaw === serialized) {
      return { ok: true, code: 'PERSISTED', serialized, previousRaw };
    }

    if (observedRaw !== serialized) {
      if (observedRaw !== previousRaw) {
        return {
          ok: false,
          code: 'CONFLICT_DURING_ROLLBACK',
          recoveryRequired: true,
          writeError,
          observedRaw
        };
      }
      return {
        ok: false,
        code: 'WRITE_FAILED',
        rollback: 'not_needed',
        writeError,
        observedRaw
      };
    }

    // Re-read immediately before rollback. This narrows (but cannot eliminate)
    // the cross-context race window because localStorage has no compare-and-swap.
    let rollbackGuardRaw;
    try {
      rollbackGuardRaw = storage.getItem(key);
    } catch (rollbackGuardError) {
      return {
        ok: false,
        code: 'ROLLBACK_GUARD_READ_FAILED',
        recoveryRequired: true,
        writeError,
        rollbackGuardError,
        observedRaw
      };
    }
    if (rollbackGuardRaw !== serialized) {
      return {
        ok: false,
        code: 'CONFLICT_DURING_ROLLBACK',
        recoveryRequired: true,
        writeError,
        observedRaw: rollbackGuardRaw
      };
    }

    try {
      if (previousRaw === null) {
        if (typeof storage.removeItem !== 'function') {
          throw new Error('Storage adapter cannot remove a newly created key during rollback.');
        }
        storage.removeItem(key);
      } else storage.setItem(key, previousRaw);
      const restoredRaw = storage.getItem(key);
      if (restoredRaw !== previousRaw) {
        throw new Error('Rollback read-back mismatch.');
      }
      return {
        ok: false,
        code: 'WRITE_FAILED',
        rollback: 'confirmed',
        writeError,
        observedRaw
      };
    } catch (rollbackError) {
      return {
        ok: false,
        code: 'ROLLBACK_FAILED',
        recoveryRequired: true,
        writeError,
        rollbackError,
        observedRaw
      };
    }
  }

  return Object.freeze({ commit });
}));
