'use strict';

/**
 * Isolated, synchronous verified writer for detached state snapshots.
 * Not wired into the application. Intended to be shared with saveState only
 * after the full fault-injection matrix passes.
 */
(function attachVerifiedSnapshotWriter(root, factory) {
  const commitApi = typeof module !== 'undefined' && module.exports
    ? require('./verified_storage_commit.js')
    : (root && root.MeuHubVerifiedStorageCommit);
  const api = factory(commitApi);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MeuHubVerifiedSnapshotWriter = api;
}(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : null), function createApi(commitApi) {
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

      let commitResult;
      try {
        if (!commitApi || typeof commitApi.commit !== 'function') {
          return result(false, 'COMMIT_PRIMITIVE_UNAVAILABLE', { recoveryRequired: true });
        }
        commitResult = commitApi.commit({
          storage,
          key,
          serialized,
          previousRaw
        });
      } catch (error) {
        return result(false, 'COMMIT_FAILED', { recoveryRequired: true, error });
      }

      if (commitResult.ok) {
        try {
          setBaseline({ known: true, raw: serialized });
        } catch (error) {
          try { setConflict({ detected: true, reason: 'baseline_update_failed' }); } catch (ignored) {}
          return result(false, 'BASELINE_UPDATE_FAILED', { durable: true, recoveryRequired: true, error });
        }
        return result(true, 'PERSISTED', { serialized, previousRaw });
      }

      if (commitResult.code === 'VERIFY_READ_FAILED') {
        try { setConflict({ detected: true, reason: 'verification_read_failed' }); } catch (ignored) {}
        return result(false, 'ROLLBACK_UNVERIFIABLE', {
          recoveryRequired: true,
          writeError: commitResult.writeError,
          verificationError: commitResult.verificationError
        });
      }
      if (commitResult.code === 'CONFLICT_DURING_ROLLBACK') {
        try { setConflict({ detected: true, reason: 'rollback_skipped_foreign_value' }); } catch (ignored) {}
        return result(false, 'CONFLICT_DURING_ROLLBACK', {
          recoveryRequired: true,
          writeError: commitResult.writeError,
          observedRaw: commitResult.observedRaw
        });
      }
      if (commitResult.code === 'ROLLBACK_FAILED') {
        try { setConflict({ detected: true, reason: 'rollback_failed' }); } catch (ignored) {}
        return result(false, 'ROLLBACK_FAILED', {
          recoveryRequired: true,
          writeError: commitResult.writeError,
          rollbackError: commitResult.rollbackError
        });
      }
      return result(false, 'WRITE_FAILED', {
        rollback: commitResult.rollback,
        writeError: commitResult.writeError
      });
    }
    return Object.freeze({ persist });
  }

  return Object.freeze({ create });
}));
