'use strict';

/**
 * Isolated, synchronous verified writer for detached state snapshots.
 * Not wired into the application. Intended to be shared with saveState only
 * after the full fault-injection matrix passes.
 */
(function attachVerifiedSnapshotWriter(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MeuHubVerifiedSnapshotWriter = api;
}(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : null), function createApi() {
  function create(options) {
    if (!options || typeof options !== 'object') throw new TypeError('Writer options are required.');
    const storage = options.storage;
    const key = options.key;
    const getBaseline = options.getBaseline;
    const setBaseline = options.setBaseline;
    const validate = options.validate;
    const clone = typeof options.clone === 'function'
      ? options.clone
      : value => JSON.parse(JSON.stringify(value));
    const isCorrupted = typeof options.isCorrupted === 'function' ? options.isCorrupted : () => false;
    const hasConflict = typeof options.hasConflict === 'function' ? options.hasConflict : () => false;
    const setConflict = typeof options.setConflict === 'function' ? options.setConflict : () => {};

    if (!storage || typeof storage.getItem !== 'function' ||
        typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') {
      throw new TypeError('A complete Storage-compatible adapter is required.');
    }
    if (typeof key !== 'string' || !key || typeof getBaseline !== 'function' ||
        typeof setBaseline !== 'function' || typeof validate !== 'function') {
      throw new TypeError('key, baseline callbacks and validate are required.');
    }

    function result(ok, code, extra = {}) {
      return Object.assign({ ok, code }, extra);
    }

    function persist(snapshot) {
      if (isCorrupted()) return result(false, 'CORRUPT');
      if (hasConflict()) return result(false, 'CONFLICT');

      // Detach, validate and serialize before touching persistent storage.
      let candidate;
      try {
        candidate = clone(snapshot);
      } catch (error) {
        return result(false, 'CLONE_FAILED', { error });
      }

      let valid = false;
      try { valid = validate(candidate) === true; } catch (error) {
        return result(false, 'VALIDATION_FAILED', { error });
      }
      if (!valid) return result(false, 'INVALID_STATE');

      let serialized;
      try {
        serialized = JSON.stringify(candidate);
        if (typeof serialized !== 'string') return result(false, 'SERIALIZE_FAILED');
      } catch (error) {
        return result(false, 'SERIALIZE_FAILED', { error });
      }

      // Recheck guards, then compare the storage value with the known
      // baseline immediately before the synchronous write/read-back sequence.
      if (isCorrupted()) return result(false, 'CORRUPT');
      if (hasConflict()) return result(false, 'CONFLICT');

      let baseline;
      try {
        baseline = getBaseline();
      } catch (error) {
        return result(false, 'BASELINE_UNAVAILABLE', { error });
      }
      if (!baseline || baseline.known !== true) return result(false, 'BASELINE_UNKNOWN');

      let previousRaw;
      try {
        previousRaw = storage.getItem(key);
      } catch (error) {
        return result(false, 'READ_FAILED', { error });
      }
      if (previousRaw !== baseline.raw) {
        try { setConflict({ detected: true, reason: 'baseline_mismatch' }); } catch (error) {}
        return result(false, 'CONFLICT', { observedRaw: previousRaw });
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
      } catch (error) {
        try { setConflict({ detected: true, reason: 'verification_read_failed' }); } catch (ignored) {}
        return result(false, 'ROLLBACK_UNVERIFIABLE', {
          recoveryRequired: true,
          writeError,
          verificationError: error
        });
      }

      if (!writeError && observedRaw === serialized) {
        try {
          setBaseline({ known: true, raw: serialized });
        } catch (error) {
          try { setConflict({ detected: true, reason: 'baseline_update_failed' }); } catch (ignored) {}
          return result(false, 'BASELINE_UPDATE_FAILED', { durable: true, recoveryRequired: true, error });
        }
        return result(true, 'PERSISTED', { serialized, previousRaw });
      }

      // Never roll back over a value that is no longer the value written by
      // this attempt. It may belong to another tab/context.
      if (observedRaw !== serialized) {
        if (observedRaw !== previousRaw) {
          try { setConflict({ detected: true, reason: 'rollback_skipped_foreign_value' }); } catch (error) {}
          return result(false, 'CONFLICT_DURING_ROLLBACK', {
            recoveryRequired: true,
            writeError,
            observedRaw
          });
        }
        return result(false, 'WRITE_FAILED', {
          rollback: 'not_needed',
          writeError
        });
      }

      try {
        if (previousRaw === null) storage.removeItem(key);
        else storage.setItem(key, previousRaw);
        const restoredRaw = storage.getItem(key);
        if (restoredRaw !== previousRaw) throw new Error('Rollback read-back mismatch.');
        return result(false, 'WRITE_FAILED', {
          rollback: 'confirmed',
          writeError
        });
      } catch (rollbackError) {
        try { setConflict({ detected: true, reason: 'rollback_failed' }); } catch (error) {}
        return result(false, 'ROLLBACK_FAILED', {
          recoveryRequired: true,
          writeError,
          rollbackError
        });
      }
    }
    return Object.freeze({ persist });
  }

  return Object.freeze({ create });
}));
