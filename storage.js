// Meu Hub - State Persistence, Migrations, Recovery & IndexedDB

const STORAGE_KEY = 'meu_hub_testes_state_v1';
const CORRUPTED_BACKUP_KEY = 'meu_hub_testes_state_corrupted_backup_v1';
const BACKUP_META_KEY = 'meu_hub_testes_backup_meta_v1';
const PIN_STORAGE_KEY = 'meu_hub_testes_pin_v1';
const PIN_ERROR_KEY = 'meu_hub_testes_pin_err_v1';
const PIN_WAIT_KEY = 'meu_hub_testes_pin_wait_v1';
const STORAGE_MIGRATION_KEY = 'meu_hub_testes_legacy_storage_migrated_v1';
const SIGNATURE_STORAGE_MIGRATION_KEY = 'meu_hub_testes_signature_storage_migrated_v1';
const CURRENT_SCHEMA_VERSION = '3.8';
const IDB_NAME = 'meu_hub_testes_files_db_v1';
const IDB_STORE = 'payslips';
const DOCS_DB_NAME = 'meu_hub_testes_docs_db_v1';
const DOCS_STORE = 'docs';
const IDB_META_STORE = '__meta';
const IDB_SCHEMA_VERSION = 2;
const IDB_DOCS_DEGRADED_KEY = 'meu_hub_testes_idb_docs_degraded_v1';
const IDB_PAYSLIPS_DEGRADED_KEY = 'meu_hub_testes_idb_payslips_degraded_v1';

function readIndexedDBDegradedFlag(key) {
  try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
}

function setIndexedDBDegradedFlag(key, value) {
  try {
    if (value) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
    return true;
  } catch (e) {
    console.warn('[Meu Hub] Não foi possível persistir o alerta de armazenamento degradado:', e);
    return false;
  }
}

function migrateLegacyLocalStorageKeys() {
  try {
    if (localStorage.getItem(STORAGE_MIGRATION_KEY) !== '1') {
      const keyPairs = [
        [STORAGE_KEY, 'meu_ponto_empresas_v1'],
        [CORRUPTED_BACKUP_KEY, 'meu_ponto_empresas_v1_corrupted_backup'],
        [BACKUP_META_KEY, 'meu_hub_backup_meta'],
        [PIN_STORAGE_KEY, 'meu_ponto_pin'],
        [PIN_ERROR_KEY, 'meu_ponto_pin_err'],
        [PIN_WAIT_KEY, 'meu_ponto_pin_wait']
      ];
      for (const [targetKey, legacyKey] of keyPairs) {
        if (localStorage.getItem(targetKey) !== null) continue;
        const legacyValue = localStorage.getItem(legacyKey);
        if (legacyValue !== null) localStorage.setItem(targetKey, legacyValue);
      }
      localStorage.setItem(STORAGE_MIGRATION_KEY, '1');
    }

    // The signature UI historically continued writing the legacy key after
    // the general migration had completed. Give this key its own one-time,
    // non-destructive migration marker so that upgrade is safe without
    // repeatedly resurrecting a signature the user later erased.
    if (localStorage.getItem(SIGNATURE_STORAGE_MIGRATION_KEY) !== '1') {
      const targetKey = 'meu_hub_testes_sig_v1';
      const legacyValue = localStorage.getItem('meu_ponto_sig');
      if (localStorage.getItem(targetKey) === null && legacyValue !== null) {
        localStorage.setItem(targetKey, legacyValue);
      }
      localStorage.setItem(SIGNATURE_STORAGE_MIGRATION_KEY, '1');
    }
  } catch (err) {
    console.warn('[Meu Hub] Migração não destrutiva de chaves locais adiada:', err);
  }
}

let memoryPayslipsFallback = [];
let memoryDocsFallback = [];
let idbPayslipsTemporary = readIndexedDBDegradedFlag(IDB_PAYSLIPS_DEGRADED_KEY);
let idbDocsTemporary = readIndexedDBDegradedFlag(IDB_DOCS_DEGRADED_KEY);

function setPayslipsStorageDegraded(value) {
  idbPayslipsTemporary = Boolean(value);
  setIndexedDBDegradedFlag(IDB_PAYSLIPS_DEGRADED_KEY, idbPayslipsTemporary);
}

function setDocsStorageDegraded(value) {
  idbDocsTemporary = Boolean(value);
  setIndexedDBDegradedFlag(IDB_DOCS_DEGRADED_KEY, idbDocsTemporary);
}

let storageRecoveryState = {
  corrupted: false,
  rawBackup: null,
  reason: ''
};
let lastKnownStorageRaw = null;
let storageInitialized = false;
let externalStorageConflict = {
  detected: false,
  detectedAt: null
};

function getDefaultState() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    userName: '',
    theme: 'auto',
    liquidGlass: false,
    accent: 'indigo',
    companies: [],
    records: [],
    history: [],
    dependents: [],
    finance: {
      baseCurrency: 'JPY',
      fxRates: [],
      accounts: [],
      transactions: [],
      investments: [],
      otherAssets: [],
      debts: [],
      goals: [],
      budgets: {},
      netWorthSnapshots: [],
      investmentEvents: [],
      investmentOperations: [],
      investmentQuotes: [],
      investmentCorporateActions: [],
      cards: [],
      cardPurchases: [],
      cardInvoicePayments: [],
      emergencyReserve: { monthlyEssential: 0, targetMonths: 6, monthlyContribution: 0, entries: [] },
      finHistory: [],
      trash: []
    },
    trash: [],
    docAlertDays: 30,
    payments: [],
    paymentConferences: [],
    payslipStatements: [],
    expenses: []
  };
}

function migrateState(parsed) {
  if (!parsed || typeof parsed !== 'object') return getDefaultState();
  if (!Array.isArray(parsed.companies)) parsed.companies = [];
  if (!Array.isArray(parsed.records)) parsed.records = [];
  if (!Array.isArray(parsed.history)) parsed.history = [];
  if (!Array.isArray(parsed.dependents)) parsed.dependents = [];
  if (!Array.isArray(parsed.payments)) parsed.payments = [];
  if (!Array.isArray(parsed.paymentConferences)) parsed.paymentConferences = [];
  if (!Array.isArray(parsed.payslipStatements)) parsed.payslipStatements = [];
  if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
  if (!Array.isArray(parsed.trash)) parsed.trash = [];
  if (!parsed.finance || typeof parsed.finance !== 'object') {
    parsed.finance = getDefaultState().finance;
  }
  const fin = parsed.finance;
  if (!Array.isArray(fin.accounts)) fin.accounts = [];
  if (!Array.isArray(fin.transactions)) fin.transactions = [];
  if (!Array.isArray(fin.investments)) fin.investments = [];
  if (!Array.isArray(fin.otherAssets)) fin.otherAssets = [];
  if (!Array.isArray(fin.debts)) fin.debts = [];
  if (!Array.isArray(fin.goals)) fin.goals = [];
  if (!Array.isArray(fin.fxRates)) fin.fxRates = [];
  if (!Array.isArray(fin.netWorthSnapshots)) fin.netWorthSnapshots = [];
  if (!Array.isArray(fin.investmentEvents)) fin.investmentEvents = [];
  if (!Array.isArray(fin.investmentOperations)) fin.investmentOperations = [];
  if (!Array.isArray(fin.investmentQuotes)) fin.investmentQuotes = [];
  if (!Array.isArray(fin.investmentCorporateActions)) fin.investmentCorporateActions = [];
  if (!Array.isArray(fin.cards)) fin.cards = [];
  if (!Array.isArray(fin.cardPurchases)) fin.cardPurchases = [];
  if (!Array.isArray(fin.cardInvoicePayments)) fin.cardInvoicePayments = [];
  if (!fin.emergencyReserve || typeof fin.emergencyReserve !== 'object') {
    fin.emergencyReserve = { monthlyEssential: 0, targetMonths: 6, monthlyContribution: 0, entries: [] };
  }
  if (!Array.isArray(fin.emergencyReserve.entries)) fin.emergencyReserve.entries = [];
  if (!Array.isArray(fin.finHistory)) fin.finHistory = [];
  if (!Array.isArray(fin.trash)) fin.trash = [];
  parsed.schemaVersion = CURRENT_SCHEMA_VERSION;
  if (!parsed.docAlertDays) parsed.docAlertDays = 30;
  if (!fin.budgets || typeof fin.budgets !== 'object') fin.budgets = {};

  const defaultCurr = typeof normalizeCurrencyCode === 'function'
    ? normalizeCurrencyCode(parsed.companies[0] ? parsed.companies[0].currency : 'JPY')
    : 'JPY';
  if (!fin.baseCurrency) fin.baseCurrency = defaultCurr;

  // Backfill rateSnapshot on legacy Ponto records
  if (typeof buildRateSnapshot === 'function') {
    parsed.records.forEach((r) => {
      if (!r || r.dayType === 'off' || r.dayType === 'absence') return;
      const comp = parsed.companies.find(c => c.id === r.companyId);
      if (!r.rateSnapshot && comp && r.end) {
        r.rateSnapshot = buildRateSnapshot(comp);
      } else if (r.rateSnapshot && comp) {
        if (r.rateSnapshot.currency === undefined) r.rateSnapshot.currency = comp.currency || '¥';
        if (r.rateSnapshot.breakNightInsideMin === undefined) {
          r.rateSnapshot.breakNightInsideMin = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null;
        }
      }
    });
  }

  // Preserve original currency on finance entries
  if (typeof normalizeCurrencyCode === 'function') {
    fin.accounts.forEach((a) => { if (a && !a.currency) a.currency = fin.baseCurrency; });
    fin.transactions.forEach((t) => {
      if (!t) return;
      if (!t.currency) {
        const acc = fin.accounts.find(a => a.id === t.accountId);
        t.currency = acc && acc.currency ? acc.currency : fin.baseCurrency;
      }
    });
    fin.investments.forEach((i) => {
      if (!i) return;
      if (!i.currency) i.currency = fin.baseCurrency;
      const canonicalVal = i.currentValue !== undefined && i.currentValue !== null && i.currentValue !== ''
        ? (Number(i.currentValue) || 0)
        : (Number(i.amount) || 0);
      i.currentValue = canonicalVal;
      i.amount = canonicalVal;
      if (i.investedCapital === undefined) i.investedCapital = canonicalVal;
      if (i.redeemedCapital === undefined) i.redeemedCapital = 0;
      if (i.yieldsReceived === undefined) i.yieldsReceived = 0;
      if (!Array.isArray(i.valuations)) i.valuations = [];
      i.archived = Boolean(i.archived);
    });
    fin.otherAssets.forEach((o) => { if (o && !o.currency) o.currency = fin.baseCurrency; });
    fin.debts.forEach((d) => { if (d && !d.currency) d.currency = fin.baseCurrency; });
    fin.goals.forEach((g) => { if (g && !g.currency) g.currency = fin.baseCurrency; });
    parsed.expenses.forEach((x) => { if (x && !x.currency) x.currency = fin.baseCurrency; });

    const invById = Object.create(null);
    fin.investments.forEach((i) => { if (i && i.id) invById[i.id] = i; });
    const accById = {};
    fin.accounts.forEach((a) => { if (a && a.id) accById[a.id] = a; });
    const evById = Object.create(null);

    fin.investmentEvents.forEach((ev) => {
      if (!ev) return;
      if (ev.id) evById[ev.id] = ev;
      const inv = invById[ev.investmentId];
      const acc = ev.accountId ? accById[ev.accountId] : null;
      const invCurr = normalizeCurrencyCode(ev.currency || ev.targetCurrency || (inv && inv.currency) || fin.baseCurrency);
      const srcCurr = normalizeCurrencyCode(ev.sourceCurrency || (acc && acc.currency) || invCurr);
      const amt = Number(ev.amount) || 0;
      ev.currency = invCurr;
      ev.targetCurrency = invCurr;
      ev.sourceCurrency = srcCurr;
      if (ev.targetAmount === undefined || ev.targetAmount === null) ev.targetAmount = amt;
      if (ev.fxRate === undefined || ev.fxRate === null || !(Number(ev.fxRate) > 0)) ev.fxRate = 1;
      if (ev.feeAmount === undefined || ev.feeAmount === null) ev.feeAmount = 0;
      if (ev.grossAmount === undefined || ev.grossAmount === null) {
        ev.grossAmount = ev.sourceAmount !== undefined && ev.sourceAmount !== null ? Number(ev.sourceAmount) : amt;
      }
      if (ev.netAmount === undefined || ev.netAmount === null) {
        ev.netAmount = ev.sourceAmount !== undefined && ev.sourceAmount !== null ? Number(ev.sourceAmount) : ev.grossAmount;
      }
      if (ev.sourceAmount === undefined || ev.sourceAmount === null) ev.sourceAmount = ev.netAmount;
      if (!ev.destinationType) {
        if (ev.kind === 'rendimento_reinvestido') ev.destinationType = 'reinvested';
        else if (ev.accountId) ev.destinationType = 'account';
        else if (ev.kind === 'resgate') ev.destinationType = 'external';
        else ev.destinationType = 'none';
      }
    });

    fin.transactions.forEach((t) => {
      if (!t) return;
      if (t.invEventId && (t.type === 'expense' || t.type === 'income')) {
        const ev = evById[t.invEventId];
        if (ev) {
          if (ev.kind === 'aporte') t.type = 'investment_contribution';
          else if (ev.kind === 'resgate') t.type = 'investment_redemption';
          else if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') t.type = 'investment_yield';
        } else if (typeof classifyFinancialTransaction === 'function') {
          const role = classifyFinancialTransaction(t, evById);
          if (role !== 'other') t.type = role;
        }
      }
    });
  }

  return parsed;
}

function loadState() {
  storageRecoveryState = { corrupted: false, rawBackup: null, reason: '' };
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    storageRecoveryState = { corrupted: true, rawBackup: null, reason: 'Armazenamento local inacessível.' };
    return getDefaultState();
  }
  if (!raw) {
    lastKnownStorageRaw = null;
    storageInitialized = true;
    externalStorageConflict = { detected: false, detectedAt: null };
    return getDefaultState();
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.companies)) {
      throw new Error('Estrutura de dados inválida');
    }
    lastKnownStorageRaw = raw;
    storageInitialized = true;
    externalStorageConflict = { detected: false, detectedAt: null };
    return migrateState(parsed);
  } catch (e) {
    // Preserve raw corrupted content instead of silently overwriting it
    try { localStorage.setItem(CORRUPTED_BACKUP_KEY, raw); } catch (err) {}
    storageRecoveryState = {
      corrupted: true,
      rawBackup: raw,
      reason: e && e.message ? e.message : 'JSON corrompido'
    };
    return getDefaultState();
  }
}

function clearCorruptionState() {
  storageRecoveryState = { corrupted: false, rawBackup: null, reason: '' };
  try { localStorage.removeItem(CORRUPTED_BACKUP_KEY); } catch (e) {}
}

// Recovery reset is committed before the preserved corrupted source is discarded.
function resetStateAfterRecovery() {
  const previousState = state;
  state = getDefaultState();
  if (!saveState(true)) {
    state = previousState;
    return false;
  }
  clearCorruptionState();
  return true;
}

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validateStateStructure(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rootArrays = [
    'companies', 'records', 'history', 'dependents', 'payments',
    'paymentConferences', 'payslipStatements', 'expenses', 'trash'
  ];
  if (!rootArrays.every(key => Array.isArray(obj[key]))) return false;
  if (!obj.finance || typeof obj.finance !== 'object' || Array.isArray(obj.finance)) return false;
  const financeArrays = [
    'fxRates', 'accounts', 'transactions', 'investments', 'otherAssets',
    'debts', 'goals', 'netWorthSnapshots', 'investmentEvents', 'investmentOperations',
    'investmentQuotes', 'investmentCorporateActions', 'cards',
    'cardPurchases', 'cardInvoicePayments', 'finHistory', 'trash'
  ];
  if (!financeArrays.every(key => Array.isArray(obj.finance[key]))) return false;
  if (!obj.finance.budgets || typeof obj.finance.budgets !== 'object' || Array.isArray(obj.finance.budgets)) return false;
  const reserve = obj.finance.emergencyReserve;
  if (!reserve || typeof reserve !== 'object' || Array.isArray(reserve) || !Array.isArray(reserve.entries)) return false;
  return true;
}

function saveState(forceOverwrite = false) {
  if (storageRecoveryState.corrupted && !forceOverwrite) {
    if (typeof showToast === 'function') {
      showToast('Gravação bloqueada: armazenamento anterior corrompido preservado. Use a recuperação de dados.', 'error');
    }
    return false;
  }
  let previousRaw = null;
  let hasPreviousSnapshot = false;
  if (!forceOverwrite && storageInitialized) {
    let currentRaw = null;
    try {
      currentRaw = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      if (typeof showToast === 'function') {
        showToast('Gravação bloqueada: não foi possível verificar alterações recentes no armazenamento local.', 'error');
      }
      return false;
    }
    if (currentRaw !== lastKnownStorageRaw) {
      externalStorageConflict = { detected: true, detectedAt: new Date().toISOString() };
      const msg = currentRaw === null
        ? 'Conflito entre abas: os dados foram removidos em outra aba. Gravação pausada para evitar sobrescrita acidental.'
        : 'Conflito entre abas: outra aba alterou os dados mais recentemente. Gravação pausada para evitar sobrescrita. Recarregue a aba quando salvar seu rascunho.';
      if (typeof showToast === 'function') {
        showToast(msg, 'error');
      }
      return false;
    }
    previousRaw = currentRaw;
    hasPreviousSnapshot = true;
  }
  if (!validateStateStructure(state)) {
    if (typeof showToast === 'function') {
      showToast('Gravação bloqueada: estrutura de dados incompleta detectada.', 'error');
    }
    return false;
  }
  if (!hasPreviousSnapshot) {
    try {
      previousRaw = localStorage.getItem(STORAGE_KEY);
      hasPreviousSnapshot = true;
    } catch (e) {
      if (typeof showToast === 'function') {
        showToast('Gravação bloqueada: não foi possível ler o estado anterior do armazenamento local.', 'error');
      }
      return false;
    }
  }
  let serialized;
  try {
    serialized = JSON.stringify(state);
  } catch (e) {
    if (typeof showToast === 'function') {
      showToast('Falha ao preparar os dados para gravação. Faça um backup e verifique seus dados.', 'error');
    }
    return false;
  }

  let commitResult;
  try {
    const commitApi = (typeof window !== 'undefined' && window.MeuHubVerifiedStorageCommit)
      ? window.MeuHubVerifiedStorageCommit
      : (typeof MeuHubVerifiedStorageCommit !== 'undefined' ? MeuHubVerifiedStorageCommit : null);
    if (!commitApi || typeof commitApi.commit !== 'function') {
      throw new Error('Mecanismo de gravação verificada indisponível.');
    }
    commitResult = commitApi.commit({
      storage: localStorage,
      key: STORAGE_KEY,
      serialized,
      previousRaw
    });
  } catch (e) {
    externalStorageConflict = { detected: true, detectedAt: new Date().toISOString() };
    if (typeof showToast === 'function') {
      showToast('Falha no mecanismo de gravação segura. Novas gravações foram pausadas; verifique seus dados antes de continuar.', 'error');
    }
    return false;
  }

  if (commitResult.ok) {
    lastKnownStorageRaw = serialized;
    storageInitialized = true;
    if (forceOverwrite) {
      externalStorageConflict = { detected: false, detectedAt: null };
    }
    const lbl = document.getElementById('last-saved-label');
    if (lbl) lbl.textContent = `Salvo em ${new Date().toLocaleTimeString('pt-BR')}`;
    return true;
  }

  const isQuota = commitResult.writeError &&
    (commitResult.writeError.name === 'QuotaExceededError' || commitResult.writeError.code === 22);
  const rollbackSkippedConflict = commitResult.code === 'CONFLICT_DURING_ROLLBACK';
  const rollbackFailed = Boolean(commitResult.recoveryRequired);

  if (rollbackSkippedConflict || rollbackFailed) {
    externalStorageConflict = { detected: true, detectedAt: new Date().toISOString() };
  }

  if (typeof showToast === 'function') {
    if (rollbackSkippedConflict) {
      showToast(
        'Falha ao salvar: o armazenamento mudou durante a verificação. O valor concorrente foi preservado e novas gravações foram pausadas. Recarregue após proteger seu rascunho.',
        'error'
      );
    } else if (rollbackFailed) {
      showToast(
        isQuota
          ? 'Espaço local esgotado (QuotaExceeded) e não foi possível confirmar o rollback! Faça um backup e verifique seus dados.'
          : 'Falha ao salvar e não foi possível confirmar o rollback! Faça um backup e verifique seus dados.',
        'error'
      );
    } else {
      showToast(
        isQuota
          ? 'Espaço local esgotado (QuotaExceeded)! Exporte um backup criptografado e libere espaço.'
          : 'Falha ao salvar permanentemente no navegador! Faça um backup agora.',
        'error'
      );
    }
  }
  return false;
}

function atomicStateUpdate(mutatorFn) {
  const snapshot = JSON.parse(JSON.stringify(state));
  try {
    const result = mutatorFn(state);
    if (result === false) {
      state = snapshot;
      return false;
    }
    if (!saveState()) {
      state = snapshot;
      return false;
    }
    return true;
  } catch (err) {
    state = snapshot;
    throw err;
  }
}

function getBackupMeta() {
  try {
    return JSON.parse(localStorage.getItem(BACKUP_META_KEY)) || {};
  } catch (e) {
    return {};
  }
}

function saveBackupMeta(patch) {
  try {
    const prev = getBackupMeta();
    localStorage.setItem(BACKUP_META_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch (e) {}
}

function logHistory(companyId, action, summary, snapshotBefore = null, recordId = null) {
  if (!Array.isArray(state.history)) state.history = [];
  state.history.unshift({
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    companyId,
    at: new Date().toISOString(),
    action,
    summary,
    recordId,
    snapshotBefore: snapshotBefore ? JSON.parse(JSON.stringify(snapshotBefore)) : null
  });
  if (state.history.length > 100) state.history = state.history.slice(0, 100);
}

function appendFinHistoryToState(targetState, action, summary, snapshotBefore = null, meta = {}) {
  if (!targetState || typeof targetState !== 'object' || Array.isArray(targetState)) {
    throw new TypeError('appendFinHistoryToState exige um estado-alvo válido.');
  }
  if (!targetState.finance || typeof targetState.finance !== 'object' || Array.isArray(targetState.finance)) {
    targetState.finance = getDefaultState().finance;
  }
  if (!Array.isArray(targetState.finance.finHistory)) targetState.finance.finHistory = [];
  const dtStr = meta.date || (typeof toLocalDateStr === 'function' ? toLocalDateStr() : '');
  const entry = {
    id: `fh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: dtStr,
    at: new Date().toISOString(),
    origin: meta.origin || 'Minhas Finanças',
    type: meta.type || action,
    entityType: meta.entityType || null,
    entityId: meta.entityId || meta.refId || null,
    prevValue: meta.prevValue !== undefined ? meta.prevValue : null,
    newValue: meta.newValue !== undefined ? meta.newValue : null,
    amount: meta.amount !== undefined ? Number(meta.amount) : null,
    currency: meta.currency || null,
    refId: meta.refId || null,
    note: meta.note || '',
    action,
    summary,
    snapshotBefore: snapshotBefore ? JSON.parse(JSON.stringify(snapshotBefore)) : null
  };
  targetState.finance.finHistory.unshift(entry);
  if (targetState.finance.finHistory.length > 300) {
    targetState.finance.finHistory = targetState.finance.finHistory.slice(0, 300);
  }
  return entry;
}

// Compatibilidade: os consumidores síncronos existentes continuam gravando no estado global.
function logFinHistory(action, summary, snapshotBefore = null, meta = {}) {
  appendFinHistoryToState(state, action, summary, snapshotBefore, meta);
}

// ==================== INDEXEDDB (PAYSLIPS, FOTOS DIÁRIAS & DOCUMENTOS) ====================
function warnTemporaryStorage(area) {
  if (typeof showToast === 'function') {
    showToast(`Atenção: armazenamento permanente (${area}) indisponível. Dados salvos apenas temporariamente nesta sessão!`, 'error');
  }
}

function openNamedIndexedDB(dbName, storeName) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(dbName, IDB_SCHEMA_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(IDB_META_STORE)) db.createObjectStore(IDB_META_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB'));
    req.onblocked = () => reject(new Error('Abertura do IndexedDB bloqueada por outra aba.'));
  });
}

function readExistingIndexedDBStore(dbName, storeName) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    let databaseDidNotExist = false;
    const req = indexedDB.open(dbName);
    req.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) {
        databaseDidNotExist = true;
        event.target.transaction.abort();
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (databaseDidNotExist || !db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve([]);
        return;
      }
      let tx;
      try {
        tx = db.transaction(storeName, 'readonly');
        const get = tx.objectStore(storeName).getAll();
        get.onsuccess = () => resolve(get.result || []);
        get.onerror = () => reject(get.error || new Error('Falha ao ler banco IndexedDB legado.'));
        tx.oncomplete = () => db.close();
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('Falha na leitura do banco IndexedDB legado.'));
        };
      } catch (err) {
        db.close();
        reject(err);
      }
    };
    req.onerror = () => {
      if (databaseDidNotExist || (req.error && req.error.name === 'AbortError')) {
        resolve([]);
      } else {
        reject(req.error || new Error('Falha ao abrir banco IndexedDB legado.'));
      }
    };
    req.onblocked = () => reject(new Error('Leitura do IndexedDB legado bloqueada por outra aba.'));
  });
}

function getIndexedDBStoreAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error('Falha ao conferir registros IndexedDB.'));
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Falha na conferência IndexedDB.'));
  });
}

async function migrateLegacyIndexedDBStore(legacyDbName, targetDbName, storeName, markerId) {
  const db = await openNamedIndexedDB(targetDbName, storeName);
  try {
    const marker = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_META_STORE, 'readonly');
      const req = tx.objectStore(IDB_META_STORE).get(markerId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('Falha ao consultar marcador de migração IndexedDB.'));
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('Falha ao consultar marcador de migração IndexedDB.'));
    });
    if (marker && marker.done === true) return { copied: 0, alreadyMigrated: true };

    const legacyRecords = await readExistingIndexedDBStore(legacyDbName, storeName);
    for (const record of legacyRecords) {
      if (!record || (typeof record.id !== 'string' && typeof record.id !== 'number')) {
        throw new Error('Registro legado sem identificador válido; migração IndexedDB cancelada sem apagar a origem.');
      }
    }

    let copied = 0;
    await new Promise((resolve, reject) => {
      const tx = db.transaction([storeName, IDB_META_STORE], 'readwrite');
      const targetStore = tx.objectStore(storeName);
      const get = targetStore.getAll();
      get.onsuccess = () => {
        const existingIds = new Set((get.result || []).map(item => item.id));
        for (const record of legacyRecords) {
          if (existingIds.has(record.id)) continue;
          targetStore.put(record);
          existingIds.add(record.id);
          copied++;
        }
        tx.objectStore(IDB_META_STORE).put({
          id: markerId,
          done: true,
          sourceDatabase: legacyDbName,
          copiedCount: copied,
          completedAt: new Date().toISOString()
        });
      };
      get.onerror = () => {
        try { tx.abort(); } catch (e) {}
        reject(get.error || new Error('Falha ao preparar cópia do IndexedDB legado.'));
      };
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Migração IndexedDB não foi concluída.'));
    });

    const migratedRecords = await getIndexedDBStoreAll(db, storeName);
    const migratedIds = new Set(migratedRecords.map(item => item.id));
    if (!legacyRecords.every(record => migratedIds.has(record.id))) {
      throw new Error('Verificação pós-migração IndexedDB falhou; os dados de origem foram preservados.');
    }
    return { copied, alreadyMigrated: false };
  } finally {
    db.close();
  }
}

async function openPayslipDB() {
  if (typeof indexedDB === 'undefined') throw new Error('No IndexedDB');
  await migrateLegacyIndexedDBStore('meu_ponto_files_db', IDB_NAME, IDB_STORE, 'legacy-payslips-v1');
  return openNamedIndexedDB(IDB_NAME, IDB_STORE);
}

async function savePayslipRecord(item) {
  const wasDegraded = idbPayslipsTemporary;
  try {
    const db = await openPayslipDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(item);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('IDB write error'));
    });
    // A gravação atual não comprova que outros registros temporários anteriores foram recuperados.
    memoryPayslipsFallback = memoryPayslipsFallback.filter(x => x.id !== item.id);
    setPayslipsStorageDegraded(wasDegraded);
    return { ok: true, temporary: false };
  } catch (e) {
    setPayslipsStorageDegraded(true);
    memoryPayslipsFallback = [...memoryPayslipsFallback.filter(x => x.id !== item.id), item];
    warnTemporaryStorage('holerites/fotos');
    return { ok: true, temporary: true, error: e && e.message };
  }
}

function mergePayslipRecordsWithFallback(persistedRecords) {
  const merged = new Map();
  for (const item of Array.isArray(persistedRecords) ? persistedRecords : []) {
    if (item && item.id !== undefined && item.id !== null) merged.set(String(item.id), item);
  }
  // Fallbacks representam gravações mais recentes ainda não confirmadas no IndexedDB.
  // Mantê-los visíveis evita que um registro pareça desaparecer se o banco voltar a responder.
  for (const item of memoryPayslipsFallback) {
    if (item && item.id !== undefined && item.id !== null) merged.set(String(item.id), item);
  }
  return Array.from(merged.values());
}

async function listPayslipsByCompany(companyId) {
  try {
    const db = await openPayslipDB();
    const all = await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('Falha ao ler holerites persistidos.'));
    });
    return mergePayslipRecordsWithFallback(all)
      .filter(x => x.companyId === companyId && x.kind !== 'daily_report')
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (e) {
    setPayslipsStorageDegraded(true);
    warnTemporaryStorage('holerites/fotos');
    return mergePayslipRecordsWithFallback([])
      .filter(x => x.companyId === companyId && x.kind !== 'daily_report')
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
}

async function listAllPayslipRecordsStrict() {
  const db = await openPayslipDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).getAll();
    let records = [];
    req.onsuccess = () => { records = req.result || []; };
    req.onerror = () => reject(req.error || new Error('Falha ao ler holerites persistidos'));
    tx.oncomplete = () => resolve(records);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Falha na transação de leitura dos holerites'));
  });
}

async function listAllPayslipRecords() {
  try {
    const persisted = await listAllPayslipRecordsStrict();
    return mergePayslipRecordsWithFallback(persisted);
  } catch (e) {
    setPayslipsStorageDegraded(true);
    return mergePayslipRecordsWithFallback([]);
  }
}

async function persistedValuesEqual(expected, actual, seen = new WeakMap()) {
  if (Object.is(expected, actual)) return true;
  if (expected === null || actual === null || expected === undefined || actual === undefined) return false;
  if (typeof expected !== typeof actual) return false;

  if (typeof Blob !== 'undefined' && expected instanceof Blob && actual instanceof Blob) {
    if (expected.size !== actual.size || expected.type !== actual.type) return false;
    const [a, b] = await Promise.all([expected.arrayBuffer(), actual.arrayBuffer()]);
    const av = new Uint8Array(a), bv = new Uint8Array(b);
    return av.length === bv.length && av.every((value, index) => value === bv[index]);
  }
  if (expected instanceof Date || actual instanceof Date) {
    return expected instanceof Date && actual instanceof Date && expected.getTime() === actual.getTime();
  }
  if (expected instanceof ArrayBuffer || actual instanceof ArrayBuffer) {
    if (!(expected instanceof ArrayBuffer) || !(actual instanceof ArrayBuffer)) return false;
    const a = new Uint8Array(expected), b = new Uint8Array(actual);
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }
  if (ArrayBuffer.isView(expected) || ArrayBuffer.isView(actual)) {
    if (!ArrayBuffer.isView(expected) || !ArrayBuffer.isView(actual) ||
        expected.constructor !== actual.constructor || expected.byteLength !== actual.byteLength) return false;
    const a = new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength);
    const b = new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength);
    return a.every((value, index) => value === b[index]);
  }
  if (typeof expected !== 'object') return false;

  let paired = seen.get(expected);
  if (paired && paired.has(actual)) return true;
  if (!paired) { paired = new WeakSet(); seen.set(expected, paired); }
  paired.add(actual);

  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length !== actual.length) return false;
    for (let i = 0; i < expected.length; i++) {
      if (!await persistedValuesEqual(expected[i], actual[i], seen)) return false;
    }
    return true;
  }
  const expectedKeys = Object.keys(expected).sort();
  const actualKeys = Object.keys(actual).sort();
  if (expectedKeys.length !== actualKeys.length ||
      expectedKeys.some((key, index) => key !== actualKeys[index])) return false;
  for (const key of expectedKeys) {
    if (!await persistedValuesEqual(expected[key], actual[key], seen)) return false;
  }
  return true;
}

async function persistedRecordSetsEqual(expected, actual) {
  if (!Array.isArray(expected) || !Array.isArray(actual) || expected.length !== actual.length) return false;
  const byId = new Map();
  for (const record of actual) {
    if (!record || record.id === undefined || record.id === null || byId.has(String(record.id))) return false;
    byId.set(String(record.id), record);
  }
  const expectedIds = new Set();
  for (const record of expected) {
    if (!record || record.id === undefined || record.id === null) return false;
    const id = String(record.id);
    if (expectedIds.has(id)) return false;
    expectedIds.add(id);
    if (!byId.has(id) || !await persistedValuesEqual(record, byId.get(id))) return false;
  }
  return true;
}

async function replaceAllPayslipsTransactional(items) {
  try {
    const db = await openPayslipDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      for (const item of items) store.put(item);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('Falha na transação de holerites'));
    });
  } catch (e) {
    setPayslipsStorageDegraded(true);
    throw new Error(`Falha ao substituir holerites no IndexedDB: ${e && e.message ? e.message : 'falha na transação'}`, { cause: e });
  }
  // A confirmação deve vir de uma nova leitura estrita do IndexedDB.
  // O fallback em memória nunca pode ser usado para declarar persistência.
  let verify;
  try {
    verify = await listAllPayslipRecordsStrict();
  } catch (e) {
    setPayslipsStorageDegraded(true);
    throw new Error(`Não foi possível confirmar holerites persistidos no IndexedDB: ${e && e.message ? e.message : 'falha de leitura'}`);
  }
  if (!await persistedRecordSetsEqual(items, verify)) {
    setPayslipsStorageDegraded(true);
    throw new Error('Confirmação integral de holerites falhou: conteúdo persistido diverge do conteúdo solicitado.');
  }
  setPayslipsStorageDegraded(false);
  return verify.length;
}

async function deletePayslipById(id) {
  try {
    const db = await openPayslipDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error || new Error('IDB delete error'));
    });
    const prevFallbackLen = memoryPayslipsFallback.length;
    memoryPayslipsFallback = memoryPayslipsFallback.filter(x => x.id !== id);
    const removedFromFallback = memoryPayslipsFallback.length < prevFallbackLen;
    return { ok: true, persistent: true, removedFromFallback };
  } catch (e) {
    setPayslipsStorageDegraded(true);
    return {
      ok: false,
      persistent: false,
      removedFromFallback: false,
      error: (e && e.message) ? String(e.message) : 'IDB delete error'
    };
  }
}

async function openDocsDB() {
  if (typeof indexedDB === 'undefined') throw new Error('No IDB');
  await migrateLegacyIndexedDBStore('meu_ponto_docs_db', DOCS_DB_NAME, DOCS_STORE, 'legacy-documents-v1');
  return openNamedIndexedDB(DOCS_DB_NAME, DOCS_STORE);
}

async function listAllDocRecordsStrict() {
  const db = await openDocsDB();
  return new Promise((res, rej) => {
    const t = db.transaction(DOCS_STORE, 'readonly');
    const r = t.objectStore(DOCS_STORE).getAll();
    t.oncomplete = () => res(r.result || []);
    t.onerror = t.onabort = () => rej(t.error || new Error('Erro ao ler documentos'));
  });
}

async function replaceAllDocsTransactional(docs) {
  try {
    const db = await openDocsDB();
    await new Promise((res, rej) => {
      const t = db.transaction(DOCS_STORE, 'readwrite');
      const store = t.objectStore(DOCS_STORE);
      store.clear();
      for (const rec of docs) store.put(rec);
      t.oncomplete = res;
      t.onerror = t.onabort = () => rej(t.error || new Error('Falha na transação de documentos'));
    });
  } catch (e) {
    setDocsStorageDegraded(true);
    throw new Error(`Falha ao substituir documentos no IndexedDB: ${e && e.message ? e.message : 'falha na transação'}`, { cause: e });
  }
  let verify;
  try {
    verify = await listAllDocRecordsStrict();
  } catch (e) {
    setDocsStorageDegraded(true);
    throw new Error(`Não foi possível confirmar documentos persistidos no IndexedDB: ${e && e.message ? e.message : 'falha de leitura'}`);
  }
  if (!await persistedRecordSetsEqual(docs, verify)) {
    setDocsStorageDegraded(true);
    throw new Error('Confirmação integral de documentos falhou: conteúdo persistido diverge do conteúdo solicitado.');
  }
  setDocsStorageDegraded(false);
  return verify.length;
}

async function docsTx(modeStr, fn) {
  const pendingPuts = [];
  const pendingDeletes = [];
  try {
    const db = await openDocsDB();
    const res = await new Promise((resolve, reject) => {
      const tx = db.transaction(DOCS_STORE, modeStr);
      const rawStore = tx.objectStore(DOCS_STORE);
      const store = {
        getAll: (...args) => rawStore.getAll(...args),
        get: (...args) => rawStore.get(...args),
        put: (record, ...args) => {
          pendingPuts.push(record);
          return rawStore.put(record, ...args);
        },
        delete: (key, ...args) => {
          pendingDeletes.push(key);
          return rawStore.delete(key, ...args);
        },
        clear: (...args) => rawStore.clear(...args)
      };
      let request;
      try {
        request = fn(store);
      } catch (error) {
        // A transação já foi aberta; abortá-la evita que operações enfileiradas
        // antes da exceção sejam confirmadas parcialmente.
        try { tx.abort(); } catch (abortError) {
          // A transação pode já estar inativa; preservar o erro original.
        }
        reject(error);
        return;
      }
      // IDBRequest.result só pode ser lido após a conclusão da requisição/transação.
      tx.oncomplete = () => {
        try {
          const result = request && typeof request === 'object' && 'result' in request
            ? request.result
            : request;
          resolve(result);
        } catch (error) {
          reject(error);
        }
      };
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Docs IDB error'));
    });

    if (modeStr !== 'readonly') {
      const completedIds = new Set(pendingPuts.filter(x => x && x.id != null).map(x => String(x.id)));
      for (const key of pendingDeletes) completedIds.add(String(key));
      if (completedIds.size) {
        memoryDocsFallback = memoryDocsFallback.filter(x => !x || !completedIds.has(String(x.id)));
      }
    }
    if (modeStr === 'readonly' && Array.isArray(res) && memoryDocsFallback.length) {
      const merged = new Map(res.filter(x => x && x.id != null).map(x => [String(x.id), x]));
      for (const record of memoryDocsFallback) {
        if (record && record.id != null) merged.set(String(record.id), record);
      }
      return Array.from(merged.values());
    }
    return res;
  } catch (e) {
    setDocsStorageDegraded(true);
    if (modeStr !== 'readonly' && pendingPuts.length) {
      const byId = new Map(memoryDocsFallback.filter(x => x && x.id != null).map(x => [String(x.id), x]));
      for (const record of pendingPuts) {
        if (record && record.id != null) byId.set(String(record.id), record);
      }
      memoryDocsFallback = Array.from(byId.values());
    }
    warnTemporaryStorage('documentos');
    if (modeStr === 'readonly') return memoryDocsFallback;
    throw new Error('Não foi possível confirmar a gravação permanente dos documentos no IndexedDB. A alteração foi mantida apenas nesta sessão quando possível; não feche o aplicativo antes de exportar ou recuperar seus dados.', { cause: e });
  }
}

migrateLegacyLocalStorageKeys();

let state = loadState();

// Detecção de alterações externas em outra aba (limitada à mesma origem; não substitui lock distribuído)
function initMultiTabStorageListener() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  window.addEventListener('storage', (event) => {
    if (!event || event.key !== STORAGE_KEY) return;
    if (event.newValue === lastKnownStorageRaw) return;
    externalStorageConflict = { detected: true, detectedAt: new Date().toISOString() };
    const msg = event.newValue === null
      ? 'Atenção: os dados foram removidos em outra aba. Seu formulário atual não foi fechado, mas novas gravações serão pausadas.'
      : 'Atenção: os dados foram atualizados em outra aba. Seu formulário atual não foi fechado, mas novas gravações serão pausadas para evitar sobrescrever dados mais recentes.';
    if (typeof showToast === 'function') {
      showToast(msg, 'info');
    }
  });
}
function clearExternalStorageConflict() {
  externalStorageConflict = { detected: false, detectedAt: null };
  try { lastKnownStorageRaw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
}
initMultiTabStorageListener();
