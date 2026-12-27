# Candidate Snapshot Persistence — Design Gate

**Status:** design only; not loaded by the application and not a replacement for `saveState()`.
**Scope:** `audit/consolidacao-documentacao-2026-12-25` only.
**Purpose:** define the compatibility contract before any asynchronous transaction coordinator is connected to application state.

## Decision

Do not wire `async_state_coordinator.js` or `encrypted_state_repository.js` into `index.html` as part of this step. Do not replace `saveState()`, change the active storage key, or move live application data into IndexedDB.

The current application still uses synchronous `localStorage` persistence. Wrapping that API in a Promise would not make the underlying write asynchronous or more durable. The coordinator is useful only when its persistence adapter has a clear commit contract and the application can publish the candidate state after that commit succeeds.

## Existing contract that must remain true

The active `saveState(forceOverwrite)` path currently provides these behaviors:

1. Reject ordinary writes while `storageRecoveryState.corrupted` is set.
2. When storage has been initialized, compare the current raw value with `lastKnownStorageRaw` and pause on a detected cross-tab conflict.
3. Validate the complete state structure before serialization.
4. Serialize the complete state and write it under `STORAGE_KEY`.
5. Read the value back and require exact equality with the serialized snapshot.
6. Update `lastKnownStorageRaw`, `storageInitialized`, and the saved-time label only after successful verification.
7. On write/verification failure, attempt to restore the previous raw snapshot and report failure. **Audit finding and correction:** the previous rollback could overwrite a value written by another context after the candidate write. The active `saveState()` rollback now restores only when read-back still equals the exact serialized candidate written by that attempt; it preserves a different observed value, marks a cross-tab conflict, and pauses subsequent writes. If read-back itself is unavailable, it skips destructive rollback and marks recovery/conflict rather than guessing.
8. `atomicStateUpdate` restores its in-memory snapshot when the mutator rejects, throws, or `saveState()` fails.

The storage event listener separately detects changes made by another tab and records `externalStorageConflict`. This is a best-effort same-origin guard, not a distributed lock or a true compare-and-swap primitive.

## Required candidate adapter contract

A future adapter may accept a detached candidate snapshot, but it must not mutate the global `state` object. Its result must be structured and explicit:

- `{ ok: true, serialized, previousRaw }` only after durable write and exact read-back verification.
- `{ ok: false, code: 'CORRUPT' }` when recovery lockout is active.
- `{ ok: false, code: 'CONFLICT' }` when the current raw value no longer matches the known baseline or a cross-tab conflict is active.
- `{ ok: false, code: 'INVALID_STATE' }` when structural validation fails.
- `{ ok: false, code: 'SERIALIZE_FAILED' }` when the candidate cannot be serialized.
- `{ ok: false, code: 'WRITE_FAILED' }` when write, read-back, or verification fails.
- `{ ok: false, code: 'ROLLBACK_FAILED', recoveryRequired: true }` when safe restoration cannot be confirmed.

Required ordering:

1. Clone the caller's candidate; never retain a mutator-owned reference.
2. Validate the clone with the same structural validator used by the active writer.
3. Serialize before touching persistent storage.
4. Check corruption and cross-tab conflict state.
5. Re-read the current raw value and compare it to the expected baseline immediately before writing.
6. Perform the write, read-back verification, and any rollback decision without an asynchronous yield between these synchronous `localStorage` operations.
7. Advance the known-raw baseline only after verified success.
8. Publish the candidate into in-memory application state only after the adapter reports success.
9. Update UI success indicators only after both persistence and publication succeed.
10. If persistence reports `recoveryRequired: true` (including a durable write whose baseline could not be advanced), the coordinator must enter a locked state and reject all later transactions until reload/reconciliation.

The adapter must not use `forceOverwrite` as a normal transaction option. Recovery/restore remains a separate, explicit workflow.

## Rollback safety requirement

The current `saveState()` rollback logic is part of the behavior that tests must characterize before refactoring. For a candidate adapter, restoration must be conditional: restore the prior raw value only if the currently observed value is still the exact value written by this attempt. If storage contains a different value, do not overwrite it blindly; preserve it, mark a conflict/recovery-required condition, and stop further writes.

This rule reduces the risk of a failed write attempt overwriting a newer value produced by another context. It must be covered by fault-injection tests before being introduced into the active writer.

## Test matrix required before integration

- Corrupted-storage lockout leaves raw data untouched.
- Missing/unavailable `localStorage` read blocks the transaction.
- Structural invalidity and serialization failure leave both memory and storage unchanged.
- Baseline mismatch blocks before write and preserves the newer raw value.
- Successful write requires exact read-back and advances the baseline once.
- Write exception with unchanged storage leaves prior state intact.
- Verification mismatch attempts a conditional rollback.
- Rollback is skipped when the observed raw value belongs to a different writer.
- Rollback failure sets an explicit recovery-required result and does not publish the candidate.
- A durable-but-unreconciled persistence result locks the coordinator and rejects subsequent transactions.
- A rejected/throwing mutator does not call persistence.
- Persistence failure does not publish the candidate or update the saved label.
- A retained reference to the mutator draft cannot mutate published state.
- Queued transactions remain serialized; close/lock prevents later transactions.
- A storage event received during the workflow is surfaced as a conflict, not silently cleared.

Tests must run against both a deterministic fake storage implementation and the existing storage regression suite. Browser-level same-origin multi-tab behavior remains a separate physical/browser validation item.


## Call-site and forced-overwrite boundary

The call-site audit found that `saveState(true)` is not an ordinary write mode:

- `app.js`: confirmed reset to an empty database after explicit user confirmation.
- `backup.js`: primary-state commit during encrypted backup restore.
- `backup.js`: restoration of the pre-restore primary state during rollback.
- `backup.js`: JSON backup restore after validation and migration.

These flows intentionally bypass the ordinary cross-tab conflict guard today. They must not be silently routed through the candidate writer's ordinary `persist(snapshot)` method. A future refactor must give recovery/restore a separate explicit contract with:
- a pre-operation snapshot and raw baseline captured before the first write;
- an explicit operation reason and caller authorization;
- strict validation and exact read-back verification;
- conditional rollback that never overwrites a value changed by another context after the operation's own write;
- coordinated handling of primary state, documents, payslips, and signature metadata;
- a clear recovery-required result if any component cannot be reconciled.

Until that contract exists, preserve the current recovery/restore callsites and migrate only ordinary writes. This is a compatibility boundary, not permission to broaden force-overwrite behavior.

## Adapter mapping (ordinary writes only)

The application adapter can map existing state without changing public callers:

| Existing storage concern | Candidate writer adapter |
|---|---|
| `STORAGE_KEY` | fixed writer key |
| `storageInitialized` + `lastKnownStorageRaw` | baseline getter/setter |
| `storageRecoveryState.corrupted` | `isCorrupted` |
| `externalStorageConflict.detected` | `hasConflict` |
| `externalStorageConflict` | `setConflict` |
| `validateStateStructure` | shared state validator |
| saved-time label | update only after coordinator publication |

The current UI uses synchronous `saveState()` and `atomicStateUpdate()` at many callsites. They must remain synchronous and retain their boolean return contract during the first extraction. The async coordinator remains an opt-in path for a later migration, not a wrapper around existing synchronous handlers.

## Integration boundary

Only after the matrix passes may a later change extract a shared low-level writer from `saveState()`. That refactor must preserve the synchronous public API and existing callers. The async coordinator can then call the same verified persistence primitive and publish only on success.

The encrypted repository remains a separate future migration target. It requires an authenticated vault session, revision/CAS handling, data migration, recovery, backup/restore, quota handling, and physical-device performance testing. It is not interchangeable with this localStorage adapter.

## Current verification

- The isolated writer clones its input snapshot before validation and serialization.
- The writer fault-injection suite covers corruption lockout, conflict, baseline mismatch, serialization failure, exact read-back, quota failure, conditional rollback, foreign-write preservation, rollback failure, verification-read failure, and baseline-update failure.
- A separate integration test exercises the writer through the async coordinator, including success ordering (baseline update before in-memory publication), persistence failure, external baseline conflict, corruption lockout, serialized queued commits, and durable-but-unpublished recovery lockout.
- The coordinator now treats any adapter result with `recoveryRequired: true` as a terminal lock condition for the current session and rejects transactions already queued behind the failing operation.
- The existing `storage` event listener now has a dedicated regression test proving that an external same-origin change pauses subsequent writes and preserves the competing raw value.
- The active synchronous `saveState()` path now uses conditional rollback. A regression test injects a newer competing value during verification and proves that it is preserved; additional tests cover confirmed rollback and unreadable read-back.
- A new app-contract integration test connects the candidate writer and coordinator to the real `storage.js` state validator and storage globals, exercising successful commit, quota failure without publication, and baseline conflict.
- CI passed for commit `a7fc048141200844be04a3fcb0c40aa8cb9a693f`, including the offline browser E2E suite. CodeQL was still running at the last status check; its result must be verified separately.
- No application callsites were migrated and no async coordinator was connected. The targeted rollback correction is active in the existing synchronous `saveState()` path; other persistence behavior and recovery callsites remain unchanged.
- No application callsites were migrated and no live storage behavior was changed.
