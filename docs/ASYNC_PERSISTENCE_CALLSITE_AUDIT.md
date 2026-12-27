# Async Persistence Migration — Call-Site Audit

Status: preparatory helper implemented and validated; no application call sites migrated. The async coordinator and encrypted repository remain isolated modules and are not loaded by the current application.

## Verified workflow status

The CI and CodeQL workflows both passed on commit `81ad2a418ff9444bea0edcb7865e039b07a81c60` (CI run `52036753575`, CodeQL run `52036753515`). The CI includes the explicit finance-history target regression suite.

## Call-site inventory

- `financas.js`: 26 references to `atomicStateUpdate(`, including the wrapper `safeAtomicFinUpdate`.
- `ponto.js`: 4 `atomicStateUpdate(` calls and 18 references to `saveState(` (including rollback/status checks).
- `app.js`: 5 direct `saveState(` references.
- `backup.js`: 4 direct `saveState(` references, including restore and rollback paths.
- `documentos.js`: 1 direct `saveState(` reference.
- `storage.js`: synchronous `loadState`, `saveState`, and `atomicStateUpdate` remain the active persistence contract.

Counts are textual call-site references from the branch snapshot and should be re-run after each migration.

## Critical finding: finance history helper is coupled to global state

The first apparent low-complexity candidate, the investment creation handler in `financas.js`, calls `logFinHistory()` from inside the `atomicStateUpdate` mutator. The implementation in `storage.js` writes to the global `state.finance.finHistory`, not to the mutator's supplied state/draft.

Therefore, directly replacing this handler with the detached-draft async coordinator would split one logical operation across two state objects: the investment would be added to the draft, while its audit/history entry would be written to the currently published global state. This is not safe to migrate as-is.

The preparatory refactor is now implemented in `storage.js`: `appendFinHistoryToState(targetState, ...)` writes only to its explicit target, while `logFinHistory(...)` remains as a compatibility wrapper targeting the legacy global `state`. Existing synchronous consumers therefore keep their current signature. A new isolated regression suite covers target-state isolation, field semantics, snapshot cloning, the 300-entry cap, malformed/missing history normalization, and the legacy wrapper. No finance call site has been migrated yet.

The helper's regression coverage currently verifies:
- the explicit target is mutated without changing global published state;
- the expected history fields, numeric amount conversion and date metadata are preserved;
- `snapshotBefore` is detached from later source-object mutations;
- missing/malformed history arrays are normalized;
- the 300-entry cap is preserved;
- the legacy `logFinHistory()` wrapper continues to append to global state.

The atomic investment-plus-history outcome and persistence-failure behavior are not yet tested at the application-handler level; those tests are mandatory before any handler migration.

## Migration constraints

1. Do not make the async mutator async. All external inputs and derived values must be captured before queuing; the draft mutation itself remains synchronous and deterministic.
2. Do not publish the draft before durable persistence confirms success.
3. Never let a mutator-owned draft reference escape into published state.
4. UI success messages, modal closure and rendering happen only after the transaction resolves with `ok: true`.
5. Any external side effect (IndexedDB, file writes, downloads, browser APIs) must be coordinated explicitly; it cannot be hidden inside a draft mutator.
6. Keep legacy synchronous APIs in place until every consumer and rollback path has been migrated and tested.
7. Backup restore must remain a separate later migration because it coordinates localStorage, two IndexedDB stores, signature storage and multi-component rollback.

## Persistence boundary discovered during pilot assessment

The current `index.html` loads `storage.js` and `financas.js`, but does not load `async_state_coordinator.js` or `encrypted_state_repository.js`. The coordinator therefore is not an application service yet.

The active `saveState()` implementation in `storage.js` is synchronous and contains important safeguards: corruption lockout, cross-tab conflict detection against `lastKnownStorageRaw`, structure validation, write verification, rollback to the previous raw snapshot, and saved-label UI updates. `atomicStateUpdate()` currently mutates global `state`, invokes this synchronous writer, and restores the in-memory snapshot on failure.

The experimental `encrypted_state_repository.js` is not a drop-in replacement for this path: it depends on an encrypted adapter, a loaded authenticated revision, and a successful vault session. The vault is still gated and must not be activated as a side effect of this async-persistence pilot.

Consequently, the investment handler must not be migrated by temporarily swapping the global `state`, by bypassing `saveState()` safeguards, or by persisting to the experimental encrypted database before the approved vault migration. A distinct persistence adapter/bridge is required that can durably persist an isolated candidate snapshot while preserving cross-tab conflict checks, verification, rollback semantics, corruption lockout, and UI save-status behavior. Its failure modes need fault-injection tests.

## Recommended next work

1. Specify and test a candidate-snapshot persistence adapter against the existing `saveState()` guarantees, without changing the active synchronous path.
2. Add integration tests for investment creation: both investment and history appear in one persisted snapshot; persistence failure leaves both the published state and UI success flow unchanged; concurrent writes and cross-tab conflicts are rejected safely.
3. Only then wire the async coordinator behind a narrowly scoped feature gate and migrate the investment-creation handler. Keep the existing synchronous path as fallback until browser-level tests pass.

Implementation commit for the explicit-state helper: `01e1c94ebefd94e10a340804f4cd94bd0fb4f02c`; follow-up documentation commit: `81ad2a418ff9444bea0edcb7865e039b07a81c60`. Both CI and CodeQL passed on the latter commit.

No encryption activation, data migration, or real user data access is authorized by this preparatory audit.
