// Meu Hub - Inicialização, Navegação, Tema e PIN

let confirmCallback = null;
let confirmModalOriginalParent = null;
let confirmParentBackdropState = null;

      function showToast(msg, type = 'info') {
        const container = document.getElementById('toast-container');
        const el = document.createElement('div');
        const colors = type === 'error' ? 'bg-rose-600 text-white' : type === 'success' ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white';
        el.className = `${colors} px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold text-center transition-opacity duration-300`;
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => {
          el.style.opacity = '0';
          setTimeout(() => el.remove(), 300);
        }, 2600);
      }

      const ALL_MAIN_VIEWS = ['view-dashboard', 'view-home', 'view-company', 'view-general-report', 'view-finance-hub', 'view-docs-hub'];
      function showMainView(targetId) {
        ALL_MAIN_VIEWS.forEach(id => {
          const el = document.getElementById(id);
          if (!el) return;
          if (id === targetId) {
            el.classList.remove('hidden');
            el.classList.add('flex');
          } else {
            el.classList.add('hidden');
            el.classList.remove('flex');
          }
        });
        document.querySelectorAll('.hub-nav-item[data-main-nav]').forEach(btn => {
          const active = btn.dataset.mainNav === targetId;
          btn.classList.toggle('is-active', active);
          if (active) btn.setAttribute('aria-current', 'page');
          else btn.removeAttribute('aria-current');
        });
        window.scrollTo(0, 0);
      }

      function openConfirm(title, message, onConfirm, parentModalId = null) {
        const modal = document.getElementById('modal-confirm');
        if (parentModalId) {
          const parent = document.getElementById(parentModalId);
          if (parent) {
            if (!confirmParentBackdropState) {
              confirmParentBackdropState = {
                element: parent,
                backgroundColor: parent.style.backgroundColor,
                hadBackdropClass: parent.classList.contains('bg-slate-900/60'),
                hadBlurClass: parent.classList.contains('backdrop-blur-xs')
              };
            }
            parent.classList.remove('bg-slate-900/60', 'backdrop-blur-xs');
            parent.style.backgroundColor = 'transparent';
            if (modal.parentElement !== parent) {
              if (!confirmModalOriginalParent) confirmModalOriginalParent = modal.parentElement;
              parent.appendChild(modal);
            }
          }
        } else if (confirmModalOriginalParent) {
          confirmModalOriginalParent.appendChild(modal);
          confirmModalOriginalParent = null;
        }
        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-message').textContent = message;
        confirmCallback = onConfirm;
        modal.classList.remove('hidden');
      }

      function closeConfirmModal() {
        const modal = document.getElementById('modal-confirm');
        modal.classList.add('hidden');
        if (confirmParentBackdropState) {
          confirmParentBackdropState.element.style.backgroundColor = confirmParentBackdropState.backgroundColor;
          if (confirmParentBackdropState.hadBackdropClass) confirmParentBackdropState.element.classList.add('bg-slate-900/60');
          if (confirmParentBackdropState.hadBlurClass) confirmParentBackdropState.element.classList.add('backdrop-blur-xs');
          confirmParentBackdropState = null;
        }
        if (confirmModalOriginalParent) {
          confirmModalOriginalParent.appendChild(modal);
          confirmModalOriginalParent = null;
        }
      }

      function closeModal(id) {
        document.getElementById(id).classList.add('hidden');
      }


      function openDrawer() {
        document.getElementById('side-drawer-overlay').classList.remove('hidden');
      }
      function closeDrawer() {
        document.getElementById('side-drawer-overlay').classList.add('hidden');
      }

      function navigateHubMain(targetId) {
        if (targetId === 'more') {
          openDrawer();
          return;
        }
        if (targetId === 'view-dashboard') {
          showMainView(targetId);
          renderDashboard();
        } else if (targetId === 'view-home') {
          showMainView(targetId);
          renderHome();
        } else if (targetId === 'view-finance-hub') {
          openFinanceHub();
        } else if (targetId === 'view-docs-hub') {
          openDocsHub();
        } else {
          return;
        }
        // Fechar o menu lateral sempre que uma aba válida for selecionada.
        closeDrawer();
        document.querySelectorAll('[data-hub-nav]').forEach((button) => {
          const active = button.dataset.hubNav === targetId;
          button.classList.toggle('is-active', active);
          if (active) button.setAttribute('aria-current', 'page');
          else button.removeAttribute('aria-current');
        });
      }

      // A navegação superior, inferior e os atalhos usam os mesmos módulos funcionais.
      document.addEventListener('click', (event) => {
        const navButton = event.target.closest('[data-hub-nav], [data-main-nav]');
        if (navButton) {
          const target = navButton.dataset.hubNav || navButton.dataset.mainNav;
          if (target) {
            event.preventDefault();
            navigateHubMain(target);
          }
          return;
        }

        const shortcut = event.target.closest('[data-hub-action]');
        if (!shortcut) return;
        const action = shortcut.dataset.hubAction;
        if (action === 'ponto') navigateHubMain('view-home');
        else if (action === 'financas') navigateHubMain('view-finance-hub');
        else if (action === 'documentos') navigateHubMain('view-docs-hub');
        else if (action === 'holerites') {
          navigateHubMain('view-finance-hub');
          switchFinanceTab('holerites');
        }
      });
      // Navegação financeira por delegação: clique no ícone, texto ou cartão inteiro.
      // O listener fica no document para não depender dos nós internos gerados pelo Lucide.
      document.addEventListener('click', (event) => {
        const tabButton = event.target.closest('[data-fin-tab]');
        if (tabButton) {
          event.preventDefault();
          const tab = tabButton.dataset.finTab;
          if (typeof switchFinanceTab === 'function') switchFinanceTab(tab);
          return;
        }
        const backButton = event.target.closest('[data-fin-back]');
        if (backButton) {
          event.preventDefault();
          if (typeof switchFinanceTab === 'function') switchFinanceTab('inicio');
        }
      });

      document.getElementById('btn-close-drawer').addEventListener('click', closeDrawer);
      document.getElementById('side-drawer-overlay').addEventListener('click', (e) => {
        if (e.target.id === 'side-drawer-overlay') closeDrawer();
      });


      document.getElementById('drawer-ajustes').addEventListener('click', () => {
        closeDrawer();
        document.getElementById('global-user-name').value = state.userName || '';
        document.getElementById('global-theme').value = state.theme || 'auto';
        document.getElementById('global-liquid-glass').checked = Boolean(state.liquidGlass);
        updatePinUI();
        applyTheme();
        document.getElementById('modal-general-settings').classList.remove('hidden');
      });

      document.getElementById('btn-back-from-general-report').addEventListener('click', () => {
        showMainView('view-home');
        renderHome();
      });

      const ACCENT_PALETTES = {
        indigo:  { primary: '#3B82F6', hover: '#2563EB', from: '#2563EB', via: '#3B82F6', to: '#0891B2' },
        emerald: { primary: '#059669', hover: '#047857', from: '#059669', via: '#047857', to: '#0f766e' },
        rose:    { primary: '#e11d48', hover: '#be123c', from: '#e11d48', via: '#be123c', to: '#9f1239' },
        amber:   { primary: '#d97706', hover: '#b45309', from: '#d97706', via: '#b45309', to: '#c2410c' },
        slate:   { primary: '#334155', hover: '#1e293b', from: '#334155', via: '#1e293b', to: '#0f172a' }
      };

      function applyTheme() {
        const theme = state.theme || 'auto';
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        const isDark = theme === 'dark' || (theme === 'auto' && prefersDark);
        document.documentElement.classList.toggle('dark-theme', isDark);
        document.documentElement.classList.toggle('liquid-glass', Boolean(state.liquidGlass));

        const pal = ACCENT_PALETTES[state.accent] || ACCENT_PALETTES.indigo;
        const root = document.documentElement.style;
        root.setProperty('--accent-primary', pal.primary);
        root.setProperty('--accent-hover', pal.hover);
        root.setProperty('--accent-grad-from', pal.from);
        root.setProperty('--accent-grad-via', pal.via);
        root.setProperty('--accent-grad-to', pal.to);

        document.querySelectorAll('#accent-picker [data-accent]').forEach(btn => {
          const active = btn.dataset.accent === (state.accent || 'indigo');
          btn.classList.toggle('ring-2', active);
          btn.classList.toggle('ring-offset-2', active);
          btn.classList.toggle('ring-slate-900', active);
        });
      }

      if (window.matchMedia) {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
          if ((state.theme || 'auto') === 'auto') applyTheme();
        });
      }

      document.getElementById('global-theme').addEventListener('change', (e) => {
        state.theme = e.target.value;
        applyTheme();
        if (typeof refreshThemeCharts === 'function') refreshThemeCharts();
      });
      document.addEventListener('click', (e) => {
        const tBtn = e.target.closest('[data-toggle-theme]');
        if (!tBtn) return;
        const previousTheme = state.theme;
        const isDarkNow = document.documentElement.classList.contains('dark-theme');
        state.theme = isDarkNow ? 'light' : 'dark';
        const sel = document.getElementById('global-theme');
        if (sel) sel.value = state.theme;
        if (!saveState()) {
          state.theme = previousTheme;
          if (sel) sel.value = previousTheme || 'auto';
          applyTheme();
          return;
        }
        applyTheme();
        if (typeof refreshThemeCharts === 'function') refreshThemeCharts();
        showToast(state.theme === 'dark' ? 'Tema escuro ativado' : 'Tema claro ativado', 'info');
      });
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const openModals = Array.from(document.querySelectorAll('[id^="modal-"]:not(.hidden)'))
          .filter(m => m.id !== 'modal-pin-lock' && m.id !== 'modal-data-recovery');
        if (openModals.length > 0) {
          openModals[openModals.length - 1].classList.add('hidden');
        }
      });
      document.getElementById('global-liquid-glass').addEventListener('change', (e) => {
        state.liquidGlass = e.target.checked;
        applyTheme();
      });

      document.querySelectorAll('#accent-picker [data-accent]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.accent = btn.dataset.accent;
          applyTheme();
        });
      });

      document.getElementById('btn-save-general-settings').addEventListener('click', () => {
        const previous = {
          userName: state.userName,
          theme: state.theme,
          liquidGlass: state.liquidGlass
        };
        state.userName = document.getElementById('global-user-name').value.trim();
        state.theme = document.getElementById('global-theme').value;
        state.liquidGlass = document.getElementById('global-liquid-glass').checked;
        if (!saveState()) {
          Object.assign(state, previous);
          document.getElementById('global-user-name').value = previous.userName || '';
          document.getElementById('global-theme').value = previous.theme || 'auto';
          document.getElementById('global-liquid-glass').checked = Boolean(previous.liquidGlass);
          applyTheme();
          return;
        }
        applyTheme();
        closeModal('modal-general-settings');
        updateGreetings();
        renderHome();
        renderDashboard();
        showToast('Ajustes salvos!', 'success');
      });


      // Backup & Restore
      document.getElementById('btn-load-demo-data').addEventListener('click', () => {
        openConfirm('Carregar dados de exemplo', 'Isso substituirá os dados atuais por empresas, registros e finanças de exemplo para teste. Continuar?', () => {
          const previousState = JSON.parse(JSON.stringify(state));
          state = getDemoState();
          if (!saveState()) {
            state = previousState;
            applyTheme();
            return;
          }
          applyTheme();
          closeModal('modal-general-settings');
          renderHome();
          renderDashboard();
          showToast('Dados de demonstração carregados!', 'success');
        });
      });

      document.getElementById('btn-reset-finance-data').addEventListener('click', () => {
        openConfirm('Zerar Finanças', 'Isso apagará todas as contas, lançamentos, investimentos, metas e despesas fixas. Continuar?', () => {
          const rawBaseCurr = state.finance && typeof state.finance.baseCurrency === 'string'
            ? state.finance.baseCurrency.trim().toUpperCase()
            : '';
          const freshFinance = getDefaultState().finance;
          const supportedCurrencies = (typeof CURRENCY_META === 'object' && CURRENCY_META !== null) ? CURRENCY_META : null;
          if (rawBaseCurr && supportedCurrencies && Object.prototype.hasOwnProperty.call(supportedCurrencies, rawBaseCurr)) {
            freshFinance.baseCurrency = rawBaseCurr;
          }
          const previousFinance = state.finance;
          const previousExpenses = state.expenses;
          state.finance = freshFinance;
          state.expenses = [];
          if (!saveState()) {
            state.finance = previousFinance;
            state.expenses = previousExpenses;
            return;
          }
          closeModal('modal-general-settings');
          if (!document.getElementById('view-finance-hub').classList.contains('hidden')) renderFinanceHub();
          showToast('Dados de Finanças zerados!', 'success');
        });
      });


      // Custom Confirm Modal Handlers
      document.getElementById('btn-confirm-cancel').addEventListener('click', () => {
        confirmCallback = null;
        closeConfirmModal();
      });
      document.getElementById('btn-confirm-ok').addEventListener('click', () => {
        const cb = confirmCallback;
        confirmCallback = null;
        closeConfirmModal();
        if (cb) cb();
      });


      // Unified 6-Digit PIN Lock (PBKDF2)
      function getPinData() { try { return JSON.parse(localStorage.getItem(PIN_STORAGE_KEY)); } catch (e) { return null; } }
      async function hashPin(pin, salt) {
        const k = await crypto.subtle.importKey('raw', te.encode(pin), 'PBKDF2', false, ['deriveBits']);
        return Array.from(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(salt), iterations: 310000, hash: 'SHA-256' }, k, 256))).join();
      }
      async function verifyPin(pin) {
        let waitUntil = 0; try { waitUntil = Number(localStorage.getItem(PIN_WAIT_KEY)) || 0; } catch (e) {}
        if (waitUntil > Date.now()) throw new Error(`Aguarde ${Math.ceil((waitUntil - Date.now()) / 1000)}s.`);
        const p = getPinData();
        if (p && await hashPin(pin, p.salt) === p.hash) {
          try { localStorage.setItem(PIN_ERROR_KEY, '0'); } catch (e) {}
          return;
        }
        let errs = 0; try { errs = (Number(localStorage.getItem(PIN_ERROR_KEY)) || 0) + 1; localStorage.setItem(PIN_ERROR_KEY, String(errs >= 5 ? 0 : errs)); if (errs >= 5) localStorage.setItem(PIN_WAIT_KEY, String(Date.now() + 30000)); } catch (e) {}
        throw new Error('PIN incorreto.');
      }

      let pinDisableMode = false, appLocked = false, leftAt = 0;
      function updatePinUI() {
        const has = Boolean(getPinData());
        document.getElementById('pin-status-badge').textContent = has ? 'Ativado' : 'Desativado';
        document.getElementById('btn-pin-setup').textContent = has ? 'Trocar PIN' : 'Ativar PIN';
        document.getElementById('btn-pin-disable').classList.toggle('hidden', !has);
      }
      function openPinConfig(disableMode) {
        pinDisableMode = disableMode;
        const has = Boolean(getPinData());
        document.getElementById('pin-cfg-title').textContent = disableMode ? 'Desativar PIN' : (has ? 'Trocar PIN' : 'Ativar PIN');
        document.getElementById('pin-old-wrap').classList.toggle('hidden', !has);
        document.getElementById('pin-new-wrap').classList.toggle('hidden', disableMode);
        document.getElementById('pin-old-input').value = '';
        document.getElementById('pin-new-input').value = '';
        document.getElementById('pin-rep-input').value = '';
        document.getElementById('pin-cfg-msg').textContent = '';
        document.getElementById('modal-pin-config').classList.remove('hidden');
      }
      document.getElementById('btn-pin-setup').addEventListener('click', () => openPinConfig(false));
      document.getElementById('btn-pin-disable').addEventListener('click', () => openPinConfig(true));
      document.getElementById('btn-pin-cfg-ok').addEventListener('click', async () => {
        const novo = document.getElementById('pin-new-input').value;
        if (!pinDisableMode && !/^\d{6}$/.test(novo)) { document.getElementById('pin-cfg-msg').textContent = 'O PIN precisa ter 6 números.'; return; }
        if (!pinDisableMode && novo !== document.getElementById('pin-rep-input').value) { document.getElementById('pin-cfg-msg').textContent = 'Os PINs não são iguais.'; return; }
        try {
          if (getPinData()) await verifyPin(document.getElementById('pin-old-input').value);
          if (pinDisableMode) localStorage.removeItem(PIN_STORAGE_KEY);
          else {
            const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
            localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify({ salt, hash: await hashPin(novo, salt) }));
          }
          closeModal('modal-pin-config');
          updatePinUI();
          showToast(pinDisableMode ? 'PIN desativado.' : 'PIN ativado!', 'success');
        } catch (e) { document.getElementById('pin-cfg-msg').textContent = e.message; }
      });

      function lockApp() {
        appLocked = true;
        document.getElementById('pin-lock-input').value = '';
        document.getElementById('pin-lock-msg').textContent = '';
        document.getElementById('modal-pin-lock').classList.remove('hidden');
      }
      document.getElementById('btn-pin-unlock').addEventListener('click', async () => {
        try {
          await verifyPin(document.getElementById('pin-lock-input').value);
          appLocked = false;
          document.getElementById('modal-pin-lock').classList.add('hidden');
        } catch (e) {
          document.getElementById('pin-lock-msg').textContent = e.message;
          document.getElementById('pin-lock-input').value = '';
        }
      });
      document.getElementById('pin-lock-input').addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('btn-pin-unlock').click(); });
      document.addEventListener('visibilitychange', () => {
        if (!getPinData()) return;
        if (document.hidden) leftAt = Date.now();
        else if (appLocked || Date.now() - leftAt > 30000) lockApp();
      });
      updatePinUI();
      if (getPinData()) lockApp();


      document.getElementById('btn-toggle-privacy').addEventListener('click', togglePrivacyMode);
      document.addEventListener('click', (e) => {
        const navBtn = e.target.closest('[data-main-nav]');
        if (!navBtn) return;
        const target = navBtn.dataset.mainNav;
        if (target === 'view-dashboard') { showMainView('view-dashboard'); renderDashboard(); }
        else if (target === 'view-home') { showMainView('view-home'); renderHome(); }
        else if (target === 'view-finance-hub') openFinanceHub();
        else if (target === 'view-docs-hub') openDocsHub();
      });

      // Live Clock
      function updateClock() {
        const now = new Date();
        const clockEl = document.getElementById('live-clock');
        const dateEl = document.getElementById('live-date');
        if (clockEl) clockEl.textContent = now.toLocaleTimeString('pt-BR');
        if (dateEl) dateEl.textContent = now.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
      }
      setInterval(updateClock, 1000);
      updateClock();

      // Init
      applyTheme();
      renderHome();
      renderDashboard();


if (typeof initBackupListeners === 'function') initBackupListeners();

function checkAndShowRecoveryModal() {
  if (!storageRecoveryState || !storageRecoveryState.corrupted) return;
  const modal = document.getElementById('modal-data-recovery');
  if (!modal) return;
  document.getElementById('recovery-reason-text').textContent = `Diagnóstico: ${storageRecoveryState.reason || 'erro de leitura'}`;
  modal.classList.remove('hidden');

  document.getElementById('btn-rec-download-raw').onclick = () => {
    const raw = storageRecoveryState.rawBackup || localStorage.getItem(CORRUPTED_BACKUP_KEY) || '';
    downloadFile(`meu_hub_diagnostico_${toLocalDateStr()}.txt`, raw, 'text/plain;charset=utf-8;');
    showToast('Conteúdo bruto salvo para diagnóstico.', 'info');
  };
  document.getElementById('input-rec-mhbk').onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) askEncryptedBackupPass(false, (p) => restoreUnifiedEncryptedBackup(f, p));
  };
  document.getElementById('input-rec-json').onchange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (window.isCriticalOpRunning) {
      showToast('Aguarde a conclusão da operação atual antes de restaurar o backup.', 'info');
      return;
    }
    if (typeof validateLegacyJsonBackup !== 'function' || typeof executeLegacyJsonRestore !== 'function') {
      console.warn('[MeuHub Recovery] Funções de validação/restauração JSON indisponíveis.');
      showToast('Restauração JSON indisponível: validação de segurança não carregada.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try {
        parsed = JSON.parse(reader.result);
      } catch (err) {
        console.warn('[MeuHub Recovery] JSON malformado:', err);
        showToast('Arquivo de backup inválido ou corrompido.', 'error');
        return;
      }
      const validation = validateLegacyJsonBackup(parsed);
      if (!validation.ok) {
        console.warn('[MeuHub Recovery] Backup rejeitado:', validation.code, validation.reason);
        showToast(`Backup JSON inválido: ${validation.reason}`, 'error');
        return;
      }
      const s = validation.summary;
      const avisoLegado = s.legacyNoSchema ? ' (Aviso: arquivo sem schemaVersion; será migrado como legado.)' : '';
      const detalheFin = s.hasFinance ? `, ${s.accountsCount} conta(s) e ${s.transactionsCount} lançamento(s)` : '';
      const msg = `Isso substituirá os dados principais atuais (${s.companiesCount} empresa(s), ${s.recordsCount} registro(s)${detalheFin}, schema ${s.schemaLabel}). Documentos no IndexedDB serão preservados.${avisoLegado} Continuar?`;
      openConfirm('Recuperar dados do backup JSON', msg, () => {
        if (window.isCriticalOpRunning) {
          showToast('Aguarde a conclusão da operação atual antes de restaurar o backup.', 'info');
          return;
        }
        executeLegacyJsonRestore(parsed);
      });
    };
    reader.onerror = () => {
      console.warn('[MeuHub Recovery] Falha ao ler arquivo selecionado.');
      showToast('Não foi possível ler o arquivo de backup.', 'error');
    };
    reader.readAsText(file);
  };
  document.getElementById('btn-rec-reset').onclick = () => {
    openConfirm('Iniciar banco vazio', 'Tem certeza? Certifique-se de ter baixado o conteúdo bruto antes. Continuar?', () => {
      if (!resetStateAfterRecovery()) {
        showToast('Não foi possível gravar o banco vazio. Os dados anteriores e o registro de recuperação foram preservados; tente exportar ou recuperar antes de continuar.', 'error');
        return;
      }
      modal.classList.add('hidden');
      renderHome(); renderDashboard();
      showToast('Novo banco inicializado.', 'info');
    });
  };
}
checkAndShowRecoveryModal();


// Registro do Service Worker e ciclo seguro de atualização
let pendingSwWorker = null;
function initServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'CDN_CACHE_WARNING' && Array.isArray(event.data.failedCdns) && event.data.failedCdns.length > 0) {
      showToast('Alguns recursos externos não puderam ser salvos para uso offline.', 'info');
    }
  });
  const SW_UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
  let lastSwUpdateCheckAt = Date.now();
  let wasControlled = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  let pendingSwReload = false;
  window.notifyCriticalOpFinished = () => {
    if (pendingSwReload && !refreshing && !window.isCriticalOpRunning) {
      refreshing = true;
      pendingSwReload = false;
      window.location.reload();
    }
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!wasControlled) {
      wasControlled = true;
      return;
    }
    if (refreshing) return;
    if (window.isCriticalOpRunning) {
      pendingSwReload = true;
      if (typeof showToast === 'function') {
        showToast('Nova versão pronta. A recarga foi adiada até a conclusão segura da operação atual.', 'info');
      }
      return;
    }
    refreshing = true;
    window.location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const showUpdateBanner = (worker) => {
      pendingSwWorker = worker;
      const banner = document.getElementById('sw-update-banner');
      if (banner) banner.classList.remove('hidden');
    };
    if (reg.waiting && navigator.serviceWorker.controller) {
      showUpdateBanner(reg.waiting);
    }
    reg.addEventListener('updatefound', () => {
      const newWorker = reg.installing;
      if (!newWorker) return;
      newWorker.addEventListener('statechange', () => {
        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(newWorker);
        }
      });
    });
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (typeof navigator.onLine === 'boolean' && !navigator.onLine) return;
        const now = Date.now();
        if (now - lastSwUpdateCheckAt < SW_UPDATE_CHECK_INTERVAL_MS) return;
        lastSwUpdateCheckAt = now;
        if (typeof reg.update === 'function') {
          Promise.resolve(reg.update()).catch((err) => {
            console.warn('[MeuHub SW] Falha ao verificar atualizações:', err);
          });
        }
      });
    }
  }).catch((err) => {
    console.warn('[MeuHub SW] Falha ao registrar Service Worker:', err);
  });

  const btnNow = document.getElementById('btn-sw-update-now');
  const btnLater = document.getElementById('btn-sw-update-later');
  if (typeof window.isCriticalOpRunning !== 'boolean') window.isCriticalOpRunning = false;
  if (btnNow) {
    btnNow.addEventListener('click', () => {
      if (window.isCriticalOpRunning) {
        showToast('Aguarde a conclusão da operação atual antes de atualizar.', 'info');
        return;
      }
      if (pendingSwWorker) pendingSwWorker.postMessage({ type: 'SKIP_WAITING' });
      const banner = document.getElementById('sw-update-banner');
      if (banner) banner.classList.add('hidden');
    });
  }
  if (btnLater) {
    btnLater.addEventListener('click', () => {
      const banner = document.getElementById('sw-update-banner');
      if (banner) banner.classList.add('hidden');
    });
  }
}
initServiceWorker();
