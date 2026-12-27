# Async Persistence Migration — Call-Site Audit

Status: analysis only; no application call sites migrated.

## Verified workflow status

The coordinator regression suite and the CodeQL workflow passed on commit `1c9d14f6e5219e868089b84aea1b7b1033e74c3b`. A subsequent test-only cleanup commit was created; its workflows must be checked independently before treating the branch tip as validated.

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

Before selecting a finance pilot, history helpers must become explicit-state functions (for example, accept the target state as an argument) or the handler must construct the complete history entry directly inside the draft. That refactor needs regression coverage for:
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

Refactor and test the finance history helper to accept an explicit target state without changing existing synchronous call sites. Then build focused tests proving draft isolation and history consistency. Only after that should a small investment-creation pilot be considered for async migration.

No encryption activation, data migration, or real user data access is authorized by this preparatory audit.
