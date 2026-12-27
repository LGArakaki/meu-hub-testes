# Async Persistence Migration — Call-Site Audit

Status: analysis only; no application call sites migrated.

## Verified workflow status

The CI and CodeQL workflows both passed on commit `aef7ed1218d2c7412b3db296635e0c87784b73d3` (CI run `52035369531`, CodeQL run `52035369470`). The explicit-state helper change below requires fresh workflow validation on its own commit.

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

The refactor's regression coverage includes:
- successful create records both investment and history entry in the same committed snapshot;
- rejected/failed persistence publishes neither;
- history caps and existing field semantics remain unchanged;
- IDs, dates, currency and monetary values are preserved.

## Migration constraints

1. Do not make the async mutator async. All external inputs and derived values must be captured before queuing; the draft mutation itself remains synchronous and deterministic.
2. Do not publish the draft before durable persistence confirms success.
3. Never let a mutator-owned draft reference escape into published state.
4. UI success messages, modal closure and rendering happen only after the transaction resolves with `ok: true`.
5. Any external side effect (IndexedDB, file writes, downloads, browser APIs) must be coordinated explicitly; it cannot be hidden inside a draft mutator.
6. Keep legacy synchronous APIs in place until every consumer and rollback path has been migrated and tested.
7. Backup restore must remain a separate later migration because it coordinates localStorage, two IndexedDB stores, signature storage and multi-component rollback.

## Recommended next work

The next safe step is to inspect every investment-creation call site and its surrounding UI/side effects, then design a narrow async pilot that puts the investment and its history entry into the same detached draft. Do not migrate the handler until persistence-failure behavior and user-interface timing are covered by tests.

Implementation commit: `01e1c94ebefd94e10a340804f4cd94bd0fb4f02c`. CI and CodeQL validation for this commit are pending; do not treat the helper as approved until the new workflow run completes successfully.

No encryption activation, data migration, or real user data access is authorized by this preparatory audit.
