const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const pwaDir = __dirname;
const calcCode = fs.readFileSync(path.join(pwaDir, 'calculations.js'), 'utf8');
const commitCode = fs.readFileSync(path.join(pwaDir, 'verified_storage_commit.js'), 'utf8');
const storageCode = fs.readFileSync(path.join(pwaDir, 'storage.js'), 'utf8');

function createStorageSandbox(customLocalStorage, hasIndexedDB = false) {
  const toasts = [];
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Set,
    Map,
    Promise,
    Blob,
    ArrayBuffer,
    Uint8Array,
    localStorage: customLocalStorage,
    document: { getElementById: () => null },
    showToast: (msg, type) => toasts.push({ msg, type }),
    window: {},
    module: { exports: {} }
  };
  if (hasIndexedDB) {
    sandbox.indexedDB = { open: () => ({}) };
  }
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(calcCode, sandbox);
  vm.runInContext(commitCode, sandbox);
  vm.runInContext(storageCode, sandbox);
  return {
    sandbox,
    toasts,
    evalIn: (expr) => vm.runInContext(expr, sandbox)
  };
}

async function run() {
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });

  test('S0. Migração de assinatura copia chave legada para a chave namespaced sem apagar a origem', () => {
    const rawStore = { meu_ponto_sig: 'encrypted-signature-fixture' };
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => { rawStore[key] = String(value); },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox } = createStorageSandbox(mockLs);
    sandbox.migrateLegacyLocalStorageKeys();
    assert.strictEqual(rawStore.meu_hub_testes_sig_v1, 'encrypted-signature-fixture',
      'assinatura legada deve ser copiada para a chave namespaced usada pelo backup');
    assert.strictEqual(rawStore.meu_ponto_sig, 'encrypted-signature-fixture',
      'migração deve preservar a chave de origem sem exclusão');
  });

  test('S0B. Migração de assinatura alcança instalações já marcadas e não ressuscita assinatura apagada', () => {
    const rawStore = {
      meu_hub_testes_legacy_storage_migrated_v1: '1',
      meu_ponto_sig: 'late-legacy-signature'
    };
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => { rawStore[key] = String(value); },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox } = createStorageSandbox(mockLs);
    assert.strictEqual(rawStore.meu_hub_testes_sig_v1, 'late-legacy-signature',
      'assinatura legada criada após migração geral deve ser copiada na migração específica');
    delete rawStore.meu_hub_testes_sig_v1;
    sandbox.migrateLegacyLocalStorageKeys();
    assert.strictEqual(rawStore.meu_hub_testes_sig_v1, undefined,
      'marcador específico impede ressuscitar assinatura que o usuário apagou depois da migração');
  });

  test('S1. localStorage indisponível na leitura e gravação informa falha sem quebrar', () => {
    const brokenStorage = {
      getItem() { throw new Error('SecurityError: storage disabled'); },
      setItem() { throw new Error('SecurityError: storage disabled'); }
    };
    const { sandbox, toasts, evalIn } = createStorageSandbox(brokenStorage);
    const loaded = sandbox.loadState();
    assert.strictEqual(evalIn('storageRecoveryState.corrupted'), true);
    assert.ok(Array.isArray(loaded.companies));
    evalIn('state = getDefaultState();');
    const saved = sandbox.saveState();
    assert.strictEqual(saved, false);
    assert.ok(toasts.some(t => t.type === 'error' && t.msg.includes('Gravação bloqueada')));
  });

  test('S2. Conteúdo corrompido preserva backup bruto e bloqueia sobrescrita', () => {
    const rawStore = { meu_hub_testes_state_v1: '{corrupted_json:::' };
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox, toasts, evalIn } = createStorageSandbox(mockLs);
    sandbox.loadState();
    assert.strictEqual(evalIn('storageRecoveryState.corrupted'), true);
    assert.strictEqual(rawStore.meu_hub_testes_state_corrupted_backup_v1, '{corrupted_json:::');
    evalIn('state = getDefaultState();');
    const ok = sandbox.saveState();
    assert.strictEqual(ok, false);
    assert.strictEqual(rawStore.meu_hub_testes_state_v1, '{corrupted_json:::');
    assert.ok(toasts.some(t => t.type === 'error'));
  });

  test('S3. QuotaExceededError no setItem reverte atomicStateUpdate e informa erro', () => {
    const rawStore = {};
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => {
        if (k === 'meu_hub_testes_state_v1' && rawStore[k]) {
          const err = new Error('Quota exceeded');
          err.name = 'QuotaExceededError';
          throw err;
        }
        rawStore[k] = String(v);
      }
    };
    const { sandbox, toasts, evalIn } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true);

    const ok = sandbox.atomicStateUpdate((st) => {
      st.finance.accounts.push({ id: 'a_fail', name: 'Conta Falha', currency: 'JPY', balance: 1000 });
      sandbox.logFinHistory('create_account', 'Conta Falha', null, { entityId: 'a_fail' });
    });
    assert.strictEqual(ok, false);
    assert.strictEqual(evalIn('state.finance.accounts.length'), 0);
    assert.strictEqual(evalIn('state.finance.finHistory.length'), 0);
    assert.ok(toasts.some(t => t.type === 'error' && t.msg.includes('QuotaExceeded')));
  });

  test('S4. Falha na verificação integral (getItem divergente) reverte gravação', () => {
    let stateWriteAttempted = false;
    const mockStore = {};
    const mockLs = {
      getItem: (key) => {
        if (key === 'meu_hub_testes_state_v1' && stateWriteAttempted) return '{"stale":true}';
        return key in mockStore ? mockStore[key] : null;
      },
      setItem: (key, value) => {
        if (key === 'meu_hub_testes_state_v1') stateWriteAttempted = true;
        mockStore[key] = String(value);
      }
    };
    const { sandbox, toasts, evalIn } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    const ok = sandbox.atomicStateUpdate((st) => {
      st.finance.investments.push({ id: 'inv_1', name: 'Inv', currency: 'JPY', currentValue: 5000 });
    });
    assert.strictEqual(ok, false);
    assert.strictEqual(evalIn('state.finance.investments.length'), 0);
    assert.ok(toasts.some(t => t.type === 'error'));
  });

  test('S5. IndexedDB indisponível sinaliza erro de abertura sem apagar estado', async () => {
    const rawStore = {};
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox } = createStorageSandbox(mockLs, false);
    let rejected = false;
    try {
      await sandbox.openDocsDB();
    } catch (e) {
      rejected = e.message.includes('No IDB');
    }
    assert.strictEqual(rejected, true);
  });

  test('S6. Integridade do histórico: gravação conjunta, IDs únicos e sem duplicação em operações repetidas', () => {
    const rawStore = {};
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox, evalIn } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');

    const ok = sandbox.atomicStateUpdate((st) => {
      st.finance.investments.push({ id: 'inv_h1', name: 'CDB', currency: 'JPY', currentValue: 10000, investedCapital: 10000 });
      sandbox.logFinHistory('create_investment', 'Investimento criado: CDB', null, { entityType: 'investment', entityId: 'inv_h1' });
      sandbox.logFinHistory('investment_aporte', 'Aporte: CDB', null, { entityType: 'investment', entityId: 'inv_h1', amount: 5000 });
    });
    assert.strictEqual(ok, true);
    assert.strictEqual(evalIn('state.finance.finHistory.length'), 2);
    const ids = evalIn('state.finance.finHistory.map(h => h.id)');
    assert.strictEqual(new Set(ids).size, 2);
  });


  test('S7. Estrutura completa do estado é exigida antes de persistir', () => {
    const rawStore = {};
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox, evalIn, toasts } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true, 'Estado padrão completo deve ser aceito.');

    evalIn('delete state.finance.cardInvoicePayments;');
    assert.strictEqual(sandbox.saveState(), false, 'Estado sem coleção financeira obrigatória deve ser rejeitado.');
    assert.ok(toasts.some(t => t.type === 'error' && t.msg.includes('estrutura de dados incompleta')));

    evalIn('state = getDefaultState(); state.finance.emergencyReserve.entries = {};');
    assert.strictEqual(sandbox.saveState(), false, 'Entradas da reserva devem permanecer uma lista.');

    evalIn('state = getDefaultState(); state.finance.budgets = [];');
    assert.strictEqual(sandbox.saveState(), false, 'Orçamentos devem ser um objeto de mapa, não uma lista.');
  });

  test('S8. Migração legada normaliza campos ausentes sem perder dados financeiros existentes', () => {
    const legacyState = {
      schemaVersion: '3.7',
      companies: [{ id: 'legacy_company', name: 'Empresa legada' }],
      records: [],
      history: [],
      finance: {
        baseCurrency: 'JPY',
        accounts: [{ id: 'legacy_account', name: 'Conta antiga', currency: 'JPY', balance: 12345 }],
        investments: [{ id: 'legacy_investment', name: 'Investimento antigo', currency: 'BRL', amount: 100, currentValue: 100 }],
        investmentEvents: [
          { id: 'legacy_ev_aporte', investmentId: 'legacy_investment', kind: 'aporte', amount: 100, currency: 'BRL', sourceCurrency: 'JPY', accountId: 'legacy_account' },
          { id: 'legacy_ev_yield', investmentId: 'legacy_investment', kind: 'rendimento_recebido', amount: 50, currency: 'BRL', sourceCurrency: 'JPY', accountId: 'legacy_account' }
        ],
        transactions: [
          { id: 'legacy_tx_aporte', type: 'expense', date: '2026-12-01', amount: 100.005, currency: 'BRL', accountId: 'legacy_account', invEventId: 'legacy_ev_aporte' },
          { id: 'legacy_tx_yield', type: 'income', date: '2026-12-02', amount: 50.5, currency: 'JPY', accountId: 'legacy_account', invEventId: 'legacy_ev_yield' },
          { id: 'legacy_tx_fee', type: 'expense', date: '2026-12-03', amount: 2.005, currency: 'JPY', accountId: 'legacy_account', desc: 'Tarifa antiga', invEventId: 'missing_event' },
          { id: 'legacy_tx_no_currency', type: 'income', date: '2026-12-04', amount: 30, accountId: 'legacy_account' }
        ],
        budgets: { alimentacao: 25000 },
        emergencyReserve: {
          monthlyEssential: 12000,
          targetMonths: 3,
          monthlyContribution: 1000
        }
      }
    };
    const rawStore = { meu_hub_testes_state_v1: JSON.stringify(legacyState) };
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox, evalIn } = createStorageSandbox(mockLs);

    evalIn('state = loadState();');
    assert.strictEqual(evalIn('state.schemaVersion'), '3.8');
    assert.strictEqual(evalIn('state.finance.accounts[0].balance'), 12345);
    assert.strictEqual(evalIn('state.finance.budgets.alimentacao'), 25000);
    assert.deepStrictEqual(Array.from(evalIn('state.finance.emergencyReserve.entries')), []);
    assert.ok(evalIn('Array.isArray(state.finance.fxRates)'));
    assert.ok(evalIn('Array.isArray(state.payslipStatements)'));
    const migratedTransactions = JSON.parse(evalIn('JSON.stringify(state.finance.transactions)'));
    assert.deepStrictEqual(
      migratedTransactions.map(t => ({ id: t.id, date: t.date, amount: t.amount })),
      legacyState.finance.transactions.map(t => ({ id: t.id, date: t.date, amount: t.amount })),
      'Migração não pode arredondar valores, reescrever datas ou trocar IDs de transações legadas.'
    );
    assert.strictEqual(migratedTransactions[0].type, 'investment_contribution');
    assert.strictEqual(migratedTransactions[1].type, 'investment_yield');
    assert.strictEqual(migratedTransactions[2].type, 'financial_fee');
    assert.strictEqual(migratedTransactions[3].type, 'income');
    assert.strictEqual(migratedTransactions[3].currency, 'JPY', 'Moeda ausente deve usar a moeda da conta como fallback.');
    assert.strictEqual(sandbox.saveState(), true, 'Estado legado migrado deve continuar persistível.');

    const persisted = JSON.parse(rawStore.meu_hub_testes_state_v1);
    assert.strictEqual(persisted.finance.accounts[0].balance, 12345);
    assert.strictEqual(persisted.finance.budgets.alimentacao, 25000);
    assert.deepStrictEqual(persisted.finance.emergencyReserve.entries, []);
    assert.deepStrictEqual(
      persisted.finance.transactions.map(t => ({ id: t.id, date: t.date, amount: t.amount })),
      legacyState.finance.transactions.map(t => ({ id: t.id, date: t.date, amount: t.amount })),
      'Persistência após migração deve preservar os valores monetários legados sem arredondamento.'
    );
  });

  test('S9. Gravação transacional de holerites não confunde fallback em memória com persistência IndexedDB', async () => {
    const rawStore = {};
    const mockLs = {
      getItem: (k) => (k in rawStore ? rawStore[k] : null),
      setItem: (k, v) => { rawStore[k] = String(v); }
    };
    const { sandbox, evalIn } = createStorageSandbox(mockLs);
    let persisted = [];
    let failRead = true;
    sandbox.openPayslipDB = async () => ({
      transaction(_store, mode) {
        const tx = {};
        const store = {
          clear() { persisted = []; },
          put(item) { persisted.push(item); },
          getAll() {
            const req = {};
            queueMicrotask(() => {
              if (failRead) {
                req.error = new Error('IndexedDB read failed');
                if (req.onerror) req.onerror();
                tx.error = req.error;
                if (tx.onerror) tx.onerror();
              } else {
                req.result = persisted.slice();
                if (req.onsuccess) req.onsuccess();
                if (tx.oncomplete) tx.oncomplete();
              }
            });
            return req;
          }
        };
        if (mode === 'readwrite') queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
        return { objectStore: () => store, get error() { return tx.error; }, set oncomplete(fn) { tx.oncomplete = fn; }, set onerror(fn) { tx.onerror = fn; }, set onabort(fn) { tx.onabort = fn; } };
      }
    });
    evalIn("memoryPayslipsFallback = [{ id: 'stale-memory-record' }];");
    await assert.rejects(
      () => sandbox.replaceAllPayslipsTransactional([{ id: 'persisted-record' }]),
      /IndexedDB read failed/
    );
    assert.strictEqual(persisted.length, 1, 'a gravação pode ter ocorrido, mas a confirmação estrita falhou');
    assert.strictEqual(evalIn('idbPayslipsTemporary'), true, 'falha de verificação deve sinalizar armazenamento não confirmado');
    failRead = false;
    const count = await sandbox.replaceAllPayslipsTransactional([{ id: 'persisted-record' }]);
    assert.strictEqual(count, 1);
    assert.strictEqual(evalIn('idbPayslipsTemporary'), false);
  });

  test('S10. Verificação integral compara conteúdo, IDs, estruturas e bytes de anexos', async () => {
    const { sandbox } = createStorageSandbox({
      getItem: () => null,
      setItem: () => {}
    });
    const expected = [{ id: 'doc_1', name: 'Documento', pages: [new Blob(['conteudo original'], { type: 'image/jpeg' })] }];
    const same = [{ id: 'doc_1', name: 'Documento', pages: [new Blob(['conteudo original'], { type: 'image/jpeg' })] }];
    const changed = [{ id: 'doc_1', name: 'Documento', pages: [new Blob(['conteudo alterado'], { type: 'image/jpeg' })] }];
    assert.strictEqual(await sandbox.persistedRecordSetsEqual(expected, same), true);
    assert.strictEqual(await sandbox.persistedRecordSetsEqual(expected, changed), false);
    assert.strictEqual(await sandbox.persistedRecordSetsEqual(expected, [{ id: 'other_id', name: 'Documento', pages: expected[0].pages }]), false);
    assert.strictEqual(await sandbox.persistedRecordSetsEqual([{ id: 'dup' }, { id: 'dup' }], [{ id: 'dup' }, { id: 'dup' }]), false);
  });

  test('S11. Restauração de documentos rejeita divergência de conteúdo mesmo com contagem idêntica', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    let stored = [];
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = {};
        const store = {
          clear() { stored = []; },
          put(item) { stored.push(item); }
        };
        queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
        return {
          objectStore: () => store,
          set oncomplete(fn) { tx.oncomplete = fn; },
          set onerror(fn) { tx.onerror = fn; },
          set onabort(fn) { tx.onabort = fn; }
        };
      }
    });
    sandbox.listAllDocRecordsStrict = async () => [{ id: 'doc_1', name: 'conteudo diferente', pages: [] }];
    await assert.rejects(
      () => sandbox.replaceAllDocsTransactional([{ id: 'doc_1', name: 'conteudo esperado', pages: [] }]),
      /conteúdo persistido diverge/
    );
    assert.strictEqual(evalIn('idbDocsTemporary'), true);
  });

  test('S11A. Falha da transação em lote de holerites marca IndexedDB como degradado', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    sandbox.openPayslipDB = async () => ({
      transaction() {
        const tx = { error: new Error('quota exceeded') };
        const store = { clear() {}, put() {} };
        return {
          objectStore: () => store,
          set oncomplete(fn) {},
          set onerror(fn) { queueMicrotask(() => fn()); },
          set onabort(fn) {},
          get error() { return tx.error; }
        };
      }
    });
    await assert.rejects(
      () => sandbox.replaceAllPayslipsTransactional([{ id: 'pay_failed' }]),
      /quota exceeded/
    );
    assert.strictEqual(evalIn('idbPayslipsTemporary'), true,
      'falha da transação de substituição deve bloquear a store como degradada');
  });

  test('S11B. Falha da transação em lote de documentos marca IndexedDB como degradado', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = { error: new Error('quota exceeded') };
        const store = { clear() {}, put() {} };
        return {
          objectStore: () => store,
          set oncomplete(fn) {},
          set onerror(fn) { queueMicrotask(() => fn()); },
          set onabort(fn) {},
          get error() { return tx.error; }
        };
      }
    });
    await assert.rejects(
      () => sandbox.replaceAllDocsTransactional([{ id: 'doc_failed', pages: [] }]),
      /quota exceeded/
    );
    assert.strictEqual(evalIn('idbDocsTemporary'), true,
      'falha da transação de substituição deve bloquear a store como degradada');
  });

  test('S12. docsTx rejeita falha de escrita em vez de sinalizar sucesso silencioso', async () => {
    const { sandbox, toasts, evalIn } = createStorageSandbox({
      getItem: () => null,
      setItem: () => {}
    });
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = {};
        const store = { put: () => {} };
        queueMicrotask(() => { if (tx.onerror) tx.onerror(); });
        return {
          objectStore: () => store,
          set oncomplete(fn) {},
          set onerror(fn) { tx.onerror = fn; },
          set onabort(fn) { tx.onabort = fn; }
        };
      }
    });
    await assert.rejects(
      () => sandbox.docsTx('readwrite', store => store.put({ id: 'doc_fail' })),
      /não foi possível confirmar a gravação permanente/i
    );
    assert.strictEqual(evalIn('idbDocsTemporary'), true);
    assert.ok(toasts.some(t => t.msg.includes('documentos')));
  });

  test('S13. Leitura bem-sucedida não limpa alerta de degradação anterior dos documentos', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = {};
        const request = { result: [{ id: 'doc_persistido' }] };
        const store = { getAll: () => request };
        return {
          objectStore: () => store,
          set oncomplete(fn) { queueMicrotask(fn); },
          set onerror(fn) { tx.onerror = fn; },
          set onabort(fn) { tx.onabort = fn; }
        };
      }
    });
    evalIn('idbDocsTemporary = true');
    const result = await sandbox.docsTx('readonly', store => store.getAll());
    assert.strictEqual(result.length, 1);
    assert.strictEqual(evalIn('idbDocsTemporary'), true);
  });

  test('S14. Nova gravação de holerite não apaga degradação causada por registros anteriores', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    sandbox.openPayslipDB = async () => ({
      transaction() {
        return {
          objectStore: () => ({ put: () => {} }),
          set oncomplete(fn) { queueMicrotask(fn); },
          set onerror(fn) {},
          set onabort(fn) {}
        };
      }
    });
    evalIn("idbPayslipsTemporary = true; memoryPayslipsFallback = [{ id: 'old_unsaved' }]");
    const result = await sandbox.savePayslipRecord({ id: 'new_saved', name: 'Novo' });
    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.temporary, false);
    assert.strictEqual(evalIn('idbPayslipsTemporary'), true);
    assert.strictEqual(evalIn('memoryPayslipsFallback.length'), 1);
    assert.strictEqual(evalIn('memoryPayslipsFallback[0].id'), 'old_unsaved');
  });

  test('S15. Estado degradado de documentos sobrevive à reinicialização do app', () => {
    const rawStore = {};
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => { rawStore[key] = String(value); },
      removeItem: key => { delete rawStore[key]; }
    };
    const first = createStorageSandbox(mockLs);
    first.sandbox.setDocsStorageDegraded(true);
    assert.strictEqual(rawStore.meu_hub_testes_idb_docs_degraded_v1, '1');
    const second = createStorageSandbox(mockLs);
    assert.strictEqual(second.evalIn('idbDocsTemporary'), true);
    second.sandbox.setDocsStorageDegraded(false);
    assert.strictEqual(rawStore.meu_hub_testes_idb_docs_degraded_v1, undefined);
  });

  test('S16. Estado degradado de holerites sobrevive à reinicialização do app', () => {
    const rawStore = {};
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => { rawStore[key] = String(value); },
      removeItem: key => { delete rawStore[key]; }
    };
    const first = createStorageSandbox(mockLs);
    first.sandbox.setPayslipsStorageDegraded(true);
    assert.strictEqual(rawStore.meu_hub_testes_idb_payslips_degraded_v1, '1');
    const second = createStorageSandbox(mockLs);
    assert.strictEqual(second.evalIn('idbPayslipsTemporary'), true);
    second.sandbox.setPayslipsStorageDegraded(false);
    assert.strictEqual(rawStore.meu_hub_testes_idb_payslips_degraded_v1, undefined);
  });

  test('S17. Falha de gravação mantém documento em fallback e leitura combina dados persistidos e temporários', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    let failWrite = true;
    let persisted = [{ id: 'existing', name: 'Persistido' }];
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = {};
        const store = {
          getAll: () => Object.create({ get result() { return persisted.slice(); } }),
          put: record => { if (!failWrite) persisted.push(record); return {}; },
          delete: key => { persisted = persisted.filter(x => x.id !== key); return {}; },
          clear: () => { persisted = []; return {}; }
        };
        return {
          objectStore: () => store,
          set oncomplete(fn) { if (!failWrite) queueMicrotask(fn); },
          set onerror(fn) { if (failWrite) queueMicrotask(() => { tx.error = new Error('quota exceeded'); fn(); }); },
          set onabort(fn) {},
          get error() { return tx.error; }
        };
      }
    });
    await assert.rejects(
      () => sandbox.docsTx('readwrite', store => store.put({ id: 'temporary', name: 'Temporário' })),
      /mantida apenas nesta sessão/
    );
    assert.strictEqual(evalIn('idbDocsTemporary'), true);
    assert.strictEqual(evalIn("memoryDocsFallback.some(x => x.id === 'temporary')"), true);
    failWrite = false;
    const all = await sandbox.docsTx('readonly', store => store.getAll());
    assert.deepStrictEqual(all.map(x => x.id).sort(), ['existing', 'temporary']);
  });

  test('S18. Gravação confirmada remove apenas o fallback do mesmo ID e mantém degradação global', async () => {
    const { sandbox, evalIn } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    let persisted = [];
    sandbox.openDocsDB = async () => ({
      transaction() {
        const tx = {};
        return {
          objectStore: () => ({
            put: record => { persisted = persisted.filter(x => x.id !== record.id).concat(record); return {}; },
            getAll: () => ({ result: persisted.slice() }),
            delete: key => { persisted = persisted.filter(x => x.id !== key); return {}; },
            clear: () => { persisted = []; return {}; }
          }),
          set oncomplete(fn) { queueMicrotask(fn); },
          set onerror(fn) {},
          set onabort(fn) {}
        };
      }
    });
    evalIn("memoryDocsFallback = [{ id: 'recovered', name: 'Recuperado' }, { id: 'still_pending', name: 'Pendente' }]; setDocsStorageDegraded(true)");
    await sandbox.docsTx('readwrite', store => store.put({ id: 'recovered', name: 'Recuperado' }));
    assert.strictEqual(evalIn("memoryDocsFallback.some(x => x.id === 'recovered')"), false);
    assert.strictEqual(evalIn("memoryDocsFallback.some(x => x.id === 'still_pending')"), true);
    assert.strictEqual(evalIn('idbDocsTemporary'), true);
  });

  test('S19. docsTx aborta a transação quando o callback lança erro síncrono', async () => {
    const { sandbox } = createStorageSandbox({ getItem: () => null, setItem: () => {} });
    let abortCount = 0;
    sandbox.openDocsDB = async () => ({
      transaction() {
        return {
          objectStore: () => ({ put: () => ({}) }),
          abort: () => { abortCount++; }
        };
      }
    });
    await assert.rejects(
      () => sandbox.docsTx('readwrite', () => { throw new Error('callback failure'); }),
      /Não foi possível confirmar a gravação permanente dos documentos no IndexedDB/
    );
    assert.strictEqual(abortCount, 1, 'A transação aberta deve ser abortada exatamente uma vez.');
  });

  test('S20. Evento storage externo pausa novas gravações e preserva o valor concorrente', () => {
    const rawStore = {};
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => { rawStore[key] = String(value); },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox, evalIn, toasts } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true);
    const originalRaw = rawStore.meu_hub_testes_state_v1;

    let storageListener = null;
    sandbox.window.addEventListener = (name, callback) => {
      if (name === 'storage') storageListener = callback;
    };
    sandbox.initMultiTabStorageListener();
    assert.strictEqual(typeof storageListener, 'function');

    const externalRaw = '{"companies":[],"externalRevision":"other-tab"}';
    rawStore.meu_hub_testes_state_v1 = externalRaw;
    storageListener({ key: 'meu_hub_testes_state_v1', oldValue: originalRaw, newValue: externalRaw });

    assert.strictEqual(evalIn('externalStorageConflict.detected'), true);
    assert.strictEqual(sandbox.saveState(), false);
    assert.strictEqual(rawStore.meu_hub_testes_state_v1, externalRaw);
    assert.ok(toasts.some(item => item.type === 'info' && item.msg.includes('outra aba')));
  });

  test('S21. Rollback de saveState preserva valor concorrente surgido durante verificação', () => {
    const rawStore = {};
    let injectForeignWrite = false;
    const foreignRaw = '{"companies":[],"revision":"newer-context"}';
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => {
        rawStore[key] = String(value);
        if (key === 'meu_hub_testes_state_v1' && injectForeignWrite) {
          injectForeignWrite = false;
          rawStore[key] = foreignRaw;
        }
      },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox, evalIn, toasts } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true);
    const previousRaw = rawStore.meu_hub_testes_state_v1;

    injectForeignWrite = true;
    evalIn("state.companies.push({ id: 'candidate', name: 'Candidate' });");
    assert.strictEqual(sandbox.saveState(), false);

    assert.strictEqual(rawStore.meu_hub_testes_state_v1, foreignRaw,
      'Rollback must not overwrite a value that differs from both the previous and attempted snapshots.');
    assert.strictEqual(evalIn('externalStorageConflict.detected'), true);
    assert.ok(toasts.some(item => item.type === 'error' && item.msg.includes('valor concorrente foi preservado')));
    assert.notStrictEqual(rawStore.meu_hub_testes_state_v1, previousRaw);
  });

  test('S22. Rollback confirmado restaura snapshot somente enquanto candidato ainda está armazenado', () => {
    const rawStore = {};
    let armed = false;
    let throwAfterCandidateWrite = false;
    let stateWrites = 0;
    const mockLs = {
      getItem: key => (key in rawStore ? rawStore[key] : null),
      setItem: (key, value) => {
        if (key === 'meu_hub_testes_state_v1') {
          stateWrites++;
          rawStore[key] = String(value);
          if (armed && throwAfterCandidateWrite && stateWrites === 2) {
            throwAfterCandidateWrite = false;
            throw new Error('Injected failure after durable write.');
          }
        } else {
          rawStore[key] = String(value);
        }
      },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox, evalIn } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true);
    const previousRaw = rawStore.meu_hub_testes_state_v1;
    armed = true;
    throwAfterCandidateWrite = true;

    const ok = sandbox.atomicStateUpdate(st => {
      st.companies.push({ id: 'rollback_candidate', name: 'Candidate' });
    });
    assert.strictEqual(ok, false);
    assert.strictEqual(evalIn('state.companies.length'), 0);
    assert.strictEqual(rawStore.meu_hub_testes_state_v1, previousRaw);
    assert.strictEqual(evalIn('externalStorageConflict.detected'), false);
    assert.strictEqual(stateWrites, 3, 'Expected initial save, failed candidate write, and one verified rollback.');
  });

  test('S23. Falha de leitura após gravação não executa rollback destrutivo sem confirmação', () => {
    const rawStore = {};
    let armed = false;
    let stateReads = 0;
    let stateWrites = 0;
    const mockLs = {
      getItem: key => {
        if (key === 'meu_hub_testes_state_v1' && armed) {
          stateReads++;
          if (stateReads >= 2) throw new Error('Injected read-back failure.');
        }
        return key in rawStore ? rawStore[key] : null;
      },
      setItem: (key, value) => {
        if (key === 'meu_hub_testes_state_v1') stateWrites++;
        rawStore[key] = String(value);
      },
      removeItem: key => { delete rawStore[key]; }
    };
    const { sandbox, evalIn, toasts } = createStorageSandbox(mockLs);
    evalIn('state = getDefaultState();');
    assert.strictEqual(sandbox.saveState(), true);
    const previousRaw = rawStore.meu_hub_testes_state_v1;
    armed = true;
    evalIn("state.companies.push({ id: 'uncertain_candidate', name: 'Uncertain' });");

    assert.strictEqual(sandbox.saveState(), false);
    assert.notStrictEqual(rawStore.meu_hub_testes_state_v1, previousRaw,
      'The candidate may be durable; it must not be overwritten when read-back is unavailable.');
    assert.strictEqual(stateWrites, 2, 'No unverified rollback write should be attempted.');
    assert.strictEqual(evalIn('externalStorageConflict.detected'), true);
    assert.ok(toasts.some(item => item.type === 'error' && item.msg.includes('não foi possível confirmar o rollback')));
  });

  for (const t of tests) {
    try {
      await t.fn();
      console.log(`PASS: ${t.name}`);
    } catch (err) {
      console.error(`FAIL: ${t.name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }
}

run();

// S7. Proteção de controllerchange do Service Worker durante operação crítica (app.js)
{
  const listeners = {};
  let reloadCount = 0;
  const toasts = [];
  const win = {
    isCriticalOpRunning: true,
    location: { reload: () => { reloadCount++; } }
  };
  const nav = {
    serviceWorker: {
      controller: {},
      addEventListener: (ev, cb) => { listeners[ev] = cb; },
      register: () => Promise.resolve({ addEventListener: () => {} })
    }
  };
  const appCode = fs.readFileSync(path.join(pwaDir, 'app.js'), 'utf8');
  const start = appCode.indexOf('let pendingSwWorker = null;');
  assert.ok(start > -1, 'Bloco de Service Worker não encontrado em app.js');
  const swSnippet = appCode.slice(start);
  const ctx = vm.createContext({
    window: win,
    navigator: nav,
    document: { getElementById: () => null },
    showToast: (msg) => { toasts.push(msg); },
    console
  });
  vm.runInContext(swSnippet, ctx);
  assert.strictEqual(typeof listeners.controllerchange, 'function', 'Listener controllerchange ausente');
  assert.strictEqual(typeof win.notifyCriticalOpFinished, 'function', 'notifyCriticalOpFinished ausente');
  // Dispara controllerchange durante operação crítica -> não pode recarregar
  listeners.controllerchange();
  assert.strictEqual(reloadCount, 0, 'Recarregou durante operação crítica!');
  assert.ok(toasts.some((t) => t.includes('adiada')), 'Toast de adiamento não exibido');
  // Dispara novamente enquanto ainda crítico -> não duplica
  listeners.controllerchange();
  assert.strictEqual(reloadCount, 0);
  // Encerra operação crítica -> deve recarregar exatamente 1 vez
  win.isCriticalOpRunning = false;
  win.notifyCriticalOpFinished();
  assert.strictEqual(reloadCount, 1, 'Não recarregou após encerrar operação crítica');
  // Chamada repetida não deve recarregar novamente
  win.notifyCriticalOpFinished();
  assert.strictEqual(reloadCount, 1, 'Recarga repetida detectada');
  console.log('PASS: S7. Service Worker controllerchange bloqueado durante operação crítica e liberado com segurança após conclusão');
}
