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

The current `saveState()` rollback logic is part of the behavior that tests must characterize before refactoring. Restoration is conditional: restore the prior raw value only if the currently observed value is still the exact value written by this attempt. The shared helper now performs a second read immediately before rollback; if it sees a different value or cannot confirm the guard read, it preserves storage and returns a recovery-required conflict.

This additional read narrows the race window but cannot eliminate it: `localStorage` has no compare-and-swap operation, and another context can still write between the final guard read and the rollback write. Do not describe this as an atomic cross-tab lock. The late-write and guard-read-failure cases are covered by fault-injection tests.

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

- `app.js`: reset to an empty database after explicit user confirmation. It now uses `resetStateAfterRecovery()`, which retains the corrupt raw backup and corruption lockout unless the new empty state is successfully written and read back.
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

The encrypted restore path also distinguishes a valid prior state from a previously corrupted one. If a later restore stage fails and no trustworthy prior state exists, it reports the primary-state rollback as incomplete rather than claiming a full rollback. It now retains a detached snapshot of the candidate primary state and compares its exact serialization with the durable storage value. When the attempted primary-state commit is confirmed in storage, memory remains aligned with that durable candidate; when it is not confirmed, the pre-operation in-memory snapshot is retained. The corruption evidence remains active until every restore stage succeeds. This is an explicit partial-recovery outcome, not a successful rollback.

The legacy JSON restore path follows the same memory/durability rule. If `saveState(true)` reports failure after the candidate was written, it retains the candidate in memory only when an exact raw-storage comparison confirms that value. If a later UI/rendering step throws after a successful durable commit, it does not revert only the in-memory state; it reports that persistence succeeded and asks for an application reload to finish UI reconciliation. The JSON path still does not include the document/payslip multi-store transaction, and should not be described as equivalent to the encrypted unified restore.

Until a complete multi-store recovery contract exists, preserve the current recovery/restore callsites and migrate only ordinary writes. This is a compatibility boundary, not permission to broaden force-overwrite behavior.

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

The fault-injection matrix now supports extraction of a shared low-level write primitive. `verified_storage_commit.js` owns the synchronous write, exact read-back, and conditional rollback sequence. The active `saveState()` and the isolated candidate snapshot writer both use this primitive. The application-facing `saveState()` API remains synchronous and retains its boolean return contract. The async coordinator is still not connected to live application state.

The encrypted repository remains a separate future migration target. It requires an authenticated vault session, revision/CAS handling, data migration, recovery, backup/restore, quota handling, and physical-device performance testing. It is not interchangeable with this localStorage adapter.

## Current verification

- `verified_storage_commit.js` is the shared synchronous persistence primitive. It performs the write, exact read-back, and conditional rollback without an asynchronous yield.
- The active `saveState()` delegates its storage commit to this primitive while retaining the existing synchronous boolean API, corruption/conflict checks, baseline updates, and saved-time UI behavior.
- `verified_snapshot_writer.js` now delegates its low-level write/verification/rollback work to the same primitive. It retains candidate cloning, validation, baseline comparison, and structured results.
- The helper is loaded before `storage.js` in `index.html` and included in the Service Worker precache. The cache version is `meu-hub-testes-v56`; `storage.js` and `documentos.js` cache-busting query versions are `v51` and `v50` respectively.
- Dedicated primitive tests cover exact read-back, write failure without mutation, write failure after mutation with confirmed rollback, foreign-value preservation, a late competing value before the rollback guard, guard-read failure, verification-read failure, rollback failure, and deletion of a newly created key during confirmed rollback.
- Existing storage regression tests cover cross-tab conflict detection, a competing write during verification, successful conditional rollback, and unreadable read-back without destructive rollback.
- The app-contract test exercises the candidate writer/coordinator against the real application state validator and storage globals. It also verifies that a failed recovery reset retains the corrupt source and that a successful reset removes it only after verified persistence. The coordinator itself remains isolated from live application state.
- Backup fault-injection tests cover restore failure when the prior primary state was already corrupt. They verify that memory is aligned to the restored primary value only when its exact durable serialization is present, that corruption evidence remains active, and that the operation explicitly reports an incomplete rollback.
- Legacy JSON restore fault-injection tests cover a write that reaches storage but returns an unconfirmed result, plus a UI/rendering failure after a successful durable commit. Both cases verify that memory is not reverted independently of the durable primary value.
- The forced-overwrite/reset/restore callsites remain separate from the ordinary candidate adapter. The app reset has its own verified recovery wrapper; encrypted unified restore and legacy JSON restore retain distinct contracts.
- The prior recovery-alignment change (`892819e072ccb848b30342c21b3b08357be87100`) completed CI, offline browser E2E, and CodeQL successfully in runs `52048191376` and `52048191407`.
- No migration to encrypted IndexedDB has occurred. Physical Android/browser validation, real multi-tab race testing, quota behavior on target devices, and the broader encryption/migration/recovery work remain pending.


## Assinatura digital no backup unificado — alinhamento com migração

- `storage.js` define `meu_hub_testes_sig_v1` como chave de destino e migra de forma não destrutiva o valor legado de `meu_ponto_sig` para essa chave.
- A auditoria encontrou que `documentos.js` continuava lendo e gravando a chave legada, enquanto `backup.js` já lia e gravava a chave de destino. Isso separava a assinatura usada pela interface da assinatura incluída no backup.
- A correção preserva a direção da migração: `documentos.js` agora usa `meu_hub_testes_sig_v1`, igual ao backup e ao destino da migração. A chave legada não é apagada.
- Como a migração geral pode já ter sido marcada antes de uma versão antiga da interface continuar gravando em `meu_ponto_sig`, a assinatura ganhou marcador próprio `meu_hub_testes_signature_storage_migrated_v1`. Isso permite uma única cópia tardia e não destrutiva mesmo em instalações já migradas, sem ressuscitar a assinatura após exclusão posterior.
- Os fixtures de `test_backup_restore_faults.js` e `test_backup_sw_concurrency.js` usam a chave de destino; o teste de falhas verifica explicitamente que `documentos.js` e `backup.js` compartilham essa chave.
- Os testes verificam o alinhamento entre `documentos.js` e `backup.js`, a migração inicial, a migração tardia após a marcação geral e a não ressurreição de assinatura apagada. O teste de segurança também valida a versão do cache e as referências de assets do PWA.
- Validação final após os ajustes: CI completo aprovado (run `52050353734`, incluindo regressões, fault injection, segurança e E2E offline) e CodeQL aprovado (run `52050353658`).


## Falha de transação em substituições multi-registro

- `replaceAllPayslipsTransactional` e `replaceAllDocsTransactional` já marcavam a store como degradada quando a leitura estrita pós-gravação falhava ou o conteúdo persistido divergia, mas uma falha direta na transação `readwrite` (incluindo abort/quota) escapava antes de ativar o sinalizador.
- Ambas as rotinas agora envolvem abertura e transação em tratamento de erro; falhas diretas ativam `idbPayslipsTemporary` ou `idbDocsTemporary` e propagam erro explícito. Uma substituição posterior que conclua e seja verificada limpa o estado degradado.
- `test_storage_history.js` cobre falhas diretas nas duas stores e exige que o estado degradado seja ativado. Os testes existentes continuam cobrindo confirmação estrita, divergência de conteúdo e recuperação após nova gravação válida.

- A cobertura das falhas diretas de transação e da migração tardia de assinatura foi executada com sucesso no CI `52050353734`.
