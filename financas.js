// Meu Hub - Módulo Minhas Finanças

      let finViewDate = new Date();
      let activeFinTab = 'inicio';
      let finEvoMode = 'monthly';
      let showArchivedAccounts = false;
      let showArchivedInvestments = false;
      let finCategoryChartInstance = null;
      let finInvestmentChartInstance = null;
      let finEvolutionChartInstance = null;

      function getChartThemeOptions(extra = {}) {
        const isDark = document.documentElement.classList.contains('dark-theme');
        const textColor = isDark ? '#CBD5E1' : '#475569';
        const gridColor = isDark ? 'rgba(53, 70, 92, 0.55)' : 'rgba(216, 224, 234, 0.8)';
        const tooltipBg = isDark ? '#1E2D42' : '#172033';
        return {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: textColor, boxWidth: 12, font: { size: 11, weight: '600' } } },
            tooltip: { backgroundColor: tooltipBg, titleColor: '#F1F5F9', bodyColor: '#F1F5F9', padding: 10, cornerRadius: 8 },
            ...(extra.plugins || {})
          },
          ...(extra.scales ? {
            scales: Object.fromEntries(Object.entries(extra.scales).map(([k, v]) => [k, {
              ...v,
              ticks: { color: textColor, ...(v.ticks || {}) },
              grid: { color: gridColor, ...(v.grid || {}) }
            }]))
          } : {})
        };
      }

      function refreshThemeCharts() {
        if (!document.getElementById('view-finance-hub').classList.contains('hidden')) {
          if (activeFinTab === 'categorias') renderFinCategories();
          if (activeFinTab === 'investimentos') renderFinInvestments();
        }
        if (typeof renderCompanyChart === 'function' && !document.getElementById('view-company').classList.contains('hidden')) {
          renderCompanyChart();
        }
      }

      function openFinanceHub() {
        showMainView('view-finance-hub');
        updateGreetings();
        renderFinanceHub();
      }

      function closeFinanceHubToPonto() {
        showMainView('view-home');
        renderHome();
      }

      function switchFinanceTab(tab) {
        const validTabs = ['inicio', 'resumo', 'categorias', 'investimentos', 'metas', 'calendario', 'holerites'];
        if (!validTabs.includes(tab)) return;
        activeFinTab = tab;
        validTabs.forEach(t => {
          const tabEl = document.getElementById(`fin-tab-${t}`);
          if (tabEl) tabEl.classList.toggle('hidden', t !== tab);
        });
        const backbar = document.getElementById('fin-section-backbar');
        if (backbar) backbar.classList.toggle('hidden', tab === 'inicio');
        const titles = {
          resumo: 'Carteira',
          categorias: 'Análise de gastos',
          investimentos: 'Carteira de investimentos',
          metas: 'Meta financeira',
          calendario: 'Calendário financeiro',
          holerites: 'Holerite'
        };
        const title = document.getElementById('fin-section-title');
        if (title) title.textContent = titles[tab] || '';
        if (tab === 'categorias') renderFinCategories();
        if (tab === 'investimentos') {
          renderFinInvestments();
          renderFinEvolution();
        }
        if (tab === 'metas') renderFinGoals();
        if (tab === 'calendario') renderFinCalendar();
        if (tab === 'holerites') renderFinPayslips();
        if (typeof lucide !== 'undefined') lucide.createIcons();
        const panel = document.getElementById(`fin-tab-${tab}`);
        if (panel) panel.scrollTop = 0;
      }

      function renderFinanceHub() {
        const fin = state.finance || { accounts: [], transactions: [], goals: [], fxRates: [] };
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        document.getElementById('fin-month-label').textContent = finViewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

        const y = finViewDate.getFullYear();
        const m = String(finViewDate.getMonth() + 1).padStart(2, '0');
        const ymPrefix = `${y}-${m}`;

        const incomeByCurr = {};
        const expenseByCurr = {};
        const srcMode = document.getElementById('fin-ponto-source').value;
        if (srcMode === 'received') {
          state.payments.filter(p => p.date && p.date.startsWith(ymPrefix)).forEach(p => {
            const c = state.companies.find(x => x.id === p.companyId);
            const cur = normalizeCurrencyCode(c ? c.currency : baseCurr);
            incomeByCurr[cur] = (incomeByCurr[cur] || 0) + (Number(p.amount) || 0);
          });
        } else {
          state.companies.forEach(comp => {
            const cur = normalizeCurrencyCode(comp.currency || baseCurr);
            const allRecs = getCompanyRecordsForPeriod(comp.id, finViewDate);
            const hasAbs = allRecs.some(r => r.dayType === 'absence');
            const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
            let compGross = 0;
            recs.forEach(r => { compGross += calculateRecordMetrics(r, comp).gross; });
            compGross += getMonthlyBonuses(comp, recs.length, hasAbs);
            incomeByCurr[cur] = (incomeByCurr[cur] || 0) + compGross;
          });
        }

        const invEventsById = {};
        (fin.investmentEvents || []).forEach(ev => { if (ev && ev.id) invEventsById[ev.id] = ev; });
        const monthTxs = (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).sort((a, b) => b.date.localeCompare(a.date));
        monthTxs.forEach(t => {
          const cur = normalizeCurrencyCode(t.currency || baseCurr);
          const role = classifyFinancialTransaction(t, invEventsById);
          if (role === 'income') {
            if (!t.linkedPaymentId) incomeByCurr[cur] = (incomeByCurr[cur] || 0) + (Number(t.amount) || 0);
          } else if (role === 'expense' || role === 'financial_fee') {
            expenseByCurr[cur] = (expenseByCurr[cur] || 0) + (Number(t.amount) || 0);
          }
        });
        (state.expenses || []).forEach(x => {
          const cur = normalizeCurrencyCode(x.currency || baseCurr);
          expenseByCurr[cur] = (expenseByCurr[cur] || 0) + (Number(x.amount) || 0);
        });

        const balanceByCurr = {};
        new Set([...Object.keys(incomeByCurr), ...Object.keys(expenseByCurr)]).forEach(cur => {
          balanceByCurr[cur] = (incomeByCurr[cur] || 0) - (expenseByCurr[cur] || 0);
        });

        document.getElementById('fin-stat-income').textContent = formatMultiCurrency(incomeByCurr, baseCurr);
        document.getElementById('fin-stat-expense').textContent = formatMultiCurrency(expenseByCurr, baseCurr);
        const balEl = document.getElementById('fin-stat-balance');
        balEl.textContent = formatMultiCurrency(balanceByCurr, baseCurr);
        const baseBal = balanceByCurr[baseCurr] || 0;
        balEl.className = `money-val text-base font-extrabold mt-0.5 tabular-nums truncate ${baseBal >= 0 ? 'text-emerald-600' : 'text-rose-600'}`;

        const incBase = convertCurrencyMap(incomeByCurr, baseCurr, fin.fxRates || []);
        const expBase = convertCurrencyMap(expenseByCurr, baseCurr, fin.fxRates || []);
        const expPct = (incBase.ok && expBase.ok && incBase.total > 0)
          ? Math.round((expBase.total / incBase.total) * 100)
          : ((incomeByCurr[baseCurr] || 0) > 0 ? Math.round(((expenseByCurr[baseCurr] || 0) / incomeByCurr[baseCurr]) * 100) : 0);
        document.getElementById('fin-stat-expense-pct').textContent = `${expPct}%`;

        const investedByCurr = {};
        (fin.investments || []).forEach(inv => {
          const cur = normalizeCurrencyCode(inv.currency || baseCurr);
          investedByCurr[cur] = (investedByCurr[cur] || 0) + getInvestmentCurrentValue(inv);
        });
        const invFx = convertCurrencyMap(investedByCurr, baseCurr, fin.fxRates || []);
        document.getElementById('fin-stat-invested').textContent = (Object.keys(investedByCurr).length > 1 && invFx.ok)
          ? formatCurrency(invFx.total, baseCurr)
          : formatMultiCurrency(investedByCurr, baseCurr);

        // Saldos temporais consistentes (Atual hoje vs Fechamento mensal vs Previsto)
        const accBals = computeAccountBalances(fin, baseCurr, finViewDate);
        const projectedByCurr = { ...accBals.monthEndByCurr };
        if (srcMode !== 'received') {
          state.companies.forEach(comp => {
            const cur = normalizeCurrencyCode(comp.currency || baseCurr);
            const allRecs = getCompanyRecordsForPeriod(comp.id, finViewDate);
            const hasAbs = allRecs.some(r => r.dayType === 'absence');
            const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
            let compEst = 0;
            recs.forEach(r => { compEst += calculateRecordMetrics(r, comp).gross; });
            compEst += getMonthlyBonuses(comp, recs.length, hasAbs);
            const compRec = state.payments.filter(p => p.companyId === comp.id && p.date && p.date.startsWith(ymPrefix)).reduce((s, p) => s + (Number(p.amount) || 0), 0);
            projectedByCurr[cur] = (projectedByCurr[cur] || 0) + Math.max(0, compEst - compRec);
          });
        }
        (state.expenses || []).forEach(x => {
          const cur = normalizeCurrencyCode(x.currency || baseCurr);
          projectedByCurr[cur] = (projectedByCurr[cur] || 0) - (Number(x.amount) || 0);
        });
        const balCurEl = document.getElementById('fin-bal-current');
        const balEndEl = document.getElementById('fin-bal-monthend');
        const balProjEl = document.getElementById('fin-bal-projected');
        if (balCurEl) balCurEl.textContent = formatMultiCurrency(accBals.currentByCurr, baseCurr);
        if (balEndEl) balEndEl.textContent = formatMultiCurrency(accBals.monthEndByCurr, baseCurr);
        if (balProjEl) balProjEl.textContent = formatMultiCurrency(projectedByCurr, baseCurr);

        // Central Financeira Inteligente
        if (typeof renderSmartFinanceHub === 'function') renderSmartFinanceHub(fin, baseCurr, ymPrefix, incomeByCurr, expenseByCurr, accBals);

        // Accounts (archived vs active)
        const allAccs = fin.accounts || [];
        const archivedCount = allAccs.filter(a => a.archived).length;
        const archBtn = document.getElementById('btn-toggle-archived-accounts');
        if (archBtn) {
          archBtn.classList.toggle('hidden', archivedCount === 0);
          archBtn.textContent = showArchivedAccounts ? 'Ocultar arquivadas' : `Arquivadas (${archivedCount})`;
        }
        const visibleAccs = showArchivedAccounts ? allAccs : allAccs.filter(a => !a.archived);
        document.getElementById('fin-accounts-grid').innerHTML = visibleAccs.map(acc => {
          const accCurr = normalizeCurrencyCode(acc.currency || baseCurr);
          const info = accBals.perAccount[acc.id] || { current: Number(acc.balance) || 0, monthEnd: Number(acc.balance) || 0 };
          const hasDiff = Math.abs(info.monthEnd - info.current) > 0.01;
          return `<div class="bg-white border ${acc.archived ? 'border-slate-200 opacity-65' : 'border-slate-200'} rounded-xl p-2.5 flex items-start justify-between gap-1">
            <button type="button" data-edit-account="${esc(acc.id)}" class="text-left min-w-0 flex-1">
              <p class="text-[11px] text-slate-500 truncate">${esc(acc.name)}${acc.archived ? ' (Arq.)' : ''} · <span class="font-bold">${esc(accCurr)}</span></p>
              <p class="text-xs font-bold text-slate-900 mt-0.5 tabular-nums money-val">${formatCurrency(info.current, accCurr)}</p>
              ${hasDiff ? `<p class="text-[10px] text-slate-500 tabular-nums money-val">Fech.: ${formatCurrency(info.monthEnd, accCurr)}</p>` : ''}
            </button>
            ${acc.archived
              ? `<button type="button" data-unarchive-account="${esc(acc.id)}" title="Reativar conta" class="p-1 text-indigo-600 hover:bg-indigo-50 rounded-lg shrink-0"><i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i></button>`
              : `<button type="button" data-del-account="${esc(acc.id)}" title="Arquivar ou excluir conta" aria-label="Excluir conta" class="p-1 text-slate-400 hover:text-rose-600 rounded-lg shrink-0"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`}
          </div>`;
        }).join('');

        // Cartões de Crédito
        if (typeof renderFinCards === 'function') renderFinCards();

        // Transactions
        document.getElementById('fin-tx-count').textContent = `${monthTxs.length} itens`;
        document.getElementById('fin-transactions-list').innerHTML = monthTxs.length === 0
          ? '<p class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">Nenhum lançamento neste mês.</p>'
          : monthTxs.map(t => {
              const role = classifyFinancialTransaction(t, invEventsById);
              const isCredit = role === 'income' || role === 'investment_redemption' || role === 'investment_yield';
              const isTr = role === 'transfer';
              const isInvMove = role === 'investment_contribution' || role === 'investment_redemption';
              const roleLabelMap = {
                transfer: 'Transferência',
                investment_contribution: 'Aporte',
                investment_redemption: t.destinationType === 'external' ? 'Retirada externa' : 'Resgate',
                investment_yield: 'Rendimento',
                financial_fee: 'Tarifa financeira'
              };
              const colorCls = isTr || isInvMove
                ? 'text-indigo-600'
                : (role === 'investment_yield' ? 'text-teal-600' : (isCredit ? 'text-emerald-600' : 'text-rose-600'));
              const signStr = isTr ? '⇄ ' : (isCredit ? '+' : '-');
              const tCurr = normalizeCurrencyCode(t.currency || baseCurr);
              return `<div class="bg-white border border-slate-200 rounded-2xl p-3 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900 text-xs truncate">${esc(t.desc)}</p>
                  <p class="text-[11px] text-slate-500">${new Date(t.date + 'T12:00:00').toLocaleDateString('pt-BR')} · ${esc(roleLabelMap[role] || t.category)} · ${esc(tCurr)}</p>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <span class="font-bold text-xs tabular-nums money-val ${colorCls}">${signStr}${formatCurrency(t.amount, tCurr)}</span>
                  <button type="button" data-del-tx="${esc(t.id)}" class="p-1.5 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>`;
            }).join('');

        if (activeFinTab === 'categorias') renderFinCategories();
        if (activeFinTab === 'investimentos') renderFinInvestments();
        if (activeFinTab === 'metas') renderFinGoals();
        if (activeFinTab === 'calendario') renderFinCalendar();
        if (activeFinTab === 'holerites') renderFinPayslips();
        lucide.createIcons();
      }

      function renderFinCategories() {
        const fin = state.finance || { transactions: [], fxRates: [] };
        const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        const ymPrefix = `${finViewDate.getFullYear()}-${String(finViewDate.getMonth() + 1).padStart(2, '0')}`;

        const catByCurr = {};
        const varByCurr = {};
        const fixByCurr = {};
        const addCatCurr = (cat, cur, val) => {
          if (!catByCurr[cat]) catByCurr[cat] = {};
          catByCurr[cat][cur] = (catByCurr[cat][cur] || 0) + val;
        };

        const invEvMapCat = {};
        (fin.investmentEvents || []).forEach(ev => { if (ev && ev.id) invEvMapCat[ev.id] = ev; });
        (fin.transactions || []).filter(t => {
          const role = classifyFinancialTransaction(t, invEvMapCat);
          return (role === 'expense' || role === 'financial_fee') && t.date && t.date.startsWith(ymPrefix);
        }).forEach(t => {
          const cur = normalizeCurrencyCode(t.currency || baseCurr);
          const amt = Number(t.amount) || 0;
          addCatCurr(t.category || 'Outros', cur, amt);
          varByCurr[cur] = (varByCurr[cur] || 0) + amt;
        });
        (state.expenses || []).forEach(x => {
          const cur = normalizeCurrencyCode(x.currency || baseCurr);
          const amt = Number(x.amount) || 0;
          addCatCurr(x.category || 'Outros', cur, amt);
          fixByCurr[cur] = (fixByCurr[cur] || 0) + amt;
        });

        const totalExpByCurr = {};
        new Set([...Object.keys(varByCurr), ...Object.keys(fixByCurr)]).forEach(c => {
          totalExpByCurr[c] = (varByCurr[c] || 0) + (fixByCurr[c] || 0);
        });

        const fixFx = convertCurrencyMap(fixByCurr, baseCurr, fxRates, finViewDate);
        const varFx = convertCurrencyMap(varByCurr, baseCurr, fxRates, finViewDate);
        const totFx = convertCurrencyMap(totalExpByCurr, baseCurr, fxRates, finViewDate);

        const fixText = (Object.keys(fixByCurr).length > 1 && fixFx.ok) ? formatCurrency(fixFx.total, baseCurr) : formatMultiCurrency(fixByCurr, baseCurr);
        const varText = (Object.keys(varByCurr).length > 1 && varFx.ok) ? formatCurrency(varFx.total, baseCurr) : formatMultiCurrency(varByCurr, baseCurr);
        const totText = (Object.keys(totalExpByCurr).length > 1 && totFx.ok) ? formatCurrency(totFx.total, baseCurr) : formatMultiCurrency(totalExpByCurr, baseCurr);

        document.getElementById('fin-expenses-split-cards').innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-500">Fixos</p><p class="text-xs font-bold text-slate-900 mt-0.5 tabular-nums money-val truncate">${fixText}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-500">Variáveis</p><p class="text-xs font-bold text-rose-600 mt-0.5 tabular-nums money-val truncate">${varText}</p></div>
          <div class="bg-rose-50 border border-rose-200 rounded-xl p-2.5"><p class="text-[10px] text-rose-700">Total Gastos</p><p class="text-xs font-bold text-rose-700 mt-0.5 tabular-nums money-val truncate">${totText}</p></div>
        `;

        const noticeEl = document.getElementById('fin-cat-fx-notice');
        const hasMultiExp = Object.keys(totalExpByCurr).filter(c => Math.abs(totalExpByCurr[c]) > 0.0001).length > 1;
        if (noticeEl) {
          if (hasMultiExp && totFx.ok) {
            const dates = totFx.usedRates.map(u => u.date).filter(Boolean).join(', ');
            noticeEl.className = 'text-[11px] rounded-xl px-3 py-2 border bg-indigo-50 border-indigo-200 text-indigo-800';
            noticeEl.textContent = `Valores convertidos para ${baseCurr}${dates ? ` (cotação de ${dates})` : ''}.${totFx.hasStaleRates ? ' ⚠ Há cotação com mais de 30 dias.' : ''}`;
            noticeEl.classList.remove('hidden');
          } else if (hasMultiExp && !totFx.ok) {
            noticeEl.className = 'text-[11px] rounded-xl px-3 py-2 border bg-amber-50 border-amber-200 text-amber-800';
            noticeEl.textContent = `Moedas separadas: gráfico exibindo apenas ${baseCurr}. Cadastre cotação para ${totFx.missing.join(', ')} para consolidar.`;
            noticeEl.classList.remove('hidden');
          } else {
            noticeEl.classList.add('hidden');
          }
        }

        const catEntries = Object.entries(catByCurr);
        const chartLabels = [];
        const chartValues = [];
        catEntries.forEach(([cat, cMap]) => {
          if (totFx.ok) {
            const conv = convertCurrencyMap(cMap, baseCurr, fxRates, finViewDate);
            if (conv.ok && conv.total > 0) {
              chartLabels.push(cat);
              chartValues.push(Number(conv.total.toFixed(baseCurr === 'JPY' ? 0 : 2)));
            }
          } else if ((cMap[baseCurr] || 0) > 0) {
            chartLabels.push(`${cat} (${baseCurr})`);
            chartValues.push(cMap[baseCurr]);
          }
        });

        const colors = ['#3B82F6', '#F59E0B', '#16A34A', '#DC2626', '#8B5CF6', '#06B6D4', '#64748B'];
        const ctx = document.getElementById('fin-category-chart').getContext('2d');
        if (finCategoryChartInstance) finCategoryChartInstance.destroy();
        finCategoryChartInstance = new Chart(ctx, {
          type: 'doughnut',
          data: {
            labels: chartLabels.length ? chartLabels : ['Sem despesas'],
            datasets: [{ data: chartValues.length ? chartValues : [1], backgroundColor: chartLabels.length ? colors : ['#D8E0EA'] }]
          },
          options: getChartThemeOptions()
        });

        const budgets = fin.budgets || {};
        document.getElementById('fin-category-breakdown').innerHTML = catEntries.map(([cat, cMap]) => {
          const conv = convertCurrencyMap(cMap, baseCurr, fxRates, finViewDate);
          const hasMultiCat = Object.keys(cMap).filter(k => cMap[k] > 0).length > 1 || (Object.keys(cMap)[0] && Object.keys(cMap)[0] !== baseCurr);
          const displayMain = conv.ok ? formatCurrency(conv.total, baseCurr) : formatMultiCurrency(cMap, baseCurr);
          const origLabel = hasMultiCat && conv.ok ? `Original: ${formatMultiCurrency(cMap, baseCurr)}` : '';
          const spentForBudget = conv.ok ? conv.total : (cMap[baseCurr] || 0);
          const lim = Number(budgets[cat]) || 0;
          const pct = lim > 0 ? Math.min(100, Math.round((spentForBudget / lim) * 100)) : 0;
          const barCls = lim > 0 ? (spentForBudget > lim ? 'bg-rose-500' : (pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500')) : '';
          return `<div class="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 space-y-1.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <span class="font-semibold text-slate-800">${esc(cat)}</span>
                ${origLabel ? `<p class="text-[10px] text-slate-500 truncate">${esc(origLabel)} → Convertido (${esc(baseCurr)})</p>` : ''}
              </div>
              <span class="font-bold text-slate-900 tabular-nums money-val shrink-0">${displayMain}${lim > 0 ? ` <span class="text-slate-400 font-normal">/ ${formatCurrency(lim, baseCurr)}</span>` : ''}</span>
            </div>
            ${lim > 0 ? `<div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${barCls} rounded-full" style="width:${pct}%"></div></div>` : ''}
          </div>`;
        }).join('');

        // 6-month history chart (sem somar moedas diferentes sem cotação)
        const hCanvas = document.getElementById('fin-history-chart');
        if (hCanvas) {
          const hLabels = [], hInc = [], hExp = [];
          let anyUnconverted = false;
          for (let offset = 5; offset >= 0; offset--) {
            const dt = new Date(finViewDate.getFullYear(), finViewDate.getMonth() - offset, 1);
            const ymStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
            hLabels.push(dt.toLocaleDateString('pt-BR', { month: 'short' }));
            const mIncByCurr = {};
            const mExpByCurr = { ...fixByCurr };
            state.payments.filter(p => p.date && p.date.startsWith(ymStr)).forEach(p => {
              const comp = state.companies.find(x => x.id === p.companyId);
              const cur = normalizeCurrencyCode(comp ? comp.currency : baseCurr);
              mIncByCurr[cur] = (mIncByCurr[cur] || 0) + (Number(p.amount) || 0);
            });
            (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymStr)).forEach(t => {
              const cur = normalizeCurrencyCode(t.currency || baseCurr);
              const role = classifyFinancialTransaction(t, invEvMapCat);
              if (role === 'income' && !t.linkedPaymentId) mIncByCurr[cur] = (mIncByCurr[cur] || 0) + (Number(t.amount) || 0);
              else if (role === 'expense' || role === 'financial_fee') mExpByCurr[cur] = (mExpByCurr[cur] || 0) + (Number(t.amount) || 0);
            });
            const incConv = convertCurrencyMap(mIncByCurr, baseCurr, fxRates, dt);
            const expConv = convertCurrencyMap(mExpByCurr, baseCurr, fxRates, dt);
            if (!incConv.ok || !expConv.ok) anyUnconverted = true;
            hInc.push(Math.round(incConv.ok ? incConv.total : (mIncByCurr[baseCurr] || 0)));
            hExp.push(Math.round(expConv.ok ? expConv.total : (mExpByCurr[baseCurr] || 0)));
          }
          const hNotice = document.getElementById('fin-history-fx-notice');
          if (hNotice) {
            hNotice.textContent = anyUnconverted
              ? `Apenas ${baseCurr} (sem cotação para outras moedas)`
              : `Valores em ${baseCurr}`;
          }
          if (window._finHistoryChart) window._finHistoryChart.destroy();
          window._finHistoryChart = new Chart(hCanvas.getContext('2d'), {
            type: 'bar',
            data: {
              labels: hLabels,
              datasets: [
                { label: `Entradas (${baseCurr})`, data: hInc, backgroundColor: '#16A34A', borderRadius: 5 },
                { label: `Saídas (${baseCurr})`, data: hExp, backgroundColor: '#DC2626', borderRadius: 5 }
              ]
            },
            options: getChartThemeOptions({ scales: { y: { beginAtZero: true }, x: {} } })
          });
        }
      }

      function renderFinInvestments() {
        const fin = state.finance || { investments: [], fxRates: [] };
        const invs = fin.investments || [];
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        const port = computeInvestmentPortfolioSummary(fin, baseCurr, new Date());
        const displayInvs = port.assets;
        const invByCurr = {};
        const retByCurr = {};
        const typeMap = {};
        displayInvs.forEach(inv => {
          const cur = normalizeCurrencyCode(inv.currency || baseCurr);
          const amt = inv.currentValue === null ? null : (Number(inv.currentValue) || 0);
          const rate = inv.valuationMode === 'market' ? 0 : (Number(inv.rate) || 0);
          if (amt === null) return;
          invByCurr[cur] = (invByCurr[cur] || 0) + amt;
          if (rate > 0) retByCurr[cur] = (retByCurr[cur] || 0) + amt * (rate / 100);
          const label = `${inv.type} (${cur})`;
          typeMap[label] = (typeMap[label] || 0) + amt;
        });
        const invFx = convertCurrencyMap(invByCurr, baseCurr, fin.fxRates || []);
        const retFx = convertCurrencyMap(retByCurr, baseCurr, fin.fxRates || []);
        const invText = (Object.keys(invByCurr).length > 1 && invFx.ok) ? formatCurrency(invFx.total, baseCurr) : formatMultiCurrency(invByCurr, baseCurr);
        const retYrText = (Object.keys(retByCurr).length > 1 && retFx.ok) ? formatCurrency(retFx.total, baseCurr) : formatMultiCurrency(retByCurr, baseCurr);
        const retMoMap = {};
        Object.entries(retByCurr).forEach(([k, v]) => { retMoMap[k] = v / 12; });
        const retMoText = (Object.keys(retMoMap).length > 1 && retFx.ok) ? formatCurrency(retFx.total / 12, baseCurr) : formatMultiCurrency(retMoMap, baseCurr);

        document.getElementById('fin-inv-summary-cards').innerHTML = `
          <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2.5"><p class="text-[10px] text-indigo-700">Valor atual</p><p class="text-xs font-extrabold text-indigo-700 mt-0.5 tabular-nums money-val truncate">${invText}</p></div>
          <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5"><p class="text-[10px] text-emerald-700">Rend. / mês</p><p class="text-xs font-extrabold text-emerald-700 mt-0.5 tabular-nums money-val truncate">+${retMoText}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5"><p class="text-[10px] text-slate-500">Rend. / ano</p><p class="text-xs font-extrabold text-slate-900 mt-0.5 tabular-nums money-val truncate">+${retYrText}</p></div>
        `;

        const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
        const convertedTypeMap = {};
        let invChartOk = true;
        const missingInvCurrs = new Set();
        displayInvs.forEach(inv => {
          const cur = normalizeCurrencyCode(inv.currency || baseCurr);
          const amt = inv.currentValue === null ? null : (Number(inv.currentValue) || 0);
          if (amt === null) return;
          if (cur === baseCurr) {
            convertedTypeMap[inv.type] = (convertedTypeMap[inv.type] || 0) + amt;
          } else {
            const fx = findFxRate(cur, baseCurr, fxRates);
            if (fx) {
              convertedTypeMap[inv.type] = (convertedTypeMap[inv.type] || 0) + (amt * fx.rate);
            } else {
              invChartOk = false;
              missingInvCurrs.add(cur);
            }
          }
        });
        const invNotice = document.getElementById('fin-inv-fx-notice');
        if (invNotice) {
          if (!invChartOk) {
            invNotice.className = 'text-[11px] rounded-xl px-3 py-2 border bg-amber-50 border-amber-200 text-amber-800';
            invNotice.textContent = `Gráfico exibindo apenas ${baseCurr}. Cadastre cotação para ${[...missingInvCurrs].join(', ')} para consolidar a alocação.`;
            invNotice.classList.remove('hidden');
          } else if (Object.keys(invByCurr).some(c => c !== baseCurr)) {
            invNotice.className = 'text-[11px] rounded-xl px-3 py-2 border bg-indigo-50 border-indigo-200 text-indigo-800';
            invNotice.textContent = `Alocação convertida para ${baseCurr} com base nas cotações cadastradas.`;
            invNotice.classList.remove('hidden');
          } else if (port.assets.some(a => a.valuationMode === 'market' && (a.currentValue === null || a.quoteStatus === 'stale'))) {
            invNotice.className = 'text-[11px] rounded-xl px-3 py-2 border bg-amber-50 border-amber-200 text-amber-800';
            invNotice.textContent = 'Há ativos sem cotação válida ou com cotação desatualizada. Eles não devem ser interpretados como valores de mercado atuais.';
            invNotice.classList.remove('hidden');
          } else {
            invNotice.classList.add('hidden');
          }
        }
        const labels = Object.keys(convertedTypeMap);
        const values = Object.values(convertedTypeMap);
        const colors = ['#8B5CF6', '#3B82F6', '#16A34A', '#F59E0B', '#06B6D4', '#64748B'];
        const ctx = document.getElementById('fin-investment-chart').getContext('2d');
        if (finInvestmentChartInstance) finInvestmentChartInstance.destroy();
        finInvestmentChartInstance = new Chart(ctx, {
          type: 'doughnut',
          data: { labels: labels.length ? labels : ['Sem ativos'], datasets: [{ data: values.length ? values : [1], backgroundColor: labels.length ? colors : ['#D8E0EA'] }] },
          options: getChartThemeOptions()
        });

        const portSumEl = document.getElementById('fin-inv-portfolio-summary');
        if (portSumEl) {
          portSumEl.innerHTML = Object.entries(port.totalsByCurr).map(([cur, t]) => `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 col-span-2 space-y-1">
              <div class="flex items-center justify-between">
                <span class="font-bold text-slate-800">Carteira ${esc(cur)}</span>
                <span class="font-extrabold text-indigo-700 money-val">${formatCurrency(t.current, cur)}</span>
              </div>
              <div class="grid grid-cols-3 gap-1 text-[10px] text-slate-600">
                <span>Compras/aportes: <strong class="money-val">${formatCurrency(t.invested, cur)}</strong></span>
                <span>Vendas/resgates: <strong class="money-val">${formatCurrency(t.redeemed, cur)}</strong></span>
                <span>Proventos: <strong class="money-val text-emerald-700">${formatCurrency(t.yields, cur)}</strong></span>
              </div>
              ${t.unpricedCount ? `<p class="text-[10px] text-amber-700">${t.unpricedCount} ativo(s) sem cotação válida; não incluídos no valor atual.</p>` : ''}
              ${t.staleQuoteCount ? `<p class="text-[10px] text-amber-700">${t.staleQuoteCount} cotação(ões) sinalizada(s) como desatualizada(s).</p>` : ''}
            </div>
          `).join('');
        }
        const archInvCount = port.assets.filter(a => a.archived).length;
        const btnArchInvToggle = document.getElementById('btn-toggle-archived-investments');
        if (btnArchInvToggle) {
          btnArchInvToggle.classList.toggle('hidden', archInvCount === 0);
          btnArchInvToggle.textContent = showArchivedInvestments ? 'Ocultar arquivados' : `Arquivados (${archInvCount})`;
        }
        const visibleInvs = showArchivedInvestments ? port.assets : port.assets.filter(a => !a.archived);
        document.getElementById('fin-investments-list').innerHTML = visibleInvs.length === 0
          ? '<p class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">Nenhum investimento ativo.</p>'
          : visibleInvs.map(inv => {
              const cur = inv.currency;
              const invalidOperationCount = inv.marketPosition && Array.isArray(inv.marketPosition.invalidOperations)
                ? inv.marketPosition.invalidOperations.length : 0;
              const quoteStatusLabel = invalidOperationCount
                ? 'revisar operações'
                : inv.quoteStatus === 'available' ? 'disponível' : inv.quoteStatus === 'stale' ? 'desatualizada' : inv.quoteStatus === 'manual' ? 'manual' : 'indisponível';
              return `<div class="bg-white border border-slate-200 ${inv.archived ? 'opacity-65' : ''} rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900 text-sm truncate">${esc(inv.name)}${inv.archived ? ' <span class="text-[10px] font-semibold text-slate-400">(Arquivado)</span>' : ''}</p>
                  <p class="text-[11px] text-slate-500">${esc(inv.type)} · ${inv.valuationMode === 'market' ? `Ticker: ${esc(inv.ticker || '—')}${inv.exchange ? ` · ${esc(inv.exchange)}` : ''} · Qtd.: ${(invalidOperationCount ? '—' : esc(inv.marketPosition ? inv.marketPosition.quantity : 0))} · PM: ${inv.marketPosition && inv.marketPosition.averageCost !== null ? formatCurrency(inv.marketPosition.averageCost, cur) : '—'}` : `${esc(inv.rate)}% a.a. · Rentab.: ${inv.profitabilityPct === null ? '—' : `<strong class="${inv.profitabilityPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}">${esc(Number(inv.profitabilityPct).toFixed(1))}%</strong>`}`}</p>
                  <p class="text-[10px] text-slate-400">${inv.valuationMode === 'market' ? `Cotação: ${inv.marketPosition && inv.marketPosition.quotePrice !== null ? formatCurrency(inv.marketPosition.quotePrice, cur) : 'indisponível'} · ${esc(quoteStatusLabel)}${inv.quoteObservedAt ? ` · ${esc(inv.quoteObservedAt)}` : ''}` : `Aporte: ${formatCurrency(inv.investedCapital, cur)} · Rend.: ${formatCurrency(inv.yieldsReceived, cur)}${inv.lastValuationDate ? ` · Aval.: ${esc(inv.lastValuationDate)}` : ''}`}</p>
                   ${invalidOperationCount ? `<p class="text-[10px] text-amber-700 font-semibold">⚠ ${invalidOperationCount} operação(ões) inválida(s). Posição e rentabilidade ocultadas até a revisão do histórico.</p>` : ''}
                  <div class="flex items-center gap-3 mt-1">
                    ${inv.archived || inv.valuationMode === 'market' ? '' : `<button type="button" data-add-inv-deposit="${esc(inv.id)}" class="text-[11px] font-semibold text-indigo-600 hover:underline">+ Novo aporte</button>`}
                    ${inv.valuationMode === 'market' ? '' : `<button type="button" data-open-inv-val="${esc(inv.id)}" class="text-[11px] font-semibold text-emerald-600 hover:underline">Atualizar valor</button>`}
                    ${inv.valuationMode === 'market' && !inv.archived ? `<button type="button" data-add-market-operation="${esc(inv.id)}" class="text-[11px] font-semibold text-indigo-600 hover:underline">+ Registrar compra/venda</button>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="font-bold text-slate-900 text-sm tabular-nums money-val">${inv.currentValue === null ? '—' : formatCurrency(inv.currentValue, cur)}</span>
                  ${inv.archived
                    ? `<button type="button" data-unarchive-inv="${esc(inv.id)}" title="Reativar investimento" aria-label="Reativar investimento" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation text-indigo-600 hover:bg-indigo-50 active:bg-indigo-100 rounded-xl"><i data-lucide="rotate-ccw" class="w-5 h-5 pointer-events-none"></i></button>`
                    : `<button type="button" data-archive-inv="${esc(inv.id)}" title="Arquivar investimento" aria-label="Arquivar investimento" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation text-slate-500 hover:bg-slate-100 active:bg-slate-200 rounded-xl"><i data-lucide="archive" class="w-5 h-5 pointer-events-none"></i></button>`}
                  <button type="button" data-del-inv="${esc(inv.id)}" title="Mover para lixeira" aria-label="Mover investimento para lixeira" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation text-rose-500 hover:bg-rose-50 active:bg-rose-100 rounded-xl"><i data-lucide="trash-2" class="w-5 h-5 pointer-events-none"></i></button>
                </div>
              </div>`;
            }).join('');
        // Patrimônio Líquido Atual vs Projeção Patrimonial (sem dupla contagem)
        const nw = computeNetWorthSummary(fin, baseCurr, new Date());
        const multiNw = Object.keys(nw.netWorthByCurr).filter(k => Math.abs(nw.netWorthByCurr[k]) > 0.0001).length > 1;
        document.getElementById('fin-net-worth-total').textContent = (multiNw && nw.netWorthFx.ok)
          ? formatCurrency(nw.netWorthFx.total, baseCurr)
          : formatMultiCurrency(nw.netWorthByCurr, baseCurr);
        document.getElementById('fin-net-worth-badge').textContent = (multiNw
          ? (nw.netWorthFx.ok ? `Atual (${baseCurr})${nw.netWorthFx.hasStaleRates ? ' · ⚠ câmbio >30d' : ''}` : 'Moedas separadas')
          : `Atual (${baseCurr})`) + (nw.unpricedMarketInvestments ? ` · ⚠ ${nw.unpricedMarketInvestments} ativo(s) sem cotação` : '') + (nw.staleMarketInvestments ? ` · ⚠ ${nw.staleMarketInvestments} cotação(ões) antigas` : '');
        const projText = (Object.keys(nw.projectedNetWorthByCurr).length > 1 && nw.projectedNetWorthFx.ok)
          ? formatCurrency(nw.projectedNetWorthFx.total, baseCurr)
          : formatMultiCurrency(nw.projectedNetWorthByCurr, baseCurr);
        document.getElementById('fin-net-worth-breakdown').innerHTML = `
          <div>Contas hoje: <strong class="money-val">${formatMultiCurrency(nw.currentAccountsByCurr, baseCurr)}</strong></div>
          <div>Invest.: <strong class="money-val">${formatMultiCurrency(nw.investmentsByCurr, baseCurr)}</strong></div>
          <div>Outros ativos: <strong class="money-val">${formatMultiCurrency(nw.otherAssetsByCurr, baseCurr)}</strong></div>
          <div class="text-rose-600">Dívidas + Cartões: <strong class="money-val">-${formatMultiCurrency((() => {
            const d = {};
            new Set([...Object.keys(nw.debtsByCurr), ...Object.keys(nw.cardUnpaidByCurr)]).forEach(c => { d[c] = (nw.debtsByCurr[c] || 0) + (nw.cardUnpaidByCurr[c] || 0); });
            return d;
          })(), baseCurr)}</strong></div>
          <div>Parcelas futuras: <strong class="money-val">${formatMultiCurrency(nw.futureInstallmentsByCurr, baseCurr)}</strong></div>
          <div>Projeção pat.: <strong class="money-val text-indigo-800">${projText}</strong></div>
        `;

        const otherAssets = fin.otherAssets || [];
        document.getElementById('fin-other-assets-list').innerHTML = otherAssets.length === 0
          ? '<p class="text-[11px] text-slate-400">Nenhum outro ativo cadastrado.</p>'
          : otherAssets.map(o => `
              <div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                <span><strong>${esc(o.name)}</strong> · ${esc(normalizeCurrencyCode(o.currency || baseCurr))}</span>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-slate-800 tabular-nums money-val">${formatCurrency(o.value, o.currency || baseCurr)}</span>
                  <button type="button" data-del-oa="${esc(o.id)}" class="text-rose-500 p-0.5"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
            `).join('');

        const debts = fin.debts || [];
        document.getElementById('fin-debts-list').innerHTML = debts.length === 0
          ? '<p class="text-[11px] text-slate-400">Nenhuma dívida cadastrada.</p>'
          : debts.map(d => `
              <div class="bg-rose-50/60 border border-rose-200 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <p class="font-bold text-slate-900">${esc(d.name)} · ${esc(normalizeCurrencyCode(d.currency || baseCurr))}</p>
                  <p class="text-[10px] text-slate-500">${d.installmentAmount ? `Parcela: ${formatCurrency(d.installmentAmount, d.currency || baseCurr)}` : ''}${d.dueDay ? ` · Venc. dia ${esc(d.dueDay)}` : ''}</p>
                </div>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-rose-700 tabular-nums money-val">${formatCurrency(d.remainingAmount, d.currency || baseCurr)}</span>
                  <button type="button" data-del-debt="${esc(d.id)}" class="text-rose-500 p-0.5"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
            `).join('');

        if (typeof renderFinEvolution === 'function') renderFinEvolution();
        lucide.createIcons();
      }

      const marketModeEl = document.getElementById('inv-valuation-mode');
      const marketFieldsEl = document.getElementById('inv-market-fields');
      const manualFieldsEl = document.getElementById('inv-manual-fields');
      function syncInvestmentModeFields() {
        const market = marketModeEl && marketModeEl.value === 'market';
        if (marketFieldsEl) marketFieldsEl.classList.toggle('hidden', !market);
        if (manualFieldsEl) manualFieldsEl.classList.toggle('hidden', !!market);
        const ticker = document.getElementById('inv-ticker');
        if (ticker) ticker.required = !!market;
        const manualAmount = document.getElementById('inv-manual-amount');
        const manualRate = document.getElementById('inv-manual-rate');
        const amountInput = document.getElementById('inv-amount');
        if (manualRate) manualRate.classList.toggle('hidden', !!market);
        if (manualAmount) manualAmount.classList.toggle('hidden', !!market);
        if (amountInput) amountInput.required = !market;
      }
      if (marketModeEl) marketModeEl.addEventListener('change', syncInvestmentModeFields);

      document.getElementById('btn-open-add-investment').addEventListener('click', () => {
        const baseCurr = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        document.getElementById('inv-name').value = '';
        document.getElementById('inv-currency').value = baseCurr;
        document.getElementById('inv-amount').value = '';
        document.getElementById('inv-rate').value = '6';
        if (marketModeEl) marketModeEl.value = 'manual';
        document.getElementById('inv-ticker').value = '';
        document.getElementById('inv-exchange').value = 'B3';
        syncInvestmentModeFields();
        document.getElementById('modal-investment').classList.remove('hidden');
      });

      document.getElementById('form-investment').addEventListener('submit', (e) => {
        e.preventDefault();
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.investments)) st.finance.investments = [];
          const newInv = {
            id: `inv_${Date.now()}`,
            name: document.getElementById('inv-name').value.trim(),
            type: document.getElementById('inv-type').value,
            currency: normalizeCurrencyCode(document.getElementById('inv-currency').value),
            rate: Number(document.getElementById('inv-rate').value) || 0,
            amount: Number(document.getElementById('inv-amount').value) || 0,
            currentValue: marketModeEl && marketModeEl.value === 'market' ? 0 : (Number(document.getElementById('inv-amount').value) || 0),
            investedCapital: marketModeEl && marketModeEl.value === 'market' ? 0 : (Number(document.getElementById('inv-amount').value) || 0),
            valuationMode: marketModeEl && marketModeEl.value === 'market' ? 'market' : 'manual',
            ticker: marketModeEl && marketModeEl.value === 'market' ? document.getElementById('inv-ticker').value.trim().toUpperCase() : null,
            exchange: marketModeEl && marketModeEl.value === 'market' ? document.getElementById('inv-exchange').value : null,
            quoteCurrency: normalizeCurrencyCode(document.getElementById('inv-currency').value),
            costBasisComplete: true,
            redeemedCapital: 0,
            yieldsReceived: 0,
            yieldsDistributed: 0,
            yieldsReinvested: 0,
            archived: false,
            valuations: []
          };
          if (newInv.valuationMode === 'market' && !newInv.ticker) return false;
          st.finance.investments.push(newInv);
          logFinHistory('create_investment', `Investimento criado: ${newInv.name}`, null, {
            origin: 'Investimentos',
            type: 'create',
            entityType: 'investment',
            entityId: newInv.id,
            newValue: newInv.currentValue,
            amount: newInv.currentValue,
            currency: newInv.currency,
            refId: newInv.id
          });
        });
        if (!ok) return;
        closeModal('modal-investment');
        renderFinInvestments();
        renderFinanceHub();
        showToast('Investimento adicionado!', 'success');
      });

      function moveToFinTrash(entityType, label, item, extra = null) {
        if (!state.finance) state.finance = getDefaultState().finance;
        if (!Array.isArray(state.finance.trash)) state.finance.trash = [];
        state.finance.trash.unshift({
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          deletedAt: new Date().toISOString(),
          entityType,
          label,
          item: JSON.parse(JSON.stringify(item)),
          extra: extra ? JSON.parse(JSON.stringify(extra)) : null
        });
        logFinHistory('move_to_trash', `Movido para lixeira: ${label}`, item, {
          origin: 'Lixeira',
          type: 'archive',
          entityType,
          entityId: item.id,
          refId: item.id
        });
      }

      document.addEventListener('click', (e) => {
        const addMarketOp = e.target.closest('[data-add-market-operation]');
        if (addMarketOp) {
          const inv = (state.finance.investments || []).find(x => x.id === addMarketOp.dataset.addMarketOperation);
          if (!inv || inv.valuationMode !== 'market') return;
          const form = document.getElementById('form-market-investment-operation');
          const operationModal = document.getElementById('modal-market-investment-operation');
          if (!form || !operationModal) {
            showToast('O formulário de operações não está disponível nesta versão. Atualize o aplicativo e tente novamente.', 'error');
            return;
          }
          form.dataset.investmentId = inv.id;
          document.getElementById('market-op-title').textContent = `Operação · ${inv.name}`;
          document.getElementById('market-op-date').value = new Date().toISOString().slice(0, 10);
          document.getElementById('market-op-side').value = 'buy';
          ['market-op-quantity','market-op-price','market-op-fees','market-op-taxes'].forEach(id => { document.getElementById(id).value = id === 'market-op-fees' || id === 'market-op-taxes' ? '0' : ''; });
          document.getElementById('modal-market-investment-operation').classList.remove('hidden');
          return;
        }
      });

      const marketOperationForm = document.getElementById('form-market-investment-operation');
      if (marketOperationForm) marketOperationForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const investmentId = form.dataset.investmentId;
        const inv = (state.finance.investments || []).find(x => x.id === investmentId);
        if (!inv || inv.valuationMode !== 'market') return;
        const existingOps = (state.finance.investmentOperations || []).filter(op => op.investmentId === inv.id);
        const currentPosition = computeMarketInvestmentPosition(inv, existingOps, null);
        const operation = {
          id: `iop_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          investmentId: inv.id,
          side: document.getElementById('market-op-side').value,
          tradeDate: document.getElementById('market-op-date').value,
          quantity: Number(document.getElementById('market-op-quantity').value),
          unitPrice: Number(document.getElementById('market-op-price').value),
          fees: Number(document.getElementById('market-op-fees').value || 0),
          taxes: Number(document.getElementById('market-op-taxes').value || 0),
          currency: normalizeCurrencyCode(inv.quoteCurrency || inv.currency),
          status: 'confirmed',
          createdAt: new Date().toISOString()
        };
        const validation = validateMarketInvestmentOperation(operation, inv, currentPosition.quantity || 0);
        if (!validation.ok) {
          showToast(validation.reason, 'error');
          return;
        }
        const ok = safeAtomicFinUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.investmentOperations)) st.finance.investmentOperations = [];
          if (st.finance.investmentOperations.some(op => op.id === operation.id)) return false;
          const latest = computeMarketInvestmentPosition(inv, st.finance.investmentOperations, null);
          const recheck = validateMarketInvestmentOperation(operation, inv, latest.quantity || 0);
          if (!recheck.ok) return false;
          st.finance.investmentOperations.push(operation);
          logFinHistory('market_investment_operation', `${operation.side === 'buy' ? 'Compra' : 'Venda'} registrada: ${inv.name}`, null, {
            origin: 'Carteira de investimentos',
            type: operation.side,
            entityType: 'investmentOperation',
            entityId: operation.id,
            refId: inv.id,
            amount: operation.quantity * operation.unitPrice,
            currency: operation.currency,
            date: operation.tradeDate
          });
        });
        if (!ok) {
          showToast('Não foi possível salvar. Verifique se a posição mudou e tente novamente.', 'error');
          return;
        }
        closeModal('modal-market-investment-operation');
        renderFinInvestments();
        renderFinanceHub();
        showToast('Operação registrada no histórico.', 'success');
      });

      document.addEventListener('click', (e) => {
        const delInv = e.target.closest('[data-del-inv]');
        if (delInv) {
          const inv = (state.finance.investments || []).find(x => x.id === delInv.dataset.delInv);
          if (!inv) return;
          openConfirm('Mover investimento para lixeira', `Deseja mover "${inv.name}" para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              const linkedEvents = (st.finance.investmentEvents || []).filter(ev => ev.investmentId === inv.id);
              const linkedOperations = (st.finance.investmentOperations || []).filter(op => op.investmentId === inv.id);
              const linkedQuotes = (st.finance.investmentQuotes || []).filter(quote => quote.investmentId === inv.id);
              const linkedCorporateActions = (st.finance.investmentCorporateActions || []).filter(action => action.investmentId === inv.id);
              moveToFinTrash('investment', inv.name, inv, {
                version: 2,
                investmentEvents: linkedEvents,
                investmentOperations: linkedOperations,
                investmentQuotes: linkedQuotes,
                investmentCorporateActions: linkedCorporateActions
              });
              st.finance.investments = (st.finance.investments || []).filter(x => x.id !== inv.id);
              st.finance.investmentEvents = (st.finance.investmentEvents || []).filter(ev => ev.investmentId !== inv.id);
              st.finance.investmentOperations = (st.finance.investmentOperations || []).filter(op => op.investmentId !== inv.id);
              st.finance.investmentQuotes = (st.finance.investmentQuotes || []).filter(quote => quote.investmentId !== inv.id);
              st.finance.investmentCorporateActions = (st.finance.investmentCorporateActions || []).filter(action => action.investmentId !== inv.id);
            });
            if (!ok) return;
            renderFinInvestments(); renderFinanceHub();
            showToast('Investimento movido para a lixeira.', 'info');
          });
          return;
        }
        const archInv = e.target.closest('[data-archive-inv]');
        if (archInv) {
          const inv = (state.finance.investments || []).find(x => x.id === archInv.dataset.archiveInv);
          if (!inv) return;
          openConfirm('Arquivar investimento', `Deseja arquivar "${inv.name}"? O histórico de aportes e avaliações será preservado e você poderá reativar quando quiser.`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              const t = (st.finance.investments || []).find(x => x.id === inv.id);
              if (!t) return false;
              t.archived = true;
              logFinHistory('archive_investment', `Investimento arquivado: ${t.name}`, t, {
                origin: 'Investimentos',
                type: 'archive',
                entityType: 'investment',
                entityId: t.id,
                refId: t.id
              });
            });
            if (!ok) return;
            renderFinInvestments(); renderFinanceHub();
            showToast('Investimento arquivado com histórico preservado.', 'info');
          });
          return;
        }
        const unarchInv = e.target.closest('[data-unarchive-inv]');
        if (unarchInv) {
          const inv = (state.finance.investments || []).find(x => x.id === unarchInv.dataset.unarchiveInv);
          if (!inv) return;
          const ok = safeAtomicFinUpdate((st) => {
            const t = (st.finance.investments || []).find(x => x.id === inv.id);
            if (!t) return false;
            t.archived = false;
            logFinHistory('unarchive_investment', `Investimento reativado: ${t.name}`, t, {
              origin: 'Investimentos',
              type: 'restore',
              entityType: 'investment',
              entityId: t.id,
              refId: t.id
            });
          });
          if (!ok) return;
          renderFinInvestments(); renderFinanceHub();
          showToast('Investimento reativado!', 'success');
          return;
        }
        const depInv = e.target.closest('[data-add-inv-deposit]');
        if (depInv) {
          const inv = (state.finance.investments || []).find(x => x.id === depInv.dataset.addInvDeposit);
          if (inv && typeof openInvEventModal === 'function') {
            openInvEventModal(inv.id, 'aporte');
          }
        }
      });

      function renderFinGoals() {
        const goals = (state.finance && state.finance.goals) ? state.finance.goals : [];
        const baseCurr = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        document.getElementById('fin-goals-list').innerHTML = goals.length === 0
          ? '<p class="text-center py-6 text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-200">Nenhuma meta cadastrada.</p>'
          : goals.map(g => {
              const gCurr = normalizeCurrencyCode(g.currency || baseCurr);
              const pct = Math.min(100, Math.round(((Number(g.saved) || 0) / Math.max(1, Number(g.target))) * 100));
              const deps = Array.isArray(g.deposits) ? [...g.deposits].sort((a, b) => (b.date || '').localeCompare(a.date || '')) : [];
              const depsHtml = deps.length === 0
                ? '<p class="text-[11px] text-slate-400">Nenhum depósito registrado ainda.</p>'
                : deps.map(d => `
                    <div class="flex items-center justify-between text-[11px] py-1 border-b border-slate-100 last:border-0">
                      <div class="min-w-0">
                        <span class="font-semibold text-slate-700">${d.date ? new Date(d.date + 'T12:00:00').toLocaleDateString('pt-BR') : '--'}</span>
                        ${d.note ? `<span class="text-slate-400"> · ${esc(d.note)}</span>` : ''}
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        <span class="font-bold text-emerald-600 tabular-nums">+${formatCurrency(d.amount, gCurr)}</span>
                        <button type="button" data-del-goal-dep="${esc(`${g.id}:${d.id}`)}" class="text-slate-400 hover:text-rose-600 p-0.5" title="Remover depósito"><i data-lucide="x" class="w-3 h-3"></i></button>
                      </div>
                    </div>
                  `).join('');
              const planHtml = computeGoalPlanHtml(g, gCurr);
              return `<div class="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-bold text-slate-900 text-sm truncate">${esc(g.name)}</p>
                  <div class="flex items-center gap-1 shrink-0">
                    <button type="button" data-edit-goal="${esc(g.id)}" title="Editar meta" class="text-slate-400 hover:text-indigo-600 p-1"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button type="button" data-del-goal="${esc(g.id)}" title="Excluir meta" class="text-rose-500 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </div>
                </div>
                <div class="flex justify-between text-xs text-slate-500">
                  <span>${formatCurrency(g.saved, gCurr)} / ${formatCurrency(g.target, gCurr)}</span>
                  <span class="font-bold text-indigo-600">${pct}%</span>
                </div>
                <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div class="h-full bg-indigo-600 rounded-full accent-bg" style="width:${pct}%"></div>
                </div>
                ${planHtml}
                <div class="flex items-center justify-between pt-1">
                  <button type="button" data-open-goal-deposit="${esc(g.id)}" class="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition">+ Guardar valor</button>
                  <span class="text-[11px] text-slate-400">${deps.length} lançamento(s)</span>
                </div>
                <div class="pt-2 border-t border-slate-100 space-y-0.5">${depsHtml}</div>
              </div>`;
            }).join('');
        lucide.createIcons();
      }

      document.getElementById('btn-nav-ponto').addEventListener('click', closeFinanceHubToPonto);
      document.getElementById('btn-nav-financas').addEventListener('click', openFinanceHub);
      document.getElementById('btn-fin-nav-ponto').addEventListener('click', closeFinanceHubToPonto);
      document.getElementById('btn-fin-nav-financas').addEventListener('click', openFinanceHub);
      document.getElementById('drawer-go-financas').addEventListener('click', () => { closeDrawer(); openFinanceHub(); });

      // A navegação das áreas financeiras é delegada globalmente em app.js.
      // Isso mantém os cartões funcionais mesmo após a substituição dos ícones Lucide.
      document.getElementById('btn-fin-prev-month').addEventListener('click', () => { finViewDate = new Date(finViewDate.getFullYear(), finViewDate.getMonth() - 1, 1); renderFinanceHub(); });
      document.getElementById('btn-fin-next-month').addEventListener('click', () => { finViewDate = new Date(finViewDate.getFullYear(), finViewDate.getMonth() + 1, 1); renderFinanceHub(); });
      document.getElementById('fin-ponto-source').addEventListener('change', renderFinanceHub);

      function ensureFinCategories() {
        if (!state.finance) state.finance = { accounts: [], transactions: [], investments: [], goals: [] };
        if (!state.finance.categories) {
          state.finance.categories = {
            expense: ['Alimentação', 'Moradia', 'Transporte', 'Saúde', 'Lazer', 'Outros'],
            income: ['Salário / Hora', 'Bico / Extra', 'Venda', 'Reembolso', 'Outros']
          };
        }
        if (!Array.isArray(state.finance.categories.expense)) state.finance.categories.expense = ['Alimentação', 'Moradia', 'Transporte', 'Saúde', 'Lazer', 'Outros'];
        if (!Array.isArray(state.finance.categories.income)) state.finance.categories.income = ['Salário / Hora', 'Bico / Extra', 'Venda', 'Reembolso', 'Outros'];
        if (!state.finance.budgets) state.finance.budgets = {};
        return state.finance.categories;
      }

      function populateTxCategoryOptions() {
        const cats = ensureFinCategories();
        const type = document.getElementById('tx-type').value;
        const isTr = type === 'transfer';
        document.getElementById('tx-cat-wrap').classList.toggle('hidden', isTr);
        document.getElementById('tx-inst-wrap').classList.toggle('hidden', isTr);
        document.getElementById('tx-to-account-wrap').classList.toggle('hidden', !isTr);
        document.getElementById('tx-account-label').textContent = isTr ? 'Conta origem' : 'Conta';
        if (!isTr) {
          const list = type === 'income' ? cats.income : cats.expense;
          const sel = document.getElementById('tx-category');
          const prev = sel.value;
          sel.innerHTML = list.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
          if (list.includes(prev)) sel.value = prev;
        }
      }

      document.getElementById('tx-type').addEventListener('change', populateTxCategoryOptions);
      document.getElementById('btn-tx-toggle-new-cat').addEventListener('click', () => {
        document.getElementById('tx-new-cat-box').classList.toggle('hidden');
        document.getElementById('tx-new-cat-input').focus();
      });
      document.getElementById('btn-tx-save-new-cat').addEventListener('click', () => {
        const inp = document.getElementById('tx-new-cat-input');
        const name = inp.value.trim();
        if (!name) return;
        const type = document.getElementById('tx-type').value === 'income' ? 'income' : 'expense';
        const ok = safeAtomicFinUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!st.finance.categories) st.finance.categories = { expense: ['Alimentação', 'Moradia', 'Transporte', 'Saúde', 'Lazer', 'Outros'], income: ['Salário / Hora', 'Bico / Extra', 'Venda', 'Reembolso', 'Outros'] };
          if (!Array.isArray(st.finance.categories[type])) st.finance.categories[type] = [];
          if (!st.finance.categories[type].includes(name)) st.finance.categories[type].push(name);
        });
        if (!ok) return;
        populateTxCategoryOptions();
        document.getElementById('tx-category').value = name;
        inp.value = '';
        document.getElementById('tx-new-cat-box').classList.add('hidden');
        document.getElementById('tx-currency').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        showToast('Categoria adicionada!', 'success');
      });

      document.getElementById('btn-add-transaction-top').addEventListener('click', () => {
        document.getElementById('tx-date').value = toLocalDateStr();
        document.getElementById('tx-desc').value = '';
        document.getElementById('tx-amount').value = '';
        document.getElementById('tx-installments').value = '1';
        document.getElementById('tx-new-cat-box').classList.add('hidden');
        document.getElementById('tx-currency').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        const accsHtml = ((state.finance && state.finance.accounts) || []).filter(a => !a.archived).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
        document.getElementById('tx-account').innerHTML = accsHtml;
        document.getElementById('tx-to-account').innerHTML = accsHtml;
        populateTxCategoryOptions();
        document.getElementById('modal-transaction').classList.remove('hidden');
      });

      document.getElementById('form-transaction').addEventListener('submit', (e) => {
        e.preventDefault();
        ensureFinCategories();
        const type = document.getElementById('tx-type').value;
        const accId = document.getElementById('tx-account').value;
        const toAccId = document.getElementById('tx-to-account').value;
        const fromAcc = (state.finance.accounts || []).find(a => a.id === accId);
        const toAcc = (state.finance.accounts || []).find(a => a.id === toAccId);
        if (type === 'transfer' && (!fromAcc || !toAcc || fromAcc.archived || toAcc.archived)) {
          showToast('Selecione duas contas ativas para transferir.', 'error');
          return;
        }
        if (type === 'transfer' && accId === toAccId) {
          showToast('Escolha contas diferentes para transferir.', 'error');
          return;
        }
        const fromCurr = normalizeCurrencyCode(fromAcc ? fromAcc.currency : document.getElementById('tx-currency').value);
        const toCurr = normalizeCurrencyCode(toAcc ? toAcc.currency : fromCurr);
        const isCrossCurr = type === 'transfer' && fromAcc && toAcc && fromCurr !== toCurr;
        let totalAmt = Number(document.getElementById('tx-amount').value) || 0;
        if (type === 'transfer') {
          try {
            totalAmt = splitMoneyIntoInstallments(totalAmt, 1, fromCurr)[0];
          } catch (error) {
            showToast(error && error.message ? error.message : 'Informe um valor de origem positivo e válido.', 'error');
            return;
          }
        }
        let toAmt = totalAmt;
        let fxMeta = {};
        if (isCrossCurr) {
          toAmt = Number(document.getElementById('tx-to-amount').value);
          if (!Number.isFinite(toAmt) || !(toAmt > 0)) {
            showToast(`Informe um valor creditado positivo e válido em ${toCurr}.`, 'error');
            return;
          }
          try {
            toAmt = splitMoneyIntoInstallments(toAmt, 1, toCurr)[0];
          } catch (error) {
            showToast(error && error.message ? error.message : 'O valor de destino não é válido para a moeda selecionada.', 'error');
            return;
          }
          const fxCheck = findFxRate(fromCurr, toCurr, (state.finance && state.finance.fxRates) || []);
          const staleWrap = document.getElementById('tx-fx-stale-wrap');
          if (fxCheck && fxCheck.stale && staleWrap && !staleWrap.classList.contains('hidden')) {
            if (!document.getElementById('tx-fx-confirm-stale').checked) {
              showToast('Confirme o uso da cotação desatualizada (>30d).', 'error');
              return;
            }
          }
          const feeInput = Number(document.getElementById('tx-fx-fee').value) || 0;
          if (!Number.isFinite(feeInput) || feeInput < 0) {
            showToast('A tarifa deve ser um valor finito e não negativo.', 'error');
            return;
          }
          let fee = 0;
          if (feeInput > 0) {
            try {
              fee = splitMoneyIntoInstallments(feeInput, 1, fromCurr)[0];
            } catch (error) {
              showToast(error && error.message ? error.message : 'A tarifa não é válida para a moeda de origem.', 'error');
              return;
            }
          }
          const fxSrc = document.getElementById('tx-fx-source').value.trim() || (fxCheck ? fxCheck.source : 'Manual');
          fxMeta = {
            fxRateUsed: totalAmt > 0 ? Number((toAmt / totalAmt).toFixed(6)) : (fxCheck ? fxCheck.rate : null),
            fxDate: fxCheck ? fxCheck.date : toLocalDateStr(),
            fxSource: fxSrc,
            fxFee: fee,
            effectiveRate: (totalAmt + fee) > 0 ? Number((toAmt / (totalAmt + fee)).toFixed(6)) : null
          };
        }
        const nInst = type === 'transfer' ? 1 : Number(document.getElementById('tx-installments').value);
        const baseDateStr = document.getElementById('tx-date').value || toLocalDateStr();
        const perInst = totalAmt / nInst;
        const descBase = document.getElementById('tx-desc').value.trim();

        const txCat = type === 'transfer' ? 'Transferência' : document.getElementById('tx-category').value;
        const txCurrVal = type === 'transfer' ? fromCurr : normalizeCurrencyCode(document.getElementById('tx-currency').value);
        let installmentAmounts = null;
        if (type !== 'transfer') {
          try {
            installmentAmounts = splitMoneyIntoInstallments(totalAmt, nInst, txCurrVal);
          } catch (error) {
            showToast(error && error.message ? error.message : 'Revise o valor e a quantidade de parcelas.', 'error');
            return;
          }
        }
        const ok = atomicStateUpdate((st) => {
          for (let i = 0; i < nInst; i++) {
            const instDateStr = addMonthsToLocalDateStr(baseDateStr, i);
            const txId = `tx_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`;
            st.finance.transactions.push({
              id: txId,
              type,
              date: instDateStr,
              desc: nInst > 1 ? `${descBase} (${i + 1}/${nInst})` : descBase,
              isInstallment: nInst > 1,
              installmentsTotal: nInst,
              installmentIndex: i + 1,
              amount: type === 'transfer' ? Number(perInst.toFixed(2)) : installmentAmounts[i],
              toAmount: isCrossCurr ? Number(toAmt.toFixed(2)) : undefined,
              toCurrency: isCrossCurr ? toCurr : undefined,
              ...fxMeta,
              category: txCat,
              currency: txCurrVal,
              accountId: accId,
              toAccountId: type === 'transfer' ? toAccId : ''
            });
            logFinHistory(`tx_${type}`, `${type === 'transfer' ? 'Transferência' : (type === 'income' ? 'Receita' : 'Despesa')}: ${descBase}`, null, {
              origin: 'Minhas Finanças', type, entityType: 'transaction', entityId: txId,
              amount: type === 'transfer' ? Number(perInst.toFixed(2)) : installmentAmounts[i], currency: txCurrVal, refId: txId, date: instDateStr
            });
          }
        });
        if (!ok) return;
        closeModal('modal-transaction');
        renderFinanceHub();
        showToast('Lançamento salvo!', 'success');
      });

      document.getElementById('btn-add-account').addEventListener('click', () => {
        document.getElementById('acc-id').value = '';
        document.getElementById('acc-name').value = '';
        document.getElementById('acc-balance').value = '0';
        document.getElementById('acc-currency').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        document.getElementById('modal-account').classList.remove('hidden');
      });
      document.getElementById('form-account').addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('acc-id').value;
        const payload = { id: id || `acc_${Date.now()}`, name: document.getElementById('acc-name').value.trim(), currency: normalizeCurrencyCode(document.getElementById('acc-currency').value), balance: Number(document.getElementById('acc-balance').value) || 0 };
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (id) {
            const idx = (st.finance.accounts || []).findIndex(a => a.id === id);
            if (idx !== -1) {
              const prevAcc = st.finance.accounts[idx];
              st.finance.accounts[idx] = { ...prevAcc, ...payload };
              logFinHistory('update_account', `Conta editada: ${payload.name}`, prevAcc, {
                origin: 'Contas', type: 'update', entityType: 'account', entityId: payload.id,
                prevValue: prevAcc.balance, newValue: payload.balance, amount: payload.balance, currency: payload.currency, refId: payload.id
              });
            }
          } else {
            st.finance.accounts.push(payload);
            logFinHistory('create_account', `Conta criada: ${payload.name}`, null, {
              origin: 'Contas', type: 'create', entityType: 'account', entityId: payload.id,
              newValue: payload.balance, amount: payload.balance, currency: payload.currency, refId: payload.id
            });
          }
        });
        if (!ok) return;
        closeModal('modal-account');
        renderFinanceHub();
        showToast('Conta salva!', 'success');
      });

      function computeGoalPlanStats(target, saved, targetDate, frequency) {
        const remaining = Math.max(0, (Number(target) || 0) - (Number(saved) || 0));
        if (remaining <= 0) return { done: true, remaining: 0, daysLeft: 0, perPeriod: 0, unit: '' };
        if (!targetDate) return null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const end = new Date(targetDate + 'T00:00:00');
        const daysLeft = Math.max(1, Math.ceil((end - today) / 86400000));
        const freq = frequency || 'monthly';
        let periods = daysLeft;
        let unit = 'dia';
        if (freq === 'weekly') { periods = Math.max(1, daysLeft / 7); unit = 'semana'; }
        else if (freq === 'monthly') { periods = Math.max(1, daysLeft / 30.4375); unit = 'mês'; }
        return { done: false, remaining, daysLeft, perPeriod: remaining / periods, unit, expired: end < today };
      }

      function computeGoalPlanHtml(g, curr) {
        const st = computeGoalPlanStats(g.target, g.saved, g.targetDate, g.frequency);
        if (!st) return '';
        if (st.done) {
          return `<div class="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5">Meta alcançada!</div>`;
        }
        const dateFmt = new Date(g.targetDate + 'T12:00:00').toLocaleDateString('pt-BR');
        return `<div class="text-[11px] bg-indigo-50/80 border border-indigo-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
          <span class="text-indigo-900">Até <strong>${dateFmt}</strong> (${st.daysLeft}d)</span>
          <span class="font-extrabold text-indigo-700 tabular-nums">${formatCurrency(Math.ceil(st.perPeriod), curr)} / ${st.unit}</span>
        </div>`;
      }

      function updateGoalModalPreview() {
        const curr = normalizeCurrencyCode(document.getElementById('goal-currency').value || (state.finance && state.finance.baseCurrency) || 'JPY');
        const st = computeGoalPlanStats(
          document.getElementById('goal-target').value,
          document.getElementById('goal-saved').value,
          document.getElementById('goal-target-date').value,
          document.getElementById('goal-frequency').value
        );
        const box = document.getElementById('goal-plan-preview');
        if (!st) { box.classList.add('hidden'); return; }
        box.classList.remove('hidden');
        if (st.done) {
          box.textContent = 'Você já atingiu o valor alvo desta meta!';
        } else {
          box.textContent = `Faltam ${formatCurrency(st.remaining, curr)} em ${st.daysLeft} dias → Guardar ${formatCurrency(Math.ceil(st.perPeriod), curr)} por ${st.unit}.`;
        }
      }

      ['goal-target', 'goal-saved', 'goal-target-date', 'goal-frequency'].forEach(id => {
        document.getElementById(id).addEventListener('input', updateGoalModalPreview);
        document.getElementById(id).addEventListener('change', updateGoalModalPreview);
      });

      document.getElementById('btn-open-add-goal').addEventListener('click', () => {
        document.getElementById('modal-goal-title').textContent = 'Nova Meta Financeira';
        document.getElementById('goal-id').value = '';
        document.getElementById('goal-name').value = '';
        document.getElementById('goal-target').value = '';
        document.getElementById('goal-saved').value = '0';
        document.getElementById('goal-target-date').value = '';
        document.getElementById('goal-frequency').value = 'monthly';
        document.getElementById('goal-currency').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        updateGoalModalPreview();
        document.getElementById('modal-goal').classList.remove('hidden');
      });
      document.getElementById('form-goal-deposit').addEventListener('submit', (e) => {
        e.preventDefault();
        const gId = document.getElementById('goal-dep-id').value;
        const amt = Number(document.getElementById('goal-dep-amount').value) || 0;
        const dt = document.getElementById('goal-dep-date').value;
        const note = document.getElementById('goal-dep-note').value.trim();
        const ok = atomicStateUpdate((st) => {
          const g = (st.finance.goals || []).find(x => x.id === gId);
          if (!g || amt <= 0) return false;
          if (!Array.isArray(g.deposits)) g.deposits = [];
          const prevSaved = Number(g.saved) || 0;
          g.deposits.push({ id: `gd_${Date.now()}`, date: dt, amount: amt, note });
          g.saved = prevSaved + amt;
          logFinHistory('goal_deposit', `Depósito na meta: ${g.name}`, null, {
            origin: 'Metas', type: 'deposit', entityType: 'goal', entityId: g.id,
            prevValue: prevSaved, newValue: g.saved, amount: amt, currency: g.currency, refId: g.id, date: dt, note
          });
        });
        if (!ok) return;
        closeModal('modal-goal-deposit');
        renderFinGoals();
        renderFinanceHub();
        showToast('Valor guardado na meta!', 'success');
      });

      document.getElementById('form-goal').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!state.finance) state.finance = { accounts: [], transactions: [], goals: [] };
        const gid = document.getElementById('goal-id').value;
        const initSaved = Number(document.getElementById('goal-saved').value) || 0;
        const targetVal = Number(document.getElementById('goal-target').value) || 1;
        const targetDate = document.getElementById('goal-target-date').value;
        const frequency = document.getElementById('goal-frequency').value || 'monthly';
        const gName = document.getElementById('goal-name').value.trim();

        const gCurr = normalizeCurrencyCode(document.getElementById('goal-currency').value);
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.goals)) st.finance.goals = [];
          if (gid) {
            const g = st.finance.goals.find(x => x.id === gid);
            if (!g) return false;
            const prevSnap = JSON.parse(JSON.stringify(g));
            g.name = gName;
            g.target = targetVal;
            g.saved = initSaved;
            g.targetDate = targetDate;
            g.frequency = frequency;
            g.currency = gCurr;
            logFinHistory('update_goal', `Meta atualizada: ${g.name}`, prevSnap, {
              origin: 'Metas', type: 'update', entityType: 'goal', entityId: g.id,
              prevValue: prevSnap.target, newValue: g.target, amount: g.target, currency: g.currency, refId: g.id
            });
          } else {
            const todayStr = toLocalDateStr();
            const newGoal = {
              id: `g_${Date.now()}`,
              name: gName,
              target: targetVal,
              saved: initSaved,
              currency: gCurr,
              targetDate,
              frequency,
              deposits: initSaved > 0 ? [{ id: `gd_${Date.now()}`, date: todayStr, amount: initSaved, note: 'Valor inicial' }] : []
            };
            st.finance.goals.push(newGoal);
            logFinHistory('create_goal', `Meta criada: ${newGoal.name}`, null, {
              origin: 'Metas', type: 'create', entityType: 'goal', entityId: newGoal.id,
              newValue: newGoal.target, amount: newGoal.target, currency: newGoal.currency, refId: newGoal.id
            });
          }
        });
        if (!ok) return;
        closeModal('modal-goal');
        renderFinGoals();
        showToast(gid ? 'Meta atualizada!' : 'Meta criada!', 'success');
      });

      function renderFinCategoriesModal() {
        const cats = ensureFinCategories();
        const budgets = state.finance.budgets || {};
        document.getElementById('fin-cfg-exp-list').innerHTML = cats.expense.map(c => `
          <div class="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <span class="font-semibold text-slate-800 flex-1 truncate">${esc(c)}</span>
            <input type="number" min="0" step="any" data-cat-budget="${esc(c)}" value="${budgets[c] || ''}" placeholder="Teto (opcional)" class="w-28 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px]" />
            ${cats.expense.length > 1 ? `<button type="button" data-del-fin-cat="expense:${esc(c)}" class="text-rose-500 hover:text-rose-700 font-bold px-1">×</button>` : ''}
          </div>
        `).join('');
        document.getElementById('fin-cfg-inc-list').innerHTML = cats.income.map(c => `
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
            ${esc(c)}
            ${cats.income.length > 1 ? `<button type="button" data-del-fin-cat="income:${esc(c)}" class="text-emerald-700 font-bold ml-1">×</button>` : ''}
          </span>
        `).join('');

        document.querySelectorAll('[data-cat-budget]').forEach(inp => {
          inp.addEventListener('change', () => {
            const catKey = inp.dataset.catBudget;
            const val = Number(inp.value);
            const ok = safeAtomicFinUpdate((st) => {
              if (!st.finance.budgets) st.finance.budgets = {};
              if (val > 0) st.finance.budgets[catKey] = val;
              else delete st.finance.budgets[catKey];
            });
            if (!ok) {
              inp.value = (state.finance && state.finance.budgets && state.finance.budgets[catKey]) || '';
              return;
            }
            renderFinCategories();
          });
        });
        document.querySelectorAll('[data-del-fin-cat]').forEach(btn => {
          btn.addEventListener('click', () => {
            const [kind, ...rest] = btn.dataset.delFinCat.split(':');
            const name = rest.join(':');
            const ok = safeAtomicFinUpdate((st) => {
              if (!st.finance || !st.finance.categories || !Array.isArray(st.finance.categories[kind])) return false;
              st.finance.categories[kind] = st.finance.categories[kind].filter(x => x !== name);
            });
            if (!ok) return;
            renderFinCategoriesModal();
            renderFinCategories();
          });
        });
      }

      document.getElementById('btn-manage-fin-cats').addEventListener('click', () => {
        renderFinCategoriesModal();
        document.getElementById('modal-fin-categories').classList.remove('hidden');
        lucide.createIcons();
      });
      document.getElementById('btn-fin-add-exp-cat').addEventListener('click', () => {
        const inp = document.getElementById('fin-new-exp-cat');
        const name = inp.value.trim();
        if (!name) return;
        const ok = safeAtomicFinUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!st.finance.categories) st.finance.categories = { expense: [], income: [] };
          if (!Array.isArray(st.finance.categories.expense)) st.finance.categories.expense = [];
          if (!st.finance.categories.expense.includes(name)) st.finance.categories.expense.push(name);
        });
        if (!ok) return;
        inp.value = '';
        renderFinCategoriesModal(); renderFinCategories();
      });
      document.getElementById('btn-fin-add-inc-cat').addEventListener('click', () => {
        const inp = document.getElementById('fin-new-inc-cat');
        const name = inp.value.trim();
        if (!name) return;
        const ok = safeAtomicFinUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!st.finance.categories) st.finance.categories = { expense: [], income: [] };
          if (!Array.isArray(st.finance.categories.income)) st.finance.categories.income = [];
          if (!st.finance.categories.income.includes(name)) st.finance.categories.income.push(name);
        });
        if (!ok) return;
        inp.value = '';
        renderFinCategoriesModal();
      });

      document.getElementById('fin-goals-list').addEventListener('click', (e) => {
        const editBtn = e.target.closest('[data-edit-goal]');
        if (editBtn) {
          const g = (state.finance.goals || []).find(x => x.id === editBtn.dataset.editGoal);
          if (g) {
            document.getElementById('modal-goal-title').textContent = 'Editar Meta Financeira';
            document.getElementById('goal-id').value = g.id;
            document.getElementById('goal-name').value = g.name || '';
            document.getElementById('goal-target').value = g.target || '';
            document.getElementById('goal-saved').value = g.saved || 0;
            document.getElementById('goal-target-date').value = g.targetDate || '';
            document.getElementById('goal-frequency').value = g.frequency || 'monthly';
            document.getElementById('goal-currency').value = normalizeCurrencyCode(g.currency || 'JPY');
            updateGoalModalPreview();
            document.getElementById('modal-goal').classList.remove('hidden');
          }
        }
      });

      document.addEventListener('click', (e) => {
        const editAcc = e.target.closest('[data-edit-account]');
        if (editAcc) {
          const acc = (state.finance.accounts || []).find(a => a.id === editAcc.dataset.editAccount);
          if (acc) {
            document.getElementById('acc-id').value = acc.id;
            document.getElementById('acc-name').value = acc.name;
            document.getElementById('acc-balance').value = acc.balance;
            document.getElementById('acc-currency').value = normalizeCurrencyCode(acc.currency || 'JPY');
            document.getElementById('modal-account').classList.remove('hidden');
          }
          return;
        }
        const unarchAcc = e.target.closest('[data-unarchive-account]');
        if (unarchAcc) {
          const acc = (state.finance.accounts || []).find(a => a.id === unarchAcc.dataset.unarchiveAccount);
          if (acc) {
            const ok = atomicStateUpdate((st) => {
              const target = (st.finance.accounts || []).find(a => a.id === acc.id);
              if (!target) return false;
              target.archived = false;
              logFinHistory('unarchive_account', `Conta reativada: ${target.name}`, target);
            });
            if (ok) { renderFinanceHub(); showToast('Conta reativada!', 'success'); }
          }
          return;
        }
        const delAcc = e.target.closest('[data-del-account]');
        if (delAcc) {
          const id = delAcc.dataset.delAccount;
          const acc = (state.finance.accounts || []).find(a => a.id === id);
          if (!acc) return;
          const hasTxs = (state.finance.transactions || []).some(t => t.accountId === id || t.toAccountId === id);
          if (hasTxs) {
            openConfirm('Arquivar conta com histórico', `A conta "${acc.name}" possui movimentações. Ela será arquivada para preservar o histórico sem deixar transações órfãs.`, () => {
              const ok = atomicStateUpdate((st) => {
                const target = (st.finance.accounts || []).find(a => a.id === id);
                if (!target) return false;
                logFinHistory('archive_account', `Conta arquivada: ${target.name}`, target);
                target.archived = true;
              });
              if (ok) { renderFinanceHub(); showToast('Conta arquivada com histórico preservado.', 'success'); }
            });
          } else {
            openConfirm('Excluir conta', `Deseja excluir a conta "${acc.name}"?`, () => {
              const ok = atomicStateUpdate((st) => {
                const target = (st.finance.accounts || []).find(a => a.id === id);
                if (!target) return false;
                logFinHistory('delete_account', `Conta excluída: ${target.name}`, target);
                st.finance.accounts = (st.finance.accounts || []).filter(a => a.id !== id);
              });
              if (ok) { renderFinanceHub(); showToast('Conta removida.'); }
            });
          }
          return;
        }
        const delTx = e.target.closest('[data-del-tx]');
        if (delTx) {
          const id = delTx.dataset.delTx;
          const targetTx = (state.finance.transactions || []).find(t => t.id === id);
          if (!targetTx) return;
          openConfirm('Mover lançamento para lixeira', `Deseja mover "${targetTx.desc}" para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              moveToFinTrash('transaction', targetTx.desc, targetTx);
              st.finance.transactions = st.finance.transactions.filter(t => t.id !== id);
            });
            if (!ok) return;
            renderFinanceHub();
            const container = document.getElementById('toast-container');
            if (container) {
              const undoBar = document.createElement('div');
              undoBar.className = 'pointer-events-auto px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg flex items-center justify-between gap-3';
              undoBar.innerHTML = '<span>Movido para a lixeira.</span><button type="button" class="px-2.5 py-1 rounded-lg bg-indigo-500 text-white font-bold">Desfazer</button>';
              undoBar.querySelector('button').addEventListener('click', () => {
                const undoOk = safeAtomicFinUpdate((st) => {
                  st.finance.transactions.push(targetTx);
                  st.finance.trash = (st.finance.trash || []).filter(tr => !(tr.entityType === 'transaction' && tr.item && tr.item.id === targetTx.id));
                  logFinHistory('undo_delete_tx', `Desfeita remoção: ${targetTx.desc}`, targetTx, { entityType: 'transaction', entityId: targetTx.id });
                });
                if (!undoOk) return;
                renderFinanceHub();
                undoBar.remove();
                showToast('Lançamento restaurado!', 'success');
              });
              container.appendChild(undoBar);
              setTimeout(() => undoBar.remove(), 6000);
            }
          });
          return;
        }
        const delGoal = e.target.closest('[data-del-goal]');
        if (delGoal) {
          const g = (state.finance.goals || []).find(x => x.id === delGoal.dataset.delGoal);
          if (!g) return;
          openConfirm('Mover meta para lixeira', `Deseja mover a meta "${g.name}" para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              moveToFinTrash('goal', g.name, g);
              st.finance.goals = st.finance.goals.filter(x => x.id !== g.id);
            });
            if (!ok) return;
            renderFinGoals();
            showToast('Meta movida para a lixeira.', 'info');
          });
          return;
        }
        const openDep = e.target.closest('[data-open-goal-deposit]');
        if (openDep) {
          const g = (state.finance.goals || []).find(x => x.id === openDep.dataset.openGoalDeposit);
          if (g) {
            document.getElementById('goal-dep-id').value = g.id;
            document.getElementById('goal-dep-title').textContent = `Guardar: ${g.name}`;
            document.getElementById('goal-dep-amount').value = '';
            document.getElementById('goal-dep-date').value = toLocalDateStr();
            document.getElementById('goal-dep-note').value = '';
            document.getElementById('modal-goal-deposit').classList.remove('hidden');
          }
          return;
        }
        const delDep = e.target.closest('[data-del-goal-dep]');
        if (delDep) {
          const [gId, dId] = delDep.dataset.delGoalDep.split(':');
          const g = (state.finance.goals || []).find(x => x.id === gId);
          if (g && Array.isArray(g.deposits)) {
            const target = g.deposits.find(d => d.id === dId);
            if (target) {
              const ok = atomicStateUpdate((st) => {
                const tg = (st.finance.goals || []).find(x => x.id === gId);
                if (!tg || !Array.isArray(tg.deposits)) return false;
                const td = tg.deposits.find(d => d.id === dId);
                if (!td) return false;
                tg.deposits = tg.deposits.filter(d => d.id !== dId);
                tg.saved = Math.max(0, (Number(tg.saved) || 0) - (Number(td.amount) || 0));
              });
              if (ok) { renderFinGoals(); renderFinanceHub(); showToast('Depósito removido.'); }
            }
          }
        }
      });

      // ==================== MOEDAS & COTAÇÕES MANUAIS ====================
      function renderFxRatesModal() {
        if (!state.finance) state.finance = getDefaultState().finance;
        const baseCurr = normalizeCurrencyCode(state.finance.baseCurrency || 'JPY');
        document.getElementById('fx-base-currency').value = baseCurr;
        const rates = Array.isArray(state.finance.fxRates) ? state.finance.fxRates : [];
        document.getElementById('fx-rates-list').innerHTML = rates.length === 0
          ? '<p class="text-slate-400 text-center py-2">Nenhuma cotação cadastrada. Valores de moedas diferentes são exibidos separados.</p>'
          : rates.map(r => `
              <div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <p class="font-bold text-slate-800">1 ${esc(r.from)} = ${Number(r.rate).toLocaleString('pt-BR', { maximumFractionDigits: 6 })} ${esc(r.to)}</p>
                  <p class="text-[10px] text-slate-500">${r.date ? new Date(r.date + 'T12:00:00').toLocaleDateString('pt-BR') : '--'} · ${esc(r.source || 'Manual')}${isFxRateStale(r.date) ? ' <span class="text-amber-600 font-bold">⚠ +30d</span>' : ''}</p>
                </div>
                <button type="button" data-del-fx="${esc(r.id)}" class="p-1 text-rose-500 hover:text-rose-700"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
              </div>
            `).join('');
        lucide.createIcons();
      }

      document.getElementById('btn-open-fx-rates').addEventListener('click', () => {
        document.getElementById('fx-date').value = toLocalDateStr();
        document.getElementById('fx-from').value = 'BRL';
        document.getElementById('fx-to').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || 'JPY');
        renderFxRatesModal();
        document.getElementById('modal-fx-rates').classList.remove('hidden');
      });

      document.getElementById('fx-base-currency').addEventListener('change', (e) => {
        const nextBase = normalizeCurrencyCode(e.target.value);
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          st.finance.baseCurrency = nextBase;
        });
        if (!ok) return;
        renderFinanceHub();
        if (typeof renderDashboard === 'function') renderDashboard();
        showToast(`Moeda-base definida para ${state.finance.baseCurrency}`, 'success');
      });

      document.getElementById('form-fx-rate').addEventListener('submit', (e) => {
        e.preventDefault();
        const from = normalizeCurrencyCode(document.getElementById('fx-from').value);
        const to = normalizeCurrencyCode(document.getElementById('fx-to').value);
        const rate = Number(document.getElementById('fx-rate-val').value);
        if (from === to) { showToast('Escolha moedas diferentes.', 'error'); return; }
        if (!(rate > 0)) { showToast('Informe uma taxa maior que zero.', 'error'); return; }
        const fxDate = document.getElementById('fx-date').value;
        const fxSource = document.getElementById('fx-source').value.trim();
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.fxRates)) st.finance.fxRates = [];
          // Preserva histórico de cotações; a função findFxRate seleciona a mais recente por data
          st.finance.fxRates.push({
            id: `fx_${Date.now()}`,
            from,
            to,
            rate,
            date: fxDate,
            source: fxSource
          });
        });
        if (!ok) return;
        document.getElementById('fx-rate-val').value = '';
        renderFxRatesModal();
        renderFinanceHub();
        if (typeof renderDashboard === 'function') renderDashboard();
        showToast('Cotação registrada!', 'success');
      });

      document.getElementById('fx-rates-list').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-del-fx]');
        if (!btn) return;
        const ok = atomicStateUpdate((st) => {
          st.finance.fxRates = (st.finance.fxRates || []).filter(r => r.id !== btn.dataset.delFx);
        });
        if (!ok) return;
        renderFxRatesModal();
        renderFinanceHub();
        if (typeof renderDashboard === 'function') renderDashboard();
      });

      // ==================== TRANSFERÊNCIA MULTI-MOEDA ====================
      function updateTransferCurrencyUI() {
        const type = document.getElementById('tx-type').value;
        const wrap = document.getElementById('tx-to-amount-wrap');
        if (!wrap) return;
        if (type !== 'transfer') { wrap.classList.add('hidden'); return; }
        const accs = (state.finance && state.finance.accounts) || [];
        const fromAcc = accs.find(a => a.id === document.getElementById('tx-account').value);
        const toAcc = accs.find(a => a.id === document.getElementById('tx-to-account').value);
        const fromCurr = normalizeCurrencyCode(fromAcc ? fromAcc.currency : 'JPY');
        const toCurr = normalizeCurrencyCode(toAcc ? toAcc.currency : fromCurr);
        document.getElementById('tx-currency').value = fromCurr;
        if (fromAcc && toAcc && fromCurr !== toCurr) {
          wrap.classList.remove('hidden');
          document.getElementById('tx-to-amount-label').textContent = `Valor creditado em ${toCurr} (${toAcc.name}) *`;
          const amt = Number(document.getElementById('tx-amount').value) || 0;
          const fx = findFxRate(fromCurr, toCurr, (state.finance && state.finance.fxRates) || []);
          if (amt > 0 && fx && !document.getElementById('tx-to-amount').value) {
            document.getElementById('tx-to-amount').value = (amt * fx.rate).toFixed(toCurr === 'JPY' ? 0 : 2);
          }
          const toAmtVal = Number(document.getElementById('tx-to-amount').value) || 0;
          const feeVal = Number(document.getElementById('tx-fx-fee').value) || 0;
          const eff = (amt + feeVal) > 0 && toAmtVal > 0 ? (toAmtVal / (amt + feeVal)).toFixed(4) : null;
          const infoEl = document.getElementById('tx-fx-effective-info');
          if (infoEl) {
            infoEl.textContent = eff
              ? `Taxa efetiva: 1 ${fromCurr} = ${eff} ${toCurr}${fx ? ` · Ref: ${fx.date || '--'} (${fx.source || 'Manual'})` : ''}`
              : (fx ? `Cotação ref.: 1 ${fromCurr} = ${fx.rate.toFixed(4)} ${toCurr} (${fx.date || '--'})` : 'Sem cotação cadastrada para este par.');
          }
          const staleWrap = document.getElementById('tx-fx-stale-wrap');
          if (staleWrap) staleWrap.classList.toggle('hidden', !(fx && fx.stale));
        } else {
          wrap.classList.add('hidden');
        }
      }
      ['tx-type', 'tx-account', 'tx-to-account', 'tx-amount', 'tx-to-amount', 'tx-fx-fee'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.addEventListener('change', updateTransferCurrencyUI); el.addEventListener('input', updateTransferCurrencyUI); }
      });

      // ==================== OUTROS ATIVOS E DÍVIDAS ====================
      document.getElementById('form-other-asset').addEventListener('submit', (e) => {
        e.preventDefault();
        const oaName = document.getElementById('oa-name').value.trim();
        const oaCurr = normalizeCurrencyCode(document.getElementById('oa-currency').value);
        const oaVal = Number(document.getElementById('oa-value').value) || 0;
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.otherAssets)) st.finance.otherAssets = [];
          st.finance.otherAssets.push({
            id: `oa_${Date.now()}`,
            name: oaName,
            currency: oaCurr,
            value: oaVal
          });
        });
        if (!ok) return;
        document.getElementById('oa-name').value = '';
        document.getElementById('oa-value').value = '';
        renderFinInvestments();
        if (typeof renderDashboard === 'function') renderDashboard();
        showToast('Ativo adicionado!', 'success');
      });

      document.getElementById('form-debt').addEventListener('submit', (e) => {
        e.preventDefault();
        const dueRaw = Number(document.getElementById('debt-due-day').value);
        const newDebt = {
          id: `debt_${Date.now()}`,
          name: document.getElementById('debt-name').value.trim(),
          currency: normalizeCurrencyCode(document.getElementById('debt-currency').value),
          remainingAmount: Number(document.getElementById('debt-remaining').value) || 0,
          installmentAmount: Number(document.getElementById('debt-installment').value) || 0,
          dueDay: dueRaw >= 1 && dueRaw <= 31 ? dueRaw : null
        };
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.debts)) st.finance.debts = [];
          st.finance.debts.push(newDebt);
          logFinHistory('create_debt', `Dívida cadastrada: ${newDebt.name}`, null, {
            origin: 'Dívidas', type: 'create', entityType: 'debt', entityId: newDebt.id,
            newValue: newDebt.remainingAmount, amount: newDebt.remainingAmount, currency: newDebt.currency, refId: newDebt.id
          });
        });
        if (!ok) return;
        document.getElementById('debt-name').value = '';
        document.getElementById('debt-remaining').value = '';
        document.getElementById('debt-installment').value = '';
        document.getElementById('debt-due-day').value = '';
        renderFinInvestments();
        if (typeof renderDashboard === 'function') renderDashboard();
        showToast('Dívida registrada!', 'success');
      });

      document.addEventListener('click', (e) => {
        const delOa = e.target.closest('[data-del-oa]');
        if (delOa) {
          const oa = (state.finance.otherAssets || []).find(x => x.id === delOa.dataset.delOa);
          if (!oa) return;
          openConfirm('Mover ativo para lixeira', `Deseja mover "${oa.name}" para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              moveToFinTrash('otherAsset', oa.name, oa);
              st.finance.otherAssets = (st.finance.otherAssets || []).filter(x => x.id !== oa.id);
            });
            if (!ok) return;
            renderFinInvestments(); if (typeof renderDashboard === 'function') renderDashboard();
            showToast('Ativo movido para a lixeira.', 'info');
          });
          return;
        }
        const delDebt = e.target.closest('[data-del-debt]');
        if (delDebt) {
          const d = (state.finance.debts || []).find(x => x.id === delDebt.dataset.delDebt);
          if (!d) return;
          openConfirm('Mover dívida para lixeira', `Deseja mover "${d.name}" para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              moveToFinTrash('debt', d.name, d);
              st.finance.debts = (st.finance.debts || []).filter(x => x.id !== d.id);
            });
            if (!ok) return;
            renderFinInvestments(); if (typeof renderDashboard === 'function') renderDashboard();
            showToast('Dívida movida para a lixeira.', 'info');
          });
        }
      });

      // ==================== MINHA EVOLUÇÃO PATRIMONIAL ====================
      function renderFinEvolution() {
        const fin = state.finance || {};
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || (state.companies[0] ? state.companies[0].currency : 'JPY'));
        const evo = computeNetWorthEvolution(fin, baseCurr, new Date(), finEvoMode);

        document.querySelectorAll('.evo-mode-btn').forEach(btn => {
          const active = btn.dataset.evoMode === finEvoMode;
          btn.className = `evo-mode-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`;
        });

        const deltaSign = evo.absDelta >= 0 ? '+' : '';
        const pctSign = evo.pctDelta >= 0 ? '+' : '';
        const aportesTxt = (Object.keys(evo.aportesByCurr).length > 1 && evo.aportesFx.ok)
          ? formatCurrency(evo.aportesFx.total, baseCurr)
          : formatMultiCurrency(evo.aportesByCurr, baseCurr);
        const yieldsTxt = (Object.keys(evo.yieldsByCurr).length > 1 && evo.yieldsFx.ok)
          ? formatCurrency(evo.yieldsFx.total, baseCurr)
          : formatMultiCurrency(evo.yieldsByCurr, baseCurr);
        const fxVarTxt = evo.hasFxVariation
          ? `${evo.fxVariationBase >= 0 ? '+' : ''}${formatCurrency(evo.fxVariationBase, baseCurr)}`
          : 'Sem variação';

        const cardsEl = document.getElementById('fin-evo-cards');
        if (cardsEl) {
          cardsEl.innerHTML = `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p class="text-[10px] text-slate-500">Patrimônio atual</p>
              <p class="text-xs font-extrabold text-slate-900 mt-0.5 tabular-nums money-val truncate">${formatCurrency(evo.currentVal, baseCurr)}</p>
            </div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <p class="text-[10px] text-slate-500">Evolução (${finEvoMode === 'annual' ? 'anual' : 'mensal'})</p>
              <p class="text-xs font-extrabold ${evo.absDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'} mt-0.5 tabular-nums money-val truncate">${deltaSign}${formatCurrency(evo.absDelta, baseCurr)} (${pctSign}${evo.pctDelta.toFixed(1)}%)</p>
            </div>
            <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-2.5">
              <p class="text-[10px] text-indigo-700">Aportes realizados</p>
              <p class="text-xs font-extrabold text-indigo-800 mt-0.5 tabular-nums money-val truncate">${aportesTxt}</p>
            </div>
            <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
              <p class="text-[10px] text-emerald-700">Rendimentos</p>
              <p class="text-xs font-extrabold text-emerald-700 mt-0.5 tabular-nums money-val truncate">${yieldsTxt}</p>
            </div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 col-span-2 sm:col-span-2">
              <p class="text-[10px] text-slate-500">Variação cambial</p>
              <p class="text-xs font-extrabold text-slate-800 mt-0.5 tabular-nums money-val truncate">${fxVarTxt}</p>
            </div>
          `;
        }

        const canvas = document.getElementById('fin-evolution-chart');
        if (canvas) {
          if (finEvolutionChartInstance) finEvolutionChartInstance.destroy();
          finEvolutionChartInstance = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
              labels: evo.points.map(p => p.label),
              datasets: [{
                label: `Patrimônio Líquido (${baseCurr})`,
                data: evo.points.map(p => Math.round(p.value)),
                borderColor: '#3B82F6',
                backgroundColor: 'rgba(59, 130, 246, 0.14)',
                borderWidth: 2.5,
                tension: 0.25,
                fill: true,
                pointRadius: 4,
                pointBackgroundColor: '#3B82F6'
              }]
            },
            options: getChartThemeOptions({ scales: { y: { beginAtZero: false }, x: {} } })
          });
        }
      }

      document.querySelectorAll('.evo-mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          finEvoMode = btn.dataset.evoMode || 'monthly';
          renderFinEvolution();
        });
      });


      function safeAtomicFinUpdate(mutatorFn, failMsg = 'Não foi possível salvar a alteração. Estado anterior preservado.') {
        try {
          const ok = atomicStateUpdate(mutatorFn);
          if (!ok) {
            showToast(failMsg, 'error');
            return false;
          }
          return true;
        } catch (err) {
          showToast(err && err.message ? `Erro: ${err.message}` : failMsg, 'error');
          return false;
        }
      }

      let invEventSubmitting = false;
      function updateInvEvFxPreview() {
        const accSel = document.getElementById('inv-ev-account');
        const accId = (accSel && accSel.value) || '';
        const invId = document.getElementById('inv-ev-asset').value;
        const kind = document.getElementById('inv-ev-kind').value;
        const redModeEl = document.getElementById('inv-ev-redemption-mode');
        const redMode = redModeEl ? redModeEl.value : 'account';
        const isExternalRed = kind === 'resgate' && redMode === 'external';
        const inv = (state.finance.investments || []).find(i => i.id === invId);
        const acc = !isExternalRed ? (state.finance.accounts || []).find(a => a.id === accId) : null;
        const fxBox = document.getElementById('inv-ev-fx-box');
        const feeWrap = document.getElementById('inv-ev-fee-wrap');
        const feeLabel = document.getElementById('inv-ev-fee-label');
        const prevEl = document.getElementById('inv-ev-fx-preview');
        const invCurr = inv ? normalizeCurrencyCode(inv.currency || 'JPY') : 'JPY';
        const accCurr = acc ? normalizeCurrencyCode(acc.currency || 'JPY') : invCurr;
        const isReinvest = kind === 'rendimento_reinvestido';
        const diffCurr = Boolean(acc && !isReinvest && !isExternalRed && accCurr !== invCurr);
        if (fxBox) fxBox.classList.toggle('hidden', !diffCurr);
        if (feeWrap) feeWrap.classList.toggle('hidden', isReinvest || (!isExternalRed && !accId));
        if (feeLabel) {
          feeLabel.textContent = kind === 'aporte'
            ? `Tarifa adicional (${accCurr} — somada ao débito)`
            : `Tarifa descontada (${isExternalRed ? invCurr : accCurr} — subtraída do valor recebido)`;
        }
        const rateLabel = document.getElementById('inv-ev-fx-rate-label');
        if (rateLabel && diffCurr) rateLabel.textContent = `Taxa (1 ${accCurr} = X ${invCurr})`;

        if (!prevEl) return;
        const amt = Number(document.getElementById('inv-ev-amount').value) || 0;
        if (amt <= 0) { prevEl.textContent = ''; return; }
        if (isReinvest) {
          prevEl.textContent = `Reinvestimento: investimento aumenta em +${formatCurrency(amt, invCurr)} sem movimentar conta bancária.`;
          return;
        }
        if (isExternalRed) {
          const fee = Math.max(0, Number(document.getElementById('inv-ev-fx-fee').value) || 0);
          const calcExt = computeInvestmentEventAmounts({ kind: 'resgate', amount: amt, fxRate: 1, feeAmount: fee, isCrossCurr: false, sourceCurrency: invCurr });
          prevEl.textContent = `Retirada externa: bruto ${formatCurrency(calcExt.grossAccount, invCurr)} - tarifa ${formatCurrency(calcExt.fee, invCurr)} → líquido externo ${formatCurrency(calcExt.netAccount, invCurr)} · Redução no ativo: -${formatCurrency(amt, invCurr)}`;
          return;
        }
        if (!accId) {
          if (kind === 'rendimento_recebido') prevEl.textContent = 'Selecione a conta de destino para receber o rendimento.';
          else if (kind === 'resgate') prevEl.textContent = 'Selecione a conta de destino ou escolha Retirada externa.';
          else prevEl.textContent = `Sem conta vinculada: alteração de ${formatCurrency(amt, invCurr)} apenas no investimento.`;
          return;
        }
        const rate = diffCurr ? (Number(document.getElementById('inv-ev-fx-rate').value) || 0) : 1;
        const fee = Math.max(0, Number(document.getElementById('inv-ev-fx-fee').value) || 0);
        if (diffCurr && !(rate > 0)) {
          prevEl.textContent = `Informe uma taxa explícita válida (1 ${accCurr} = X ${invCurr}).`;
          return;
        }
        const calcEv = computeInvestmentEventAmounts({ kind, amount: amt, fxRate: rate, feeAmount: fee, isCrossCurr: diffCurr, sourceCurrency: accCurr });
        if (kind === 'aporte') {
          prevEl.textContent = `Bruto: ${formatCurrency(calcEv.grossAccount, accCurr)} + Tarifa: ${formatCurrency(calcEv.fee, accCurr)} → Débito na conta: ${formatCurrency(calcEv.netAccount, accCurr)} · Aplicação no ativo: +${formatCurrency(amt, invCurr)}`;
        } else if (kind === 'resgate') {
          prevEl.textContent = `Resgate bruto: ${formatCurrency(calcEv.grossAccount, accCurr)} - Tarifa: ${formatCurrency(calcEv.fee, accCurr)} → Crédito líquido na conta: ${formatCurrency(calcEv.netAccount, accCurr)} · Redução no ativo: -${formatCurrency(amt, invCurr)}`;
        } else {
          prevEl.textContent = `Rendimento bruto: ${formatCurrency(calcEv.grossAccount, accCurr)} - Tarifa: ${formatCurrency(calcEv.fee, accCurr)} → Crédito líquido na conta: ${formatCurrency(calcEv.netAccount, accCurr)} · Valor do ativo mantido.`;
        }
      }

      function syncInvEventFormMeta() {
        const invId = document.getElementById('inv-ev-asset').value;
        const kind = document.getElementById('inv-ev-kind').value;
        const inv = (state.finance.investments || []).find(i => i.id === invId);
        const cur = inv ? normalizeCurrencyCode(inv.currency || state.finance.baseCurrency || 'JPY') : 'JPY';
        const curInp = document.getElementById('inv-ev-currency');
        if (curInp) curInp.value = cur;

        const redModeWrap = document.getElementById('inv-ev-redemption-mode-wrap');
        const redModeSel = document.getElementById('inv-ev-redemption-mode');
        const extBox = document.getElementById('inv-ev-external-box');
        const accWrap = document.getElementById('inv-ev-account-wrap');
        const isResgate = kind === 'resgate';
        const redMode = (isResgate && redModeSel) ? redModeSel.value : 'account';
        const isExternalRed = isResgate && redMode === 'external';
        if (redModeWrap) redModeWrap.classList.toggle('hidden', !isResgate);
        if (extBox) extBox.classList.toggle('hidden', !isExternalRed);
        if (accWrap) accWrap.classList.toggle('hidden', isExternalRed);

        const accSel = document.getElementById('inv-ev-account');
        const hintEl = document.getElementById('inv-ev-acc-hint');
        if (accSel) {
          const isReinvest = kind === 'rendimento_reinvestido';
          const prevVal = accSel.value;
          const accs = (state.finance.accounts || []).filter(a => !a.archived);
          const balSummary = computeAccountBalances(state.finance, cur, new Date());
          accSel.innerHTML = ((kind === 'rendimento_recebido' || isResgate)
            ? `<option value="">Selecione a conta de destino...</option>`
            : `<option value="">Sem vínculo com conta</option>`) + accs.map(a => {
              const aCurr = normalizeCurrencyCode(a.currency || cur);
              const b = balSummary.perAccount[a.id] ? balSummary.perAccount[a.id].current : (Number(a.balance) || 0);
              return `<option value="${esc(a.id)}">${esc(a.name)} [${aCurr}] (Saldo: ${formatCurrency(b, aCurr)})</option>`;
            }).join('');
          if (isReinvest || isExternalRed) {
            accSel.value = '';
            accSel.disabled = true;
          } else {
            accSel.disabled = false;
            if (prevVal && accs.some(a => a.id === prevVal)) accSel.value = prevVal;
          }
          const selAcc = accs.find(a => a.id === accSel.value);
          const rateInp = document.getElementById('inv-ev-fx-rate');
          if (selAcc && normalizeCurrencyCode(selAcc.currency) !== cur && rateInp && !rateInp.value) {
            const known = findFxRate(normalizeCurrencyCode(selAcc.currency), cur, (state.finance && state.finance.fxRates) || [], new Date());
            if (known && known.rate > 0) rateInp.value = known.rate;
          }
          updateInvEvFxPreview();
          if (hintEl) {
            if (isReinvest) hintEl.textContent = 'Rendimento reinvestido aumenta o valor do investimento sem movimentar conta bancária.';
            else if (kind === 'rendimento_recebido') hintEl.textContent = 'Obrigatório selecionar conta: o rendimento líquido entra na conta sem duplicar o valor do ativo.';
            else if (isResgate) hintEl.textContent = 'Obrigatório selecionar a conta de destino para creditar o resgate líquido após tarifas.';
            else hintEl.textContent = 'Se selecionar uma conta, o saldo disponível (valor + tarifa) será validado e debitado atomicamente.';
          }
        }
      }

      function openInvEventModal(preselectInvId = '', preselectKind = 'aporte') {
        const invs = (state.finance && state.finance.investments) || [];
        if (invs.length === 0) { showToast('Cadastre um investimento primeiro.', 'error'); return; }
        const sel = document.getElementById('inv-ev-asset');
        sel.innerHTML = invs.map(i => `<option value="${esc(i.id)}">${esc(i.name)} (${esc(normalizeCurrencyCode(i.currency))})</option>`).join('');
        if (preselectInvId && invs.some(i => i.id === preselectInvId)) sel.value = preselectInvId;
        document.getElementById('inv-ev-kind').value = preselectKind || 'aporte';
        document.getElementById('inv-ev-amount').value = '';
        document.getElementById('inv-ev-date').value = toLocalDateStr();
        document.getElementById('inv-ev-note').value = '';
        const redModeSel = document.getElementById('inv-ev-redemption-mode');
        const extConfirm = document.getElementById('inv-ev-external-confirm');
        const extDest = document.getElementById('inv-ev-external-dest');
        if (redModeSel) redModeSel.value = 'account';
        if (extConfirm) extConfirm.checked = false;
        if (extDest) extDest.value = '';
        const feeInp = document.getElementById('inv-ev-fx-fee');
        const rateInp = document.getElementById('inv-ev-fx-rate');
        if (feeInp) feeInp.value = '0';
        if (rateInp) rateInp.value = '';
        syncInvEventFormMeta();
        document.getElementById('modal-inv-event').classList.remove('hidden');
      }

      const selInvEvAsset = document.getElementById('inv-ev-asset');
      const selInvEvKind = document.getElementById('inv-ev-kind');
      const selInvEvRedMode = document.getElementById('inv-ev-redemption-mode');
      if (selInvEvAsset) selInvEvAsset.addEventListener('change', syncInvEventFormMeta);
      if (selInvEvKind) selInvEvKind.addEventListener('change', syncInvEventFormMeta);
      if (selInvEvRedMode) selInvEvRedMode.addEventListener('change', syncInvEventFormMeta);
      const selInvEvAcc = document.getElementById('inv-ev-account');
      const inpInvEvAmt = document.getElementById('inv-ev-amount');
      const inpInvEvRate = document.getElementById('inv-ev-fx-rate');
      const inpInvEvFee = document.getElementById('inv-ev-fx-fee');
      if (selInvEvAcc) selInvEvAcc.addEventListener('change', syncInvEventFormMeta);
      if (inpInvEvAmt) inpInvEvAmt.addEventListener('input', updateInvEvFxPreview);
      if (inpInvEvRate) inpInvEvRate.addEventListener('input', updateInvEvFxPreview);
      if (inpInvEvFee) inpInvEvFee.addEventListener('input', updateInvEvFxPreview);

      const btnOpenInvEv = document.getElementById('btn-open-inv-event');
      if (btnOpenInvEv) {
        btnOpenInvEv.addEventListener('click', () => openInvEventModal('', 'aporte'));
      }

      const formInvEvent = document.getElementById('form-inv-event');
      if (formInvEvent) {
        formInvEvent.addEventListener('submit', (e) => {
          e.preventDefault();
          if (invEventSubmitting) return;
          invEventSubmitting = true;
          try {
            const invId = document.getElementById('inv-ev-asset').value;
            const kind = document.getElementById('inv-ev-kind').value;
            const amt = Number(document.getElementById('inv-ev-amount').value) || 0;
            const dt = document.getElementById('inv-ev-date').value || toLocalDateStr();
            const accId = (document.getElementById('inv-ev-account') && document.getElementById('inv-ev-account').value) || '';
            const note = document.getElementById('inv-ev-note').value.trim();
            const redModeSel = document.getElementById('inv-ev-redemption-mode');
            const redMode = (kind === 'resgate' && redModeSel) ? redModeSel.value : 'account';
            const isExternalRed = kind === 'resgate' && redMode === 'external';
            const extConfirmEl = document.getElementById('inv-ev-external-confirm');
            const extDest = document.getElementById('inv-ev-external-dest') ? document.getElementById('inv-ev-external-dest').value.trim() : '';

            const inv = (state.finance.investments || []).find(i => i.id === invId);
            if (!inv || !(amt > 0)) return;
            const cur = normalizeCurrencyCode(inv.currency || state.finance.baseCurrency || 'JPY');
            const isReinvest = kind === 'rendimento_reinvestido';
            const effectiveAccId = (isReinvest || isExternalRed) ? '' : accId;

            if (kind === 'rendimento_recebido' && !effectiveAccId) {
              showToast('Selecione a conta de destino para rendimento recebido.', 'error');
              return;
            }
            if (kind === 'resgate' && !isExternalRed && !effectiveAccId) {
              showToast('Selecione a conta de destino ou escolha Retirada externa.', 'error');
              return;
            }
            if (isExternalRed && (!extConfirmEl || !extConfirmEl.checked)) {
              showToast('Confirme a retirada externa antes de registrar o resgate.', 'error');
              return;
            }

            const acc = effectiveAccId ? (state.finance.accounts || []).find(a => a.id === effectiveAccId) : null;
            const accCurr = acc ? normalizeCurrencyCode(acc.currency || cur) : cur;
            const isCrossCurr = Boolean(acc && accCurr !== cur);
            const fxRate = isCrossCurr ? (Number(document.getElementById('inv-ev-fx-rate').value) || 0) : 1;
            const fxFee = (!isReinvest && (effectiveAccId || isExternalRed)) ? Math.max(0, Number(document.getElementById('inv-ev-fx-fee').value) || 0) : 0;
            if (isCrossCurr && !(fxRate > 0)) {
              showToast(`Informe uma taxa de câmbio válida (${accCurr} → ${cur}) antes de confirmar.`, 'error');
              return;
            }
            const evAmounts = computeInvestmentEventAmounts({ kind, amount: amt, fxRate, feeAmount: fxFee, isCrossCurr, sourceCurrency: accCurr });
            if ((kind === 'resgate' || kind === 'rendimento_recebido') && fxFee > evAmounts.grossAccount + 0.0001) {
              showToast('A tarifa descontada não pode ser maior que o valor bruto convertido.', 'error');
              return;
            }
            if (kind === 'resgate' && amt > getInvestmentCurrentValue(inv) + 0.01) {
              showToast('Valor de resgate maior que o valor atual do investimento.', 'error');
              return;
            }
            if (kind === 'aporte' && effectiveAccId) {
              const balSummary = computeAccountBalances(state.finance, accCurr, new Date());
              const accCurBal = balSummary.perAccount[effectiveAccId] ? balSummary.perAccount[effectiveAccId].current : 0;
              if (accCurBal < evAmounts.netAccount) {
                showToast(`Saldo insuficiente na conta selecionada (${formatCurrency(accCurBal, accCurr)}).`, 'error');
                return;
              }
            }
            const destinationType = isReinvest ? 'reinvested' : (isExternalRed ? 'external' : (effectiveAccId ? 'account' : 'none'));
            const ok = safeAtomicFinUpdate((st) => {
              const targetInv = (st.finance.investments || []).find(i => i.id === invId);
              if (!targetInv) return false;
              if (!Array.isArray(st.finance.investmentEvents)) st.finance.investmentEvents = [];
              const evId = `iev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
              const prevVal = getInvestmentCurrentValue(targetInv);
              let newVal = prevVal;
              if (kind === 'resgate') {
                newVal = Math.max(0, Number((prevVal - amt).toFixed(2)));
                targetInv.redeemedCapital = (Number(targetInv.redeemedCapital) || 0) + amt;
              } else if (kind === 'rendimento_recebido') {
                // Rendimento recebido em conta NÃO aumenta o valor do ativo (evita dupla contagem patrimonial)
                newVal = prevVal;
                targetInv.yieldsDistributed = (Number(targetInv.yieldsDistributed) || 0) + amt;
                targetInv.yieldsReceived = (Number(targetInv.yieldsReceived) || 0) + amt;
              } else if (kind === 'rendimento_reinvestido' || kind === 'rendimento') {
                newVal = Number((prevVal + amt).toFixed(2));
                targetInv.yieldsReinvested = (Number(targetInv.yieldsReinvested) || 0) + amt;
                targetInv.yieldsReceived = (Number(targetInv.yieldsReceived) || 0) + amt;
              } else {
                newVal = Number((prevVal + amt).toFixed(2));
                targetInv.investedCapital = (Number(targetInv.investedCapital) || 0) + amt;
              }
              targetInv.currentValue = newVal;
              targetInv.amount = newVal;
              st.finance.investmentEvents.push({
                id: evId,
                investmentId: targetInv.id,
                kind,
                destinationType,
                externalDestination: isExternalRed ? (extDest || 'Retirada externa') : '',
                amount: amt,
                grossAmount: evAmounts.grossAccount || amt,
                feeAmount: evAmounts.fee,
                netAmount: isReinvest ? 0 : evAmounts.netAccount,
                feeMode: evAmounts.feeMode,
                currency: cur,
                accountId: effectiveAccId || null,
                sourceCurrency: accCurr,
                targetCurrency: cur,
                sourceAmount: isReinvest ? 0 : evAmounts.netAccount,
                targetAmount: amt,
                fxRate,
                date: dt,
                note
              });
              if (!isReinvest && (effectiveAccId || isExternalRed)) {
                const txTypeMap = {
                  aporte: 'investment_contribution',
                  resgate: 'investment_redemption',
                  rendimento_recebido: 'investment_yield'
                };
                const txCatMap = {
                  aporte: 'Aporte em Investimento',
                  resgate: isExternalRed ? 'Retirada Externa' : 'Resgate de Investimento',
                  rendimento_recebido: 'Rendimentos'
                };
                const labelMap = {
                  aporte: 'Aporte',
                  resgate: isExternalRed ? 'Retirada externa' : 'Resgate',
                  rendimento_recebido: 'Rendimento recebido'
                };
                const txCurrency = isExternalRed ? cur : accCurr;
                const principalAmt = evAmounts.grossAccount;
                if (principalAmt > 0) {
                  st.finance.transactions.push({
                    id: `tx_iev_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    type: txTypeMap[kind] || 'investment_contribution',
                    date: dt,
                    desc: `${labelMap[kind] || kind}: ${targetInv.name}${isExternalRed && extDest ? ` (${extDest})` : ''}`,
                    amount: principalAmt,
                    grossAmount: evAmounts.grossAccount,
                    feeAmount: evAmounts.fee,
                    netAmount: evAmounts.netAccount,
                    category: txCatMap[kind] || 'Investimentos',
                    currency: txCurrency,
                    accountId: isExternalRed ? null : effectiveAccId,
                    destinationType,
                    externalDestination: isExternalRed ? (extDest || 'Retirada externa') : '',
                    invEventId: evId
                  });
                }
                if (evAmounts.fee > 0) {
                  st.finance.transactions.push({
                    id: `tx_fee_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    type: 'financial_fee',
                    date: dt,
                    desc: `Tarifa (${labelMap[kind] || kind}): ${targetInv.name}`,
                    amount: evAmounts.fee,
                    category: 'Tarifas Financeiras',
                    currency: txCurrency,
                    accountId: isExternalRed ? null : effectiveAccId,
                    destinationType,
                    externalDestination: isExternalRed ? (extDest || 'Retirada externa') : '',
                    invEventId: evId
                  });
                }
              }
              logFinHistory(`investment_${kind}`, `${kind}: ${targetInv.name}${isExternalRed ? ' (Retirada externa)' : ''}`, null, {
                origin: 'Investimentos',
                type: kind,
                destinationType,
                externalDestination: isExternalRed ? (extDest || 'Retirada externa') : '',
                entityType: 'investment',
                entityId: targetInv.id,
                accountId: effectiveAccId || null,
                fxRate,
                feeAmount: evAmounts.fee,
                grossAmount: evAmounts.grossAccount || amt,
                netAmount: isReinvest ? 0 : evAmounts.netAccount,
                sourceCurrency: accCurr,
                targetCurrency: cur,
                prevValue: prevVal,
                newValue: newVal,
                amount: amt,
                currency: cur,
                refId: evId,
                date: dt,
                note
              });
            });
            if (!ok) return;
            closeModal('modal-inv-event');
            renderFinanceHub();
            if (typeof renderDashboard === 'function') renderDashboard();
            showToast('Movimentação registrada!', 'success');
          } finally {
            invEventSubmitting = false;
          }
        });
      }

      const btnSaveSnap = document.getElementById('btn-save-nw-snapshot');
      if (btnSaveSnap) {
        btnSaveSnap.addEventListener('click', () => {
          if (!state.finance) state.finance = getDefaultState().finance;
          if (!Array.isArray(state.finance.netWorthSnapshots)) state.finance.netWorthSnapshots = [];
          const now = new Date();
          const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          const baseCurr = normalizeCurrencyCode(state.finance.baseCurrency || 'JPY');
          const nw = computeNetWorthSummary(state.finance, baseCurr, now);
          const totalBase = nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[baseCurr] || 0);
          const ok = atomicStateUpdate((st) => {
            if (!st.finance) st.finance = getDefaultState().finance;
            if (!Array.isArray(st.finance.netWorthSnapshots)) st.finance.netWorthSnapshots = [];
            st.finance.netWorthSnapshots = st.finance.netWorthSnapshots.filter(s => s.ym !== ym);
            st.finance.netWorthSnapshots.push({ ym, totalBase, baseCurrency: baseCurr, savedAt: now.toISOString() });
          });
          if (!ok) return;
          renderFinEvolution();
          showToast(`Foto patrimonial de ${ym} salva!`, 'success');
        });
      }

      // ==================== CALENDÁRIO FINANCEIRO ====================
      const btnCalPrev = document.getElementById('btn-cal-prev-month');
      const btnCalNext = document.getElementById('btn-cal-next-month');
      if (btnCalPrev) btnCalPrev.addEventListener('click', () => { finViewDate = new Date(finViewDate.getFullYear(), finViewDate.getMonth() - 1, 1); renderFinanceHub(); });
      if (btnCalNext) btnCalNext.addEventListener('click', () => { finViewDate = new Date(finViewDate.getFullYear(), finViewDate.getMonth() + 1, 1); renderFinanceHub(); });

      async function renderFinCalendar() {
        const y = finViewDate.getFullYear();
        const m = finViewDate.getMonth();
        const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const firstDow = new Date(y, m, 1).getDay();
        const fin = state.finance || {};
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
        const badge = document.getElementById('fin-cal-month-badge');
        if (badge) badge.textContent = finViewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

        const todayStr = toLocalDateStr(new Date());
        const eventsByDay = {};
        const addEv = (day, kind, label, amountText = '', status = 'normal') => {
          const d = Math.min(daysInMonth, Math.max(1, Number(day) || 1));
          const evDate = `${ym}-${String(d).padStart(2, '0')}`;
          const finalStatus = status === 'normal' && evDate < todayStr && (kind === 'fixed' || kind === 'debt' || kind === 'doc') ? 'overdue' : status;
          if (!eventsByDay[d]) eventsByDay[d] = [];
          eventsByDay[d].push({ kind, label, amountText, status: finalStatus });
        };

        // 1. Salários previstos (Ponto — usa data de pagamento configurada com ajuste de fim de semana, ou fechamento)
        state.companies.forEach(comp => {
          if (comp.paymentDay && typeof getCompanyPaymentDate === 'function') {
            const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
            const periodRef = new Date(y, m - offset, 15);
            const payDt = getCompanyPaymentDate(comp, periodRef);
            if (payDt && payDt.getFullYear() === y && payDt.getMonth() === m) {
              const allRecs = getCompanyRecordsForPeriod(comp.id, periodRef);
              const hasAbs = allRecs.some(r => r.dayType === 'absence');
              const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
              let est = 0;
              recs.forEach(r => { est += calculateRecordMetrics(r, comp).gross; });
              est += getMonthlyBonuses(comp, recs.length, hasAbs);
              if (est > 0) addEv(payDt.getDate(), 'expected', `Pagamento previsto: ${comp.name}`, formatCurrency(est, comp.currency || baseCurr), 'normal');
            }
          } else {
            const closeDay = comp.closingDay === 'last' ? daysInMonth : Math.min(daysInMonth, Number(comp.closingDay) || daysInMonth);
            const allRecs = getCompanyRecordsForPeriod(comp.id, finViewDate);
            const hasAbs = allRecs.some(r => r.dayType === 'absence');
            const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
            let est = 0;
            recs.forEach(r => { est += calculateRecordMetrics(r, comp).gross; });
            est += getMonthlyBonuses(comp, recs.length, hasAbs);
            if (est > 0) addEv(closeDay, 'expected', `Salário previsto: ${comp.name}`, formatCurrency(est, comp.currency || baseCurr), 'normal');
          }
        });

        // 2. Salários recebidos
        state.payments.filter(p => p.date && p.date.startsWith(ym)).forEach(p => {
          const c = state.companies.find(x => x.id === p.companyId);
          addEv(Number(p.date.slice(8, 10)), 'received', `Salário recebido: ${c ? c.name : 'Empresa'}`, formatCurrency(p.amount, c ? c.currency : baseCurr), 'done');
        });

        // 3. Contas fixas e vencimentos
        (state.expenses || []).forEach(x => {
          addEv(x.dueDay || 1, 'fixed', `Conta fixa: ${x.name}`, formatCurrency(x.amount, x.currency || baseCurr), 'normal');
        });

        // 4. Parcelas de empréstimos / dívidas
        (fin.debts || []).filter(d => (Number(d.remainingAmount) || 0) > 0).forEach(d => {
          const val = d.installmentAmount > 0 ? d.installmentAmount : d.remainingAmount;
          addEv(d.dueDay || 1, 'debt', `Parcela/Dívida: ${d.name}`, formatCurrency(val, d.currency || baseCurr), 'normal');
        });

        // 5. Despesas programadas e receitas extras do mês
        (fin.transactions || []).filter(t => t.date && t.date.startsWith(ym) && t.type !== 'transfer').forEach(t => {
          if (t.linkedPaymentId) return;
          const isFuture = t.date > todayStr;
          addEv(Number(t.date.slice(8, 10)), t.type === 'income' ? 'received' : 'expense', t.desc, formatCurrency(t.amount, t.currency || baseCurr), isFuture ? 'normal' : 'done');
        });

        // 6. Metas financeiras com prazo no mês
        (fin.goals || []).filter(g => g.targetDate && g.targetDate.startsWith(ym)).forEach(g => {
          const gCurr = normalizeCurrencyCode(g.currency || baseCurr);
          const done = (Number(g.saved) || 0) >= (Number(g.target) || 1);
          addEv(Number(g.targetDate.slice(8, 10)), 'goal', `Meta: ${g.name}`, formatCurrency(g.target, gCurr), done ? 'done' : 'normal');
        });

        // 7. Documentos próximos do vencimento no mês
        try {
          const allDocs = await docsTx('readonly', s => s.getAll()) || [];
          allDocs.filter(d => !d.del && d.val && d.val.startsWith(ym)).forEach(d => {
            addEv(Number(d.val.slice(8, 10)), 'doc', `Doc. vence: ${docNameOf(d)}`, '', 'normal');
          });
        } catch (e) {}

        const headers = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(h => `<div class="font-bold text-slate-500 py-1">${h}</div>`).join('');
        let cells = '';
        for (let i = 0; i < firstDow; i++) cells += '<div></div>';
        for (let d = 1; d <= daysInMonth; d++) {
          const evs = eventsByDay[d] || [];
          const hasRec = evs.some(x => x.kind === 'received' || x.kind === 'expected');
          const hasExp = evs.some(x => x.kind === 'fixed' || x.kind === 'expense');
          const hasDue = evs.some(x => x.kind === 'debt' || x.status === 'overdue');
          const hasGoal = evs.some(x => x.kind === 'goal');
          const hasDoc = evs.some(x => x.kind === 'doc');
          const dots = [
            hasRec ? '<span class="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>' : '',
            hasExp ? '<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>' : '',
            hasDue ? '<span class="w-1.5 h-1.5 rounded-full bg-rose-600"></span>' : '',
            hasGoal ? '<span class="w-1.5 h-1.5 rounded-full bg-blue-600"></span>' : '',
            hasDoc ? '<span class="w-1.5 h-1.5 rounded-full bg-violet-600"></span>' : ''
          ].join('');
          cells += `<div class="rounded-xl border ${evs.length ? 'border-slate-300 bg-white' : 'border-slate-100 bg-slate-50/60'} p-1 min-h-[42px] flex flex-col items-center justify-between">
            <span class="font-semibold text-slate-700">${d}</span>
            <div class="flex gap-0.5">${dots}</div>
          </div>`;
        }
        document.getElementById('fin-calendar-grid').innerHTML = headers + cells;

        const daysSorted = Object.keys(eventsByDay).map(Number).sort((a, b) => a - b);
        const badgeCls = {
          expected: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
          received: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
          fixed: 'bg-amber-50 text-amber-800 border border-amber-200',
          debt: 'bg-rose-50 text-rose-700 border border-rose-200',
          expense: 'bg-amber-50 text-amber-800 border border-amber-200',
          goal: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
          doc: 'bg-violet-50 text-violet-800 border border-violet-200'
        };
        const iconMap = {
          expected: 'clock',
          received: 'check-circle-2',
          fixed: 'receipt',
          debt: 'alert-circle',
          expense: 'shopping-bag',
          goal: 'target',
          doc: 'file-warning'
        };
        document.getElementById('fin-calendar-events').innerHTML = daysSorted.length === 0
          ? '<p class="text-slate-500 text-center py-3">Nenhum evento financeiro neste mês.</p>'
          : daysSorted.map(d => eventsByDay[d].map(ev => {
              const isOverdue = ev.status === 'overdue';
              const isDone = ev.status === 'done';
              const cls = isOverdue ? 'bg-rose-50 text-rose-700 border border-rose-300' : (badgeCls[ev.kind] || 'bg-slate-100 text-slate-700');
              const statusTag = isOverdue ? ' · Atrasado' : (isDone ? ' · Concluído' : '');
              return `
              <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold shrink-0 ${cls}">
                    <i data-lucide="${isOverdue ? 'alert-triangle' : (iconMap[ev.kind] || 'calendar')}" class="w-3 h-3"></i>
                    Dia ${String(d).padStart(2, '0')}
                  </span>
                  <span class="truncate text-slate-800 font-medium">${esc(ev.label)}<span class="text-[10px] font-bold ${isOverdue ? 'text-rose-600' : 'text-emerald-600'}">${statusTag}</span></span>
                </div>
                ${ev.amountText ? `<span class="font-bold tabular-nums money-val shrink-0">${esc(ev.amountText)}</span>` : ''}
              </div>
            `;
            }).join('')).join('');
        lucide.createIcons();
      }


      // ==================== CENTRAL FINANCEIRA INTELIGENTE ====================
      function renderSmartFinanceHub(fin, baseCurr, ymPrefix, incomeByCurr, expenseByCurr, accBals) {
        const container = document.getElementById('fin-smart-hub');
        if (!container) return;
        const nw = computeNetWorthSummary(fin, baseCurr, finViewDate);
        const er = computeEmergencyReserveSummary(fin, baseCurr, finViewDate);
        const todayStr = toLocalDateStr(new Date());

        const invEvMapSmart = {};
        (fin.investmentEvents || []).forEach(ev => { if (ev && ev.id) invEvMapSmart[ev.id] = ev; });
        const receivedIncome = {};
        const yieldsReceivedMap = {};
        state.payments.filter(p => p.date && p.date.startsWith(ymPrefix)).forEach(p => {
          const c = state.companies.find(x => x.id === p.companyId);
          const cur = normalizeCurrencyCode(c ? c.currency : baseCurr);
          receivedIncome[cur] = (receivedIncome[cur] || 0) + (Number(p.amount) || 0);
        });
        (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach(t => {
          const cur = normalizeCurrencyCode(t.currency || baseCurr);
          const role = classifyFinancialTransaction(t, invEvMapSmart);
          if (role === 'income' && !t.linkedPaymentId && t.date <= todayStr) {
            receivedIncome[cur] = (receivedIncome[cur] || 0) + (Number(t.amount) || 0);
          } else if (role === 'investment_yield') {
            yieldsReceivedMap[cur] = (yieldsReceivedMap[cur] || 0) + (Number(t.amount) || 0);
          }
        });

        const realizedExp = {};
        const pendingExp = {};
        (fin.transactions || []).filter(t => {
          const role = classifyFinancialTransaction(t, invEvMapSmart);
          return (role === 'expense' || role === 'financial_fee') && t.date && t.date.startsWith(ymPrefix);
        }).forEach(t => {
          const cur = normalizeCurrencyCode(t.currency || baseCurr);
          const amt = Number(t.amount) || 0;
          if (t.date <= todayStr) realizedExp[cur] = (realizedExp[cur] || 0) + amt;
          else pendingExp[cur] = (pendingExp[cur] || 0) + amt;
        });
        (state.expenses || []).forEach(x => {
          const cur = normalizeCurrencyCode(x.currency || baseCurr);
          pendingExp[cur] = (pendingExp[cur] || 0) + (Number(x.amount) || 0);
        });

        const futureTotal = {};
        new Set([...Object.keys(nw.futureInstallmentsByCurr), ...Object.keys(nw.futureCommitmentsByCurr)]).forEach(c => {
          futureTotal[c] = (nw.futureInstallmentsByCurr[c] || 0) + (nw.futureCommitmentsByCurr[c] || 0);
        });

        const items = [
          ['Saldo atual', formatMultiCurrency(accBals.currentByCurr, baseCurr)],
          ['Receitas previstas', formatMultiCurrency(incomeByCurr, baseCurr)],
          ['Receitas recebidas', formatMultiCurrency(receivedIncome, baseCurr)],
          ['Rendimentos recebidos', formatMultiCurrency(yieldsReceivedMap, baseCurr)],
          ['Despesas realizadas', formatMultiCurrency(realizedExp, baseCurr)],
          ['Despesas pendentes', formatMultiCurrency(pendingExp, baseCurr)],
          ['Compromissos futuros', formatMultiCurrency(futureTotal, baseCurr)],
          ['Dívidas + Cartões', formatMultiCurrency((() => {
            const d = {};
            new Set([...Object.keys(nw.debtsByCurr), ...Object.keys(nw.cardUnpaidByCurr)]).forEach(c => { d[c] = (nw.debtsByCurr[c] || 0) + (nw.cardUnpaidByCurr[c] || 0); });
            return d;
          })(), baseCurr)],
          ['Investimentos', formatMultiCurrency(nw.investmentsByCurr, baseCurr)],
          ['Reserva disponível', formatMultiCurrency(er.reservedByCurr, baseCurr)],
          ['Patrimônio atual', formatMultiCurrency(nw.netWorthByCurr, baseCurr)],
          ['Patrimônio projetado', formatMultiCurrency(nw.projectedNetWorthByCurr, baseCurr)]
        ];
        container.innerHTML = items.map(([lbl, val]) => `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-2">
            <p class="text-[10px] text-slate-500 truncate">${lbl}</p>
            <p class="font-bold text-slate-900 tabular-nums money-val truncate">${val}</p>
          </div>
        `).join('');
      }

      // ==================== CONTROLE DE CARTÕES DE CRÉDITO ====================
      const btnArchToggle = document.getElementById('btn-toggle-archived-accounts');
      if (btnArchToggle) {
        btnArchToggle.addEventListener('click', () => { showArchivedAccounts = !showArchivedAccounts; renderFinanceHub(); });
      }
      const btnArchInvToggle = document.getElementById('btn-toggle-archived-investments');
      if (btnArchInvToggle) {
        btnArchInvToggle.addEventListener('click', () => { showArchivedInvestments = !showArchivedInvestments; renderFinInvestments(); });
      }

      function renderFinCards() {
        const listEl = document.getElementById('fin-cards-list');
        if (!listEl) return;
        const fin = state.finance || {};
        const summary = computeCardsSummary(fin, new Date());
        const cards = Object.values(summary.perCard);
        if (cards.length === 0) {
          listEl.innerHTML = '<p class="text-[11px] text-slate-400 bg-white border border-slate-200 rounded-xl p-3 text-center">Nenhum cartão cadastrado.</p>';
          return;
        }
        listEl.innerHTML = cards.map(item => {
          const { card, currency, limitTotal, usedLimit, availableLimit, invoices } = item;
          const unpaidInvs = invoices.filter(i => i.status !== 'paid' && i.remaining > 0);
          return `<div class="bg-white border border-slate-200 rounded-2xl p-3 space-y-2 text-xs">
            <div class="flex items-center justify-between gap-2">
              <div>
                <p class="font-bold text-slate-900">${esc(card.name)} · ${esc(currency)}</p>
                <p class="text-[10px] text-slate-500">Fecha dia ${esc(card.closingDay)} · Vence dia ${esc(card.dueDay)}</p>
              </div>
              <button type="button" data-del-card="${esc(card.id)}" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
            </div>
            <div class="grid grid-cols-3 gap-1.5 text-[10px]">
              <div class="bg-slate-50 rounded-lg p-1.5"><span class="text-slate-500 block">Limite</span><strong class="money-val">${formatCurrency(limitTotal, currency)}</strong></div>
              <div class="bg-rose-50 rounded-lg p-1.5"><span class="text-rose-700 block">Utilizado</span><strong class="text-rose-700 money-val">${formatCurrency(usedLimit, currency)}</strong></div>
              <div class="bg-emerald-50 rounded-lg p-1.5"><span class="text-emerald-700 block">Disponível</span><strong class="text-emerald-700 money-val">${formatCurrency(availableLimit, currency)}</strong></div>
            </div>
            ${unpaidInvs.length ? `<div class="space-y-1 pt-1 border-t border-slate-100">${unpaidInvs.map(inv => `
              <div class="flex items-center justify-between text-[11px]">
                <span>Fatura ${esc(inv.ym)} (${({ open: 'Aberta', closed: 'Fechada', partial: 'Parcial', overdue: 'Atrasada', paid: 'Paga' })[inv.status] || 'Aberta'} · venc. ${esc(inv.dueDate)})</span>
                <div class="flex items-center gap-2">
                  <strong class="money-val">${formatCurrency(inv.remaining, currency)}</strong>
                  <button type="button" data-pay-card-inv="${esc(card.id)}:${esc(inv.ym)}" class="px-2 py-1 rounded-lg bg-indigo-600 text-white font-bold text-[10px]">Pagar</button>
                </div>
              </div>
            `).join('')}</div>` : '<p class="text-[10px] text-emerald-600 font-semibold">Sem faturas em aberto.</p>'}
          </div>`;
        }).join('');
      }

      document.getElementById('btn-add-card').addEventListener('click', () => {
        document.getElementById('card-name').value = '';
        document.getElementById('card-limit').value = '';
        document.getElementById('card-currency').value = normalizeCurrencyCode((state.finance && state.finance.baseCurrency) || 'JPY');
        document.getElementById('modal-card').classList.remove('hidden');
      });

      document.getElementById('form-card').addEventListener('submit', (e) => {
        e.preventDefault();
        const cardObj = {
          id: `card_${Date.now()}`,
          name: document.getElementById('card-name').value.trim(),
          currency: normalizeCurrencyCode(document.getElementById('card-currency').value),
          limitTotal: Number(document.getElementById('card-limit').value) || 0,
          closingDay: Number(document.getElementById('card-closing-day').value) || 15,
          dueDay: Number(document.getElementById('card-due-day').value) || 10
        };
        const ok = atomicStateUpdate((st) => {
          if (!st.finance) st.finance = getDefaultState().finance;
          if (!Array.isArray(st.finance.cards)) st.finance.cards = [];
          st.finance.cards.push(cardObj);
        });
        if (!ok) return;
        closeModal('modal-card'); renderFinanceHub(); showToast('Cartão cadastrado!', 'success');
      });

      document.getElementById('btn-add-card-purchase').addEventListener('click', () => {
        const cards = (state.finance && state.finance.cards) || [];
        if (!cards.length) { showToast('Cadastre um cartão primeiro.', 'error'); return; }
        document.getElementById('cp-card-id').innerHTML = cards.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.currency)})</option>`).join('');
        document.getElementById('cp-desc').value = '';
        document.getElementById('cp-amount').value = '';
        document.getElementById('cp-installments').value = '1';
        document.getElementById('cp-date').value = toLocalDateStr();
        document.getElementById('modal-card-purchase').classList.remove('hidden');
      });

      document.getElementById('form-card-purchase').addEventListener('submit', (e) => {
        e.preventDefault();
        const cardId = document.getElementById('cp-card-id').value;
        const card = (state.finance.cards || []).find(c => c.id === cardId);
        if (!card) return;
        const cpType = document.getElementById('cp-type') ? document.getElementById('cp-type').value : 'purchase';
        const total = Number(document.getElementById('cp-amount').value) || 0;
        const nInst = cpType === 'purchase' ? Number(document.getElementById('cp-installments').value) : 1;
        const baseDate = document.getElementById('cp-date').value || toLocalDateStr();
        const desc = document.getElementById('cp-desc').value.trim();
        const cat = document.getElementById('cp-category').value.trim() || 'Compras';
        let installmentAmounts;
        try {
          installmentAmounts = splitMoneyIntoInstallments(total, nInst, card.currency);
        } catch (error) {
          showToast(error && error.message ? error.message : 'Revise o valor e a quantidade de parcelas.', 'error');
          return;
        }
        const currencyCode = normalizeCurrencyCode(card.currency);
        const currencyDecimals = (CURRENCY_META[currencyCode] && CURRENCY_META[currencyCode].decimals) || 0;
        const recordedTotal = Number(installmentAmounts.reduce((sum, value) => sum + value, 0).toFixed(currencyDecimals));
        const baseCycle = computeCardCycleYM(baseDate, card.closingDay);
        const ok = atomicStateUpdate((st) => {
          if (!Array.isArray(st.finance.cardPurchases)) st.finance.cardPurchases = [];
          for (let i = 0; i < nInst; i++) {
            const pDate = addMonthsToLocalDateStr(baseDate, i);
            const invYM = addMonthsToLocalDateStr(`${baseCycle}-01`, i).slice(0, 7);
            st.finance.cardPurchases.push({
              id: `cp_${Date.now()}_${i}`,
              cardId,
              type: cpType,
              date: pDate,
              invoiceYM: invYM,
              desc: nInst > 1 ? `${desc} (${i + 1}/${nInst})` : desc,
              category: cat,
              amount: installmentAmounts[i],
              currency: card.currency,
              installmentsTotal: nInst,
              installmentIndex: i + 1
            });
          }
          logFinHistory(`card_${cpType}`, `${card.name}: ${desc}`, null, { origin: 'Cartões', type: cpType, amount: recordedTotal, currency: card.currency, refId: cardId, date: baseDate });
        });
        if (!ok) return;
        closeModal('modal-card-purchase'); renderFinanceHub(); showToast('Compra no cartão registrada!', 'success');
      });

      document.getElementById('form-card-pay').addEventListener('submit', (e) => {
        e.preventDefault();
        const cardId = document.getElementById('cpay-card-id').value;
        const invoiceYM = document.getElementById('cpay-invoice-ym').value;
        const accId = document.getElementById('cpay-account-id').value;
        const amount = Number(document.getElementById('cpay-amount').value) || 0;
        const payDate = document.getElementById('cpay-date').value || toLocalDateStr();
        const card = (state.finance.cards || []).find(c => c.id === cardId);
        if (!card || !accId || !(amount > 0)) return;
        const ok = atomicStateUpdate((st) => {
          if (!Array.isArray(st.finance.cardInvoicePayments)) st.finance.cardInvoicePayments = [];
          const invKey = `${cardId}:${invoiceYM}`;
          st.finance.cardInvoicePayments.push({ id: `cpay_${Date.now()}`, cardId, invoiceYM, accountId: accId, amount, date: payDate });
          st.finance.transactions.push({
            id: `tx_cpay_${Date.now()}`,
            type: 'expense',
            date: payDate,
            desc: `Pagamento fatura ${card.name} (${invoiceYM})`,
            amount,
            category: 'Pagamento de Cartão',
            currency: card.currency,
            accountId: accId,
            cardInvoiceId: invKey
          });
          logFinHistory('card_invoice_payment', `Fatura paga: ${card.name} (${invoiceYM})`, null, {
            origin: 'Cartões', type: 'payment', entityType: 'card', entityId: cardId,
            accountId: accId, amount, currency: card.currency, refId: invKey, date: payDate
          });
        });
        if (!ok) return;
        closeModal('modal-card-pay'); renderFinanceHub(); showToast('Fatura paga sem duplicar despesas!', 'success');
      });

      document.addEventListener('click', (e) => {
        const payBtn = e.target.closest('[data-pay-card-inv]');
        if (payBtn) {
          const [cardId, ym] = payBtn.dataset.payCardInv.split(':');
          const sum = computeCardsSummary(state.finance, new Date());
          const item = sum.perCard[cardId];
          const inv = item && item.invoices.find(i => i.ym === ym);
          const accs = (state.finance.accounts || []).filter(a => !a.archived);
          if (!inv || !accs.length) { showToast('Cadastre uma conta ativa para pagar a fatura.', 'error'); return; }
          document.getElementById('cpay-card-id').value = cardId;
          document.getElementById('cpay-invoice-ym').value = ym;
          document.getElementById('cpay-summary').textContent = `${item.card.name} · Fatura ${ym} · Restante: ${formatCurrency(inv.remaining, item.currency)}`;
          document.getElementById('cpay-account-id').innerHTML = accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.currency)})</option>`).join('');
          document.getElementById('cpay-amount').value = inv.remaining;
          document.getElementById('cpay-date').value = toLocalDateStr();
          document.getElementById('modal-card-pay').classList.remove('hidden');
          return;
        }
        const delCard = e.target.closest('[data-del-card]');
        if (delCard) {
          const cid = delCard.dataset.delCard;
          const card = (state.finance.cards || []).find(c => c.id === cid);
          if (!card) return;
          openConfirm('Mover cartão para lixeira', `Deseja mover o cartão "${card.name}" e suas compras para a lixeira recuperável?`, () => {
            const ok = safeAtomicFinUpdate((st) => {
              const linkedPurchases = (st.finance.cardPurchases || []).filter(p => p.cardId === cid);
              const linkedPayments = (st.finance.cardInvoicePayments || []).filter(p => p.cardId === cid);
              moveToFinTrash('card', card.name, card, { cardPurchases: linkedPurchases, cardInvoicePayments: linkedPayments });
              st.finance.cards = (st.finance.cards || []).filter(c => c.id !== cid);
              st.finance.cardPurchases = (st.finance.cardPurchases || []).filter(p => p.cardId !== cid);
              st.finance.cardInvoicePayments = (st.finance.cardInvoicePayments || []).filter(p => p.cardId !== cid);
            });
            if (!ok) return;
            renderFinanceHub(); showToast('Cartão movido para a lixeira.', 'info');
          });
          return;
        }
        const valBtn = e.target.closest('[data-open-inv-val]');
        if (valBtn) {
          const inv = (state.finance.investments || []).find(i => i.id === valBtn.dataset.openInvVal);
          if (!inv) return;
          document.getElementById('inv-val-id').value = inv.id;
          document.getElementById('inv-val-asset-name').textContent = `${inv.name} (${normalizeCurrencyCode(inv.currency)})`;
          document.getElementById('inv-val-amount').value = getInvestmentCurrentValue(inv);
          document.getElementById('inv-val-date').value = toLocalDateStr();
          document.getElementById('inv-val-note').value = '';
          const invested = Number(inv.investedCapital) || 0;
          const redeemed = Number(inv.redeemedCapital) || 0;
          const hist = Array.isArray(inv.valuations) ? [...inv.valuations].reverse() : [];
          document.getElementById('inv-val-history').innerHTML = hist.length
            ? hist.map(v => {
                const retPct = invested > 0 ? (((Number(v.value) + redeemed - invested) / invested) * 100).toFixed(1) : '0.0';
                return `<div>${v.date}: <strong>${formatCurrency(v.value, inv.currency)}</strong> <span class="text-[10px] text-slate-500">(${retPct}%)</span>${v.note ? ` · ${esc(v.note)}` : ''}</div>`;
              }).join('')
            : '<p>Nenhuma avaliação anterior.</p>';
          document.getElementById('modal-inv-valuation').classList.remove('hidden');
        }
      });

      document.getElementById('form-inv-valuation').addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('inv-val-id').value;
        const val = Number(document.getElementById('inv-val-amount').value) || 0;
        const dt = document.getElementById('inv-val-date').value || toLocalDateStr();
        const note = document.getElementById('inv-val-note').value.trim();
        const ok = atomicStateUpdate((st) => {
          const inv = (st.finance.investments || []).find(i => i.id === id);
          if (!inv) return false;
          const prevVal = getInvestmentCurrentValue(inv);
          if (!Array.isArray(inv.valuations)) inv.valuations = [];
          inv.valuations.push({ date: dt, value: val, note });
          inv.currentValue = val;
          inv.amount = val;
          inv.lastValuationDate = dt;
          logFinHistory('investment_valuation', `Avaliação manual: ${inv.name}`, null, {
            origin: 'Investimentos', type: 'valuation', entityType: 'investment', entityId: inv.id,
            prevValue: prevVal, newValue: val, amount: val, currency: inv.currency, refId: inv.id, date: dt, note
          });
        });
        if (!ok) return;
        closeModal('modal-inv-valuation'); renderFinInvestments(); renderFinanceHub();
        showToast('Avaliação atualizada!', 'success');
      });

      // ==================== RESERVA DE EMERGÊNCIA ====================
      function renderEmergencyReserve() {
        const card = document.getElementById('fin-emergency-reserve-card');
        if (!card) return;
        const fin = state.finance || {};
        const baseCurr = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
        const er = computeEmergencyReserveSummary(fin, baseCurr, new Date());
        document.getElementById('er-monthly-essential').value = er.monthlyEssential || '';
        document.getElementById('er-target-months').value = er.targetMonths || 6;
        document.getElementById('er-monthly-contrib').value = er.monthlyContribution || '';
        document.getElementById('er-progress-badge').textContent = `${er.progressPct.toFixed(0)}%`;
        document.getElementById('er-progress-bar').style.width = `${er.progressPct}%`;
        const resTxt = (Object.keys(er.reservedByCurr).length > 1 && er.reservedFx.ok)
          ? formatCurrency(er.reservedFx.total, baseCurr)
          : formatMultiCurrency(er.reservedByCurr, baseCurr);
        document.getElementById('er-stats-box').innerHTML = `
          <div>Meta (${esc(er.targetMonths)}m): <strong class="money-val">${formatCurrency(er.targetAmount, baseCurr)}</strong></div>
          <div>Reservado: <strong class="text-emerald-700 money-val">${resTxt}</strong></div>
          <div>Falta: <strong class="text-rose-600 money-val">${formatCurrency(er.missing, baseCurr)}</strong></div>
          <div>Previsão: <strong>${er.estimatedMonthsToGoal === 0 ? 'Meta atingida!' : (er.estimatedMonthsToGoal ? `${esc(er.estimatedMonthsToGoal)} mês(es)` : 'Defina aporte')}</strong></div>
        `;
        const entries = (fin.emergencyReserve && fin.emergencyReserve.entries) || [];
        document.getElementById('er-entries-list').innerHTML = entries.map(en => `
          <div class="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
            <span><strong>${esc(en.currency)}</strong> · ${esc(en.note || 'Reserva')}</span>
            <div class="flex items-center gap-2">
              <strong class="money-val">${formatCurrency(en.amount, en.currency)}</strong>
              <button type="button" data-del-er="${esc(en.id)}" class="text-rose-500">×</button>
            </div>
          </div>
        `).join('');
      }

      ['er-monthly-essential', 'er-target-months', 'er-monthly-contrib'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', () => {
          const ok = atomicStateUpdate((st) => {
            if (!st.finance.emergencyReserve) st.finance.emergencyReserve = { monthlyEssential: 0, targetMonths: 6, monthlyContribution: 0, entries: [] };
            st.finance.emergencyReserve.monthlyEssential = Number(document.getElementById('er-monthly-essential').value) || 0;
            st.finance.emergencyReserve.targetMonths = Math.max(1, Number(document.getElementById('er-target-months').value) || 6);
            st.finance.emergencyReserve.monthlyContribution = Number(document.getElementById('er-monthly-contrib').value) || 0;
          });
          if (ok) renderEmergencyReserve();
        });
      });

      const formErEntry = document.getElementById('form-er-entry');
      if (formErEntry) {
        formErEntry.addEventListener('submit', (e) => {
          e.preventDefault();
          const erEntry = {
            id: `er_${Date.now()}`,
            currency: normalizeCurrencyCode(document.getElementById('er-entry-curr').value),
            amount: Number(document.getElementById('er-entry-amount').value) || 0,
            note: document.getElementById('er-entry-note').value.trim(),
            date: toLocalDateStr()
          };
          const ok = atomicStateUpdate((st) => {
            if (!st.finance.emergencyReserve) st.finance.emergencyReserve = { monthlyEssential: 0, targetMonths: 6, monthlyContribution: 0, entries: [] };
            st.finance.emergencyReserve.entries.push(erEntry);
          });
          if (!ok) return;
          document.getElementById('er-entry-amount').value = '';
          document.getElementById('er-entry-note').value = '';
          renderEmergencyReserve(); showToast('Reserva atualizada!', 'success');
        });
      }

      document.addEventListener('click', (e) => {
        const delEr = e.target.closest('[data-del-er]');
        if (delEr && state.finance && state.finance.emergencyReserve) {
          const ok = atomicStateUpdate((st) => {
            st.finance.emergencyReserve.entries = (st.finance.emergencyReserve.entries || []).filter(x => x.id !== delEr.dataset.delEr);
          });
          if (ok) renderEmergencyReserve();
        }
      });

      const _origRenderFinGoals = renderFinGoals;
      renderFinGoals = function () {
        _origRenderFinGoals();
        renderEmergencyReserve();
      };


      // ==================== HISTÓRICO FINANCEIRO ====================
      const btnOpenFinHist = document.getElementById('btn-open-fin-history');
      if (btnOpenFinHist) {
        btnOpenFinHist.addEventListener('click', () => {
          const list = (state.finance && Array.isArray(state.finance.finHistory)) ? state.finance.finHistory : [];
          document.getElementById('fin-history-list').innerHTML = list.length === 0
            ? '<p class="text-center py-6 text-slate-400">Nenhum evento financeiro registrado ainda.</p>'
            : list.map(h => `
                <div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-0.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-slate-800">${esc(h.summary || h.action)}</span>
                    ${h.amount !== null && h.amount !== undefined ? `<span class="font-bold tabular-nums money-val">${formatCurrency(h.amount, h.currency || 'JPY')}</span>` : ''}
                  </div>
                  <p class="text-[10px] text-slate-500">${esc(h.date || (h.at ? h.at.slice(0, 10) : '--'))} · Origem: ${esc(h.origin || 'Minhas Finanças')} · Tipo: ${esc(h.type || h.action)}</p>
                </div>
              `).join('');
          document.getElementById('modal-fin-history').classList.remove('hidden');
        });
      }

      // ==================== CONCILIAÇÃO FINANCEIRA (CSV / OFX) ====================
      let reconciledRows = [];

      function parseStatementText(text, fileName = '') {
        const lower = fileName.toLowerCase();
        const rows = [];
        let invalidDateCount = 0;
        if (lower.endsWith('.ofx') || text.includes('<STMTTRN>')) {
          const blocks = text.split(/<STMTTRN>/i).slice(1);
          blocks.forEach((b, idx) => {
            const getTag = (t) => {
              const m = new RegExp('<' + t + '>([^<\\r\\n]+)', 'i').exec(b);
              return m ? m[1].trim() : '';
            };
            const rawDt = getTag('DTPOSTED').replace(/\D/g, '').slice(0, 8);
            const date = rawDt.length === 8 ? rawDt.slice(0, 4) + '-' + rawDt.slice(4, 6) + '-' + rawDt.slice(6, 8) : '';
            const rawAmt = Number(getTag('TRNAMT').replace(',', '.')) || 0;
            if (rawAmt === 0) return;
            if (typeof isRealISODate !== 'function' || !isRealISODate(date)) {
              invalidDateCount++;
              return;
            }
            const desc = getTag('MEMO') || getTag('NAME') || ('Lançamento OFX ' + (idx + 1));
            rows.push({ id: 'rec_' + idx, date, desc, amount: Math.abs(rawAmt), type: rawAmt >= 0 ? 'income' : 'expense' });
          });
          rows.invalidDateCount = invalidDateCount;
          return rows;
        }
        // CSV (, or ;)
        const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        lines.forEach((line, idx) => {
          const sep = line.includes(';') ? ';' : ',';
          const cols = line.split(sep).map(c => c.replace(/^"|"$/g, '').trim());
          if (cols.length < 3) return;
          if (idx === 0 && /data|date/i.test(cols[0])) return;
          let dateStr = cols[0];
          if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
            const parts = dateStr.split('/');
            dateStr = parts[2] + '-' + parts[1] + '-' + parts[0];
          }
          const desc = cols[1] || ('Item ' + (idx + 1));
          const numStr = cols[2].replace(/[^\d,.-]/g, '').replace(',', '.');
          const rawAmt = Number(numStr);
          if (isNaN(rawAmt) || rawAmt === 0) return;
          if (typeof isRealISODate !== 'function' || !isRealISODate(dateStr)) {
            invalidDateCount++;
            return;
          }
          rows.push({ id: 'rec_' + idx, date: dateStr, desc, amount: Math.abs(rawAmt), type: rawAmt >= 0 ? 'income' : 'expense', category: cols[3] || '' });
        });
        rows.invalidDateCount = invalidDateCount;
        return rows;
      }
      function reconcileStatementEntries(entries, existingTxs, accountId = '') {
        const txs = (existingTxs || []).filter(t => !accountId || t.accountId === accountId);
        return entries.map((en) => {
          const exactMatches = txs.filter(t => t.date === en.date && Math.abs((Number(t.amount) || 0) - en.amount) < 0.01 && t.type === en.type);
          if (exactMatches.length > 1) return { ...en, status: 'duplicate', statusLabel: 'Possível duplicidade' };
          if (exactMatches.length === 1) return { ...en, status: 'matched', statusLabel: 'Correspondente' };
          const sameDateDiffAmt = txs.find(t => t.date === en.date && t.type === en.type && Math.abs((Number(t.amount) || 0) - en.amount) >= 0.01);
          if (sameDateDiffAmt) return { ...en, status: 'amount_diff', statusLabel: `Diferença (Hub: ${sameDateDiffAmt.amount})` };
          if (!en.category) return { ...en, status: 'missing', needsCategory: true, statusLabel: 'Ausente · Sem categoria' };
          return { ...en, status: 'missing', needsCategory: false, statusLabel: 'Ausente no Meu Hub' };
        });
      }

      const btnOpenRec = document.getElementById('btn-open-fin-reconcile');
      if (btnOpenRec) {
        btnOpenRec.addEventListener('click', () => {
          const accs = (state.finance && state.finance.accounts || []).filter(a => !a.archived);
          document.getElementById('rec-account-id').innerHTML = accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.currency)})</option>`).join('');
          reconciledRows = [];
          document.getElementById('rec-summary-strip').classList.add('hidden');
          document.getElementById('rec-items-list').innerHTML = '<p class="text-slate-400 text-center py-4">Selecione um arquivo .csv ou .ofx para comparar.</p>';
          document.getElementById('btn-rec-import-selected').disabled = true;
          document.getElementById('modal-fin-reconcile').classList.remove('hidden');
        });
      }

      const inpRecFile = document.getElementById('input-fin-reconcile-file');
      if (inpRecFile) {
        inpRecFile.addEventListener('change', async (e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!file) return;
          const text = await file.text();
          const parsed = parseStatementText(text, file.name);
          if (parsed.invalidDateCount > 0) {
            showToast(parsed.invalidDateCount + ' lançamento(s) ignorado(s) por conter data inválida ou ausente.', 'warning');
          }
          const accId = document.getElementById('rec-account-id').value;
          reconciledRows = reconcileStatementEntries(parsed, (state.finance && state.finance.transactions) || [], accId);

          const counts = {
            matched: reconciledRows.filter(r => r.status === 'matched').length,
            missing: reconciledRows.filter(r => r.status === 'missing').length,
            amount_diff: reconciledRows.filter(r => r.status === 'amount_diff').length,
            duplicate: reconciledRows.filter(r => r.status === 'duplicate').length
          };
          const strip = document.getElementById('rec-summary-strip');
          strip.classList.remove('hidden');
          strip.innerHTML = `
            <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-1.5 text-center"><strong>${counts.matched}</strong> OK</div>
            <div class="bg-indigo-50 border border-indigo-200 rounded-lg p-1.5 text-center"><strong>${counts.missing}</strong> Ausentes</div>
            <div class="bg-amber-50 border border-amber-200 rounded-lg p-1.5 text-center"><strong>${counts.amount_diff}</strong> Dif. valor</div>
            <div class="bg-rose-50 border border-rose-200 rounded-lg p-1.5 text-center"><strong>${counts.duplicate}</strong> Duplic.</div>
          `;

          const cats = ensureFinCategories();
          document.getElementById('rec-items-list').innerHTML = reconciledRows.length === 0
            ? '<p class="text-rose-600 text-center py-4">Nenhuma movimentação reconhecida no arquivo.</p>'
            : reconciledRows.map((r, idx) => `
                <div class="border border-slate-200 rounded-xl p-2 flex items-center justify-between gap-2">
                  <label class="flex items-center gap-2 min-w-0 flex-1">
                    <input type="checkbox" data-rec-idx="${idx}" ${r.status === 'missing' ? 'checked' : ''} class="rounded" />
                    <div class="min-w-0">
                      <p class="font-bold text-slate-800 truncate">${esc(r.desc)}</p>
                      <p class="text-[10px] text-slate-500">${esc(r.date)} · ${esc(r.statusLabel)}</p>
                    </div>
                  </label>
                  <div class="flex items-center gap-1.5 shrink-0">
                    ${r.status === 'missing' ? `<select data-rec-cat="${idx}" class="border border-slate-200 rounded-lg px-1.5 py-1 text-[10px] bg-white">${(r.type === 'income' ? cats.income : cats.expense).map(c => `<option value="${esc(c)}" ${c === r.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
                    <span class="font-bold tabular-nums ${r.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}">${r.type === 'income' ? '+' : '-'}${esc(r.amount)}</span>
                  </div>
                </div>
              `).join('');
          document.getElementById('btn-rec-import-selected').disabled = reconciledRows.length === 0;
        });
      }

      const btnRecImport = document.getElementById('btn-rec-import-selected');
      if (btnRecImport) {
        btnRecImport.addEventListener('click', () => {
          const accId = document.getElementById('rec-account-id').value;
          const acc = (state.finance.accounts || []).find(a => a.id === accId);
          const curr = normalizeCurrencyCode(acc ? acc.currency : (state.finance.baseCurrency || 'JPY'));
          const checked = Array.from(document.querySelectorAll('[data-rec-idx]:checked')).map(el => Number(el.dataset.recIdx));
          if (!checked.length) { showToast('Selecione ao menos um item para importar.', 'error'); return; }
          const ok = atomicStateUpdate((st) => {
            checked.forEach(idx => {
              const r = reconciledRows[idx];
              if (!r) return;
              const catEl = document.querySelector(`[data-rec-cat="${idx}"]`);
              const cat = catEl ? catEl.value : (r.category || 'Outros');
              st.finance.transactions.push({
                id: `tx_rec_${Date.now()}_${idx}`,
                type: r.type,
                date: r.date,
                desc: r.desc,
                amount: r.amount,
                category: cat,
                currency: curr,
                accountId: accId,
                origin: 'Conciliação CSV/OFX'
              });
              logFinHistory('reconcile_import', `Importado extrato: ${r.desc}`, null, {
                origin: 'Conciliação CSV/OFX', type: r.type, accountId: accId, amount: r.amount, currency: curr, date: r.date
              });
            });
          });
          if (!ok) return;
          closeModal('modal-fin-reconcile'); renderFinanceHub();
          showToast(`${checked.length} lançamento(s) importado(s) após revisão!`, 'success');
        });
      }

      // ==================== LIXEIRA RECUPERÁVEL (FINANÇAS + PONTO) ====================
      function renderFinTrashModal() {
        const listEl = document.getElementById('fin-trash-list');
        if (!listEl) return;
        const finTrash = (state.finance && Array.isArray(state.finance.trash))
          ? state.finance.trash.map(t => ({ ...t, _scope: 'finance' }))
          : [];
        const pontoTrash = Array.isArray(state.trash)
          ? state.trash.map(t => ({ ...t, _scope: 'ponto' }))
          : [];
        const all = [...finTrash, ...pontoTrash].sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
        if (all.length === 0) {
          listEl.innerHTML = '<p class="text-slate-400 text-center py-6">A lixeira está vazia.</p>';
          return;
        }
        listEl.innerHTML = all.map(t => `
          <div class="border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="font-bold text-slate-800 truncate">${esc(t.label || t.entityType)}</p>
              <p class="text-[10px] text-slate-500">${esc(t.entityType)} · Removido em ${t.deletedAt ? new Date(t.deletedAt).toLocaleString('pt-BR') : '--'}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-trash-restore="${esc(t._scope)}:${esc(t.id)}" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700">Restaurar</button>
              <button type="button" data-trash-purge="${esc(t._scope)}:${esc(t.id)}" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 font-bold text-[11px] hover:bg-rose-100">Excluir</button>
            </div>
          </div>
        `).join('');
      }

      const btnOpenTrash = document.getElementById('btn-open-fin-trash');
      if (btnOpenTrash) {
        btnOpenTrash.addEventListener('click', () => {
          renderFinTrashModal();
          document.getElementById('modal-fin-trash').classList.remove('hidden');
        });
      }

      document.addEventListener('click', (e) => {
        const restBtn = e.target.closest('[data-trash-restore]');
        if (restBtn) {
          const [scope, trId] = restBtn.dataset.trashRestore.split(':');
          const hasIdCollision = (list, item) => {
            if (!item || item.id === undefined || item.id === null) return true;
            return (Array.isArray(list) ? list : []).some(existing => existing && existing.id === item.id);
          };
          const hasLinkedIdCollision = (list, items) => {
            const candidates = Array.isArray(items) ? items : [];
            const ids = new Set();
            for (const item of candidates) {
              if (!item || item.id === undefined || item.id === null || ids.has(item.id)) return true;
              ids.add(item.id);
              if (hasIdCollision(list, item)) return true;
            }
            return false;
          };
          if (scope === 'finance') {
            const entry = (state.finance.trash || []).find(x => x.id === trId);
            if (!entry || !entry.item || typeof entry.item !== 'object') return;
            const ok = safeAtomicFinUpdate((st) => {
              const collections = {
                transaction: 'transactions',
                investment: 'investments',
                goal: 'goals',
                otherAsset: 'otherAssets',
                debt: 'debts',
                card: 'cards'
              };
              const collectionName = collections[entry.entityType];
              if (!collectionName) return false;
              if (!Array.isArray(st.finance[collectionName])) st.finance[collectionName] = [];
              if (hasIdCollision(st.finance[collectionName], entry.item)) return false;
              if (entry.entityType === 'investment') {
                if (!entry.extra || typeof entry.extra !== 'object' || Array.isArray(entry.extra) ||
                    !Array.isArray(entry.extra.investmentEvents)) return false;
                const isVersion2 = entry.extra.version === 2;
                if (entry.extra.version !== undefined && !isVersion2) return false;
                if (!isVersion2 && (
                    entry.extra.investmentOperations !== undefined ||
                    entry.extra.investmentQuotes !== undefined ||
                    entry.extra.investmentCorporateActions !== undefined
                )) return false;
                const events = entry.extra.investmentEvents;
                const operations = isVersion2 ? entry.extra.investmentOperations : [];
                const quotes = isVersion2 ? entry.extra.investmentQuotes : [];
                const corporateActions = isVersion2 ? entry.extra.investmentCorporateActions : [];
                if (!Array.isArray(operations) || !Array.isArray(quotes) || !Array.isArray(corporateActions)) return false;
                const linkedCollections = [
                  { name: 'investmentEvents', items: events },
                  { name: 'investmentOperations', items: operations },
                  { name: 'investmentQuotes', items: quotes },
                  { name: 'investmentCorporateActions', items: corporateActions }
                ];
                for (const collection of linkedCollections) {
                  if (collection.items.some(item => !item || item.investmentId !== entry.item.id)) return false;
                  if (!Array.isArray(st.finance[collection.name])) st.finance[collection.name] = [];
                  if (hasLinkedIdCollision(st.finance[collection.name], collection.items)) return false;
                }
                st.finance.investmentEvents.push(...events);
                st.finance.investmentOperations.push(...operations);
                st.finance.investmentQuotes.push(...quotes);
                st.finance.investmentCorporateActions.push(...corporateActions);
              } else if (entry.entityType === 'card') {
                if (!entry.extra || typeof entry.extra !== 'object' ||
                    !Array.isArray(entry.extra.cardPurchases) || !Array.isArray(entry.extra.cardInvoicePayments)) return false;
                const purchases = entry.extra.cardPurchases;
                const payments = entry.extra.cardInvoicePayments;
                if (!Array.isArray(st.finance.cardPurchases)) st.finance.cardPurchases = [];
                if (!Array.isArray(st.finance.cardInvoicePayments)) st.finance.cardInvoicePayments = [];
                if (hasLinkedIdCollision(st.finance.cardPurchases, purchases) ||
                    hasLinkedIdCollision(st.finance.cardInvoicePayments, payments)) return false;
                if (purchases.some(item => item.cardId !== entry.item.id) ||
                    payments.some(item => item.cardId !== entry.item.id)) return false;
                st.finance.cardPurchases.push(...purchases);
                st.finance.cardInvoicePayments.push(...payments);
              }
              st.finance[collectionName].push(entry.item);
              st.finance.trash = (st.finance.trash || []).filter(x => x.id !== trId);
              logFinHistory('restore_from_trash', `Restaurado da lixeira: ${entry.label}`, entry.item, {
                origin: 'Lixeira',
                type: 'restore',
                entityType: entry.entityType,
                entityId: entry.item.id
              });
            });
            if (!ok) {
              showToast('Não foi possível restaurar: já existe um registro com o mesmo identificador ou há dados relacionados inconsistentes. O item continua na lixeira.', 'error');
              return;
            }
            renderFinTrashModal();
            renderFinanceHub();
            if (typeof renderDashboard === 'function') renderDashboard();
            showToast('Item restaurado com sucesso!', 'success');
          } else if (scope === 'ponto') {
            const entry = (state.trash || []).find(x => x.id === trId);
            if (!entry || !entry.item || typeof entry.item !== 'object') return;
            const ok = safeAtomicFinUpdate((st) => {
              if (entry.entityType === 'company') {
                if (!entry.extra || typeof entry.extra !== 'object' ||
                    !Array.isArray(entry.extra.records) || !Array.isArray(entry.extra.payments)) return false;
                const records = entry.extra.records;
                const payments = entry.extra.payments;
                const hasPackageVersion = Object.prototype.hasOwnProperty.call(entry.extra, 'version');
                if (hasPackageVersion && entry.extra.version !== 2) return false;
                const isVersion2 = entry.extra.version === 2;
                if (!isVersion2 && (
                    entry.extra.paymentConferences !== undefined ||
                    entry.extra.payslipStatements !== undefined ||
                    entry.extra.financeTransactions !== undefined
                )) return false;
                if (isVersion2 && (
                    !Array.isArray(entry.extra.paymentConferences) ||
                    !Array.isArray(entry.extra.payslipStatements) ||
                    !Array.isArray(entry.extra.financeTransactions)
                )) return false;
                // Legacy company trash entries predate the extended package and contain only records/payments.
                const conferences = isVersion2 ? entry.extra.paymentConferences : [];
                const payslipStatements = isVersion2 ? entry.extra.payslipStatements : [];
                const financeTransactions = isVersion2 ? entry.extra.financeTransactions : [];
                const paymentIds = new Set(payments.map(item => item && item.id));
                if (hasIdCollision(st.companies, entry.item) ||
                    hasLinkedIdCollision(st.records, records) ||
                    hasLinkedIdCollision(st.payments, payments) ||
                    hasLinkedIdCollision(st.paymentConferences || [], conferences) ||
                    hasLinkedIdCollision(st.payslipStatements || [], payslipStatements) ||
                    hasLinkedIdCollision((st.finance && st.finance.transactions) || [], financeTransactions)) return false;
                if (records.some(item => item.companyId !== entry.item.id) ||
                    payments.some(item => item.companyId !== entry.item.id) ||
                    conferences.some(item => item.companyId !== entry.item.id) ||
                    payslipStatements.some(item => item.companyId !== entry.item.id) ||
                    financeTransactions.some(item => !item.linkedPaymentId || !paymentIds.has(item.linkedPaymentId))) return false;
                if (!Array.isArray(st.paymentConferences)) st.paymentConferences = [];
                if (!Array.isArray(st.payslipStatements)) st.payslipStatements = [];
                if (!st.finance || typeof st.finance !== 'object') st.finance = {};
                if (!Array.isArray(st.finance.transactions)) st.finance.transactions = [];
                st.companies.push(entry.item);
                st.records.push(...records);
                st.payments.push(...payments);
                st.paymentConferences.push(...conferences);
                st.payslipStatements.push(...payslipStatements);
                st.finance.transactions.push(...financeTransactions);
              } else if (entry.entityType === 'ponto_record') {
                if (hasIdCollision(st.records, entry.item) ||
                    !(st.companies || []).some(company => company.id === entry.item.companyId)) return false;
                st.records.push(entry.item);
              } else if (entry.entityType === 'dependent') {
                if (hasIdCollision(st.dependents, entry.item)) return false;
                if (!Array.isArray(st.dependents)) st.dependents = [];
                st.dependents.push(entry.item);
              } else if (entry.entityType === 'fixed_expense') {
                if (hasIdCollision(st.expenses, entry.item)) return false;
                if (!Array.isArray(st.expenses)) st.expenses = [];
                st.expenses.push(entry.item);
              } else {
                return false;
              }
              st.trash = (st.trash || []).filter(x => x.id !== trId);
              if (typeof logHistory === 'function') {
                logHistory(entry.entityType === 'company' ? entry.item.id : (entry.item.companyId || 'geral'),
                  'Restauração', `Restaurado da lixeira: ${entry.label}`, entry.item, entry.item.id);
              }
            });
            if (!ok) {
              showToast('Não foi possível restaurar: já existe um registro com o mesmo identificador ou há dados relacionados inconsistentes. O item continua na lixeira.', 'error');
              return;
            }
            renderFinTrashModal();
            if (typeof renderHome === 'function') renderHome();
            if (typeof renderDashboard === 'function') renderDashboard();
            showToast('Registro restaurado!', 'success');
          }
          return;
        }
        const purgeBtn = e.target.closest('[data-trash-purge]');
        if (purgeBtn) {
          const [scope, trId] = purgeBtn.dataset.trashPurge.split(':');
          // Usa a confirmação nativa do navegador para evitar empilhar dois modais
          // customizados (Lixeira + confirmação), que podem bloquear os cliques no Android.
          const confirmed = window.confirm('Exclusão definitiva\\n\\nEsta ação apagará o item permanentemente e não poderá ser desfeita. Continuar?');
          if (!confirmed) return;
          const ok = safeAtomicFinUpdate((st) => {
            if (scope === 'finance') {
              const entry = (st.finance.trash || []).find(x => x.id === trId);
              st.finance.trash = (st.finance.trash || []).filter(x => x.id !== trId);
              if (entry) {
                logFinHistory('permanent_delete', `Exclusão definitiva: ${entry.label}`, null, {
                  origin: 'Lixeira',
                  type: 'permanent_delete',
                  entityType: entry.entityType,
                  entityId: entry.item && entry.item.id
                });
              }
            } else {
              const entry = (st.trash || []).find(x => x.id === trId);
              if (entry && entry.entityType === 'ponto_record' && entry.item && typeof removeDailyReportPhoto === 'function') {
                removeDailyReportPhoto(entry.item.id);
              }
              st.trash = (st.trash || []).filter(x => x.id !== trId);
            }
          });
          if (!ok) return;
          renderFinTrashModal();
          showToast('Item excluído definitivamente.', 'info');
        }
      });


      // ==================== CENTRAL DE HOLERITES (CADASTRO MANUAL) ====================
      let editingPayslipStatementId = null;
      let editingPayslipSnapshot = null;
      let payslipPontoImportSnapshot = null;

      function createPayslipLineId(prefix = 'psl') {
        const cryptoApi = typeof window !== 'undefined' ? window.crypto : null;
        if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return prefix + '_' + cryptoApi.randomUUID();
        if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
          throw new Error('Gerador criptográfico de identificadores indisponível neste navegador.');
        }
        const bytes = new Uint8Array(16);
        cryptoApi.getRandomValues(bytes);
        return prefix + '_' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      }

      function getPayslipCompanySnapshot(company) {
        return {
          companyId: company.id,
          companyNameSnapshot: String(company.name || ''),
          employmentTypeSnapshot: company.employmentType === 'outsourced' ? 'outsourced' : 'direct',
          staffingAgencySnapshot: company.employmentType === 'outsourced' ? String(company.staffingAgency || '') : ''
        };
      }

      function updatePayslipCompanySnapshot() {
        const select = document.getElementById('payslip-company');
        const currencySelect = document.getElementById('payslip-currency');
        const label = document.getElementById('payslip-company-snapshot');
        if (!select || !label) return;
        const company = (state.companies || []).find(item => item.id === select.value);
        const snapshot = editingPayslipSnapshot && editingPayslipSnapshot.companyId === select.value
          ? editingPayslipSnapshot
          : (company ? getPayslipCompanySnapshot(company) : null);
        if (!snapshot) {
          label.textContent = 'Selecione uma empresa para registrar o holerite.';
          return;
        }
        const employmentLabel = snapshot.employmentTypeSnapshot === 'outsourced'
          ? 'Terceirizado' + (snapshot.staffingAgencySnapshot ? ' · ' + snapshot.staffingAgencySnapshot : '')
          : 'Contratação direta';
        label.textContent = (snapshot.companyNameSnapshot || 'Empresa') + ' · ' + employmentLabel;
        if (currencySelect && (!editingPayslipStatementId || !editingPayslipSnapshot || editingPayslipSnapshot.companyId !== select.value)) {
          currencySelect.value = normalizeCurrencyCode(company ? company.currency : 'JPY');
        }
      }

      function addPayslipLine(kind, item = {}) {
        const container = document.getElementById(kind === 'earning' ? 'payslip-earnings-list' : 'payslip-deductions-list');
        if (!container) return;
        if (container.querySelectorAll('[data-payslip-line]').length >= 100) {
          showToast('Limite de 100 linhas por seção atingido.', 'warning');
          return;
        }
        const row = document.createElement('div');
        row.className = 'grid grid-cols-[minmax(0,1fr)_112px_32px] gap-1.5 items-center';
        row.dataset.payslipLine = kind;
        row.dataset.lineId = item.id || createPayslipLineId();
        row.dataset.source = item.source === 'ponto' || item.source === 'editado' ? item.source : 'manual';
        if (item.importedAmount !== undefined && Number.isFinite(Number(item.importedAmount))) {
          row.dataset.importedAmount = String(Number(item.importedAmount));
        }
        const amount = Number(item.amount);
        const sourceLabel = row.dataset.source === 'ponto' ? 'Importado do Ponto'
          : row.dataset.source === 'editado' ? 'Editado após importação' : 'Preenchimento manual';
        const sourceClass = row.dataset.source === 'ponto' ? 'text-indigo-600'
          : row.dataset.source === 'editado' ? 'text-amber-700' : 'text-slate-400';
        row.innerHTML = `
          <div class="min-w-0">
            <span data-payslip-source-label class="block text-[9px] font-semibold ${sourceClass} mb-0.5">${sourceLabel}</span>
            <input type="text" data-payslip-line-desc maxlength="120" value="${esc(item.description || '')}" placeholder="${kind === 'earning' ? 'Ex.: Salário base' : 'Ex.: Imposto / seguro'}" class="min-w-0 w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-xs" />
          </div>
          <input type="number" data-payslip-line-amount min="0" max="1000000000000" step="0.01" value="${Number.isFinite(amount) && amount > 0 ? amount : ''}" placeholder="0.00" class="w-full bg-white border border-slate-300 rounded-lg px-2 py-2 text-xs text-right tabular-nums" />
          <button type="button" data-remove-payslip-line title="Remover linha" aria-label="Remover linha" class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>
        `;
        container.appendChild(row);
        if (typeof lucide !== 'undefined') lucide.createIcons();
        updatePayslipPreview();
      }

      function collectPayslipLines(kind) {
        const container = document.getElementById(kind === 'earning' ? 'payslip-earnings-list' : 'payslip-deductions-list');
        const rows = [];
        for (const row of Array.from(container ? container.querySelectorAll('[data-payslip-line]') : [])) {
          const description = String(row.querySelector('[data-payslip-line-desc]')?.value || '').trim();
          const rawAmount = String(row.querySelector('[data-payslip-line-amount]')?.value || '').trim();
          if (!description && !rawAmount) continue;
          if (!description) return { ok: false, error: 'Preencha a descrição de todas as linhas com valor.' };
          if (!rawAmount) return { ok: false, error: 'Preencha o valor de todas as linhas.' };
          const amount = Number(rawAmount);
          if (!Number.isFinite(amount) || amount < 0 || amount > 1000000000000) {
            return { ok: false, error: 'Há um valor inválido em uma das linhas.' };
          }
          rows.push({
            id: row.dataset.lineId || createPayslipLineId(),
            description,
            amount: Math.round(amount * 100) / 100,
            source: row.dataset.source === 'ponto' || row.dataset.source === 'editado' ? row.dataset.source : 'manual',
            ...(row.dataset.importedAmount !== undefined ? { importedAmount: Number(row.dataset.importedAmount) } : {})
          });
        }
        return { ok: true, rows };
      }


      function buildPayslipPontoImport(companyId, referenceMonth) {
        const company = (state.companies || []).find(item => item.id === companyId);
        if (!company) return { ok: false, error: 'Selecione uma empresa válida.' };
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(referenceMonth || '')) {
          return { ok: false, error: 'Informe um mês de referência válido.' };
        }
        const [year, month] = referenceMonth.split('-').map(Number);
        const periodRef = new Date(year, month - 1, 1, 12, 0, 0);
        const records = getCompanyRecordsForPeriod(companyId, periodRef);
        const hasAbsence = records.some(item => item.dayType === 'absence');
        const completed = records.filter(item => item && item.dayType !== 'off' && item.dayType !== 'absence' && item.start && item.end);
        if (!completed.length) {
          return { ok: false, error: 'Não há registros de ponto concluídos para essa empresa e período.' };
        }

        const totals = {
          normalMin: 0, overtimeMin: 0, nightMin: 0,
          basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0
        };
        const workedDates = new Set();
        completed.forEach(record => {
          const metrics = calculateRecordMetrics(record, company);
          totals.normalMin += Number(metrics.normalMin) || 0;
          totals.overtimeMin += Number(metrics.overtimeMin) || 0;
          totals.nightMin += Number(metrics.nightMin) || 0;
          totals.basePay += Number(metrics.basePay) || 0;
          totals.otExtraPay += Number(metrics.otExtraPay) || 0;
          totals.nightExtraPay += Number(metrics.nightExtraPay) || 0;
          totals.weekendExtraPay += Number(metrics.weekendExtraPay) || 0;
          const date = new Date(record.start);
          if (!Number.isNaN(date.getTime())) workedDates.add(toLocalDateStr(date));
        });
        const monthlyBonuses = Number(getMonthlyBonuses(company, completed.length, hasAbsence)) || 0;
        const roundMoney = value => Math.round((Number(value) || 0) * 100) / 100;
        const earnings = [
          { description: `Remuneração das horas trabalhadas (${formatHours(totals.normalMin + totals.overtimeMin)})`, amount: roundMoney(totals.basePay) },
          { description: `Adicional de horas extras (${formatHours(totals.overtimeMin)})`, amount: roundMoney(totals.otExtraPay) },
          { description: `Adicional noturno (${formatHours(totals.nightMin)})`, amount: roundMoney(totals.nightExtraPay) },
          { description: 'Adicional de fim de semana', amount: roundMoney(totals.weekendExtraPay) },
          { description: 'Benefícios e adicionais mensais', amount: roundMoney(monthlyBonuses) }
        ].filter(item => item.amount > 0);

        if (!earnings.length) {
          return { ok: false, error: 'Os registros foram encontrados, mas não há valores calculáveis. Confira a remuneração e as regras cadastradas na empresa.' };
        }
        const { start, end } = getPeriodRange(periodRef, company.closingDay);
        const gross = earnings.reduce((sum, item) => sum + item.amount, 0);
        return {
          ok: true,
          earnings,
          snapshot: {
            source: 'ponto',
            companyId,
            currency: normalizeCurrencyCode(company.currency || 'JPY'),
            referenceMonth,
            importedAt: new Date().toISOString(),
            periodStart: toLocalDateStr(start),
            periodEnd: toLocalDateStr(end),
            completedRecords: completed.length,
            workedDays: workedDates.size,
            absenceRecords: records.filter(item => item.dayType === 'absence').length,
            normalMinutes: Math.round(totals.normalMin),
            overtimeMinutes: Math.round(totals.overtimeMin),
            nightMinutes: Math.round(totals.nightMin),
            grossFromPonto: roundMoney(gross)
          }
        };
      }

      function renderPayslipPontoImportStatus() {
        const status = document.getElementById('payslip-ponto-import-status');
        if (!status) return;
        if (!payslipPontoImportSnapshot) {
          status.textContent = 'Importação opcional: os proventos atuais serão substituídos; os descontos serão preservados.';
          return;
        }
        const date = new Date(payslipPontoImportSnapshot.importedAt || '');
        const dateLabel = Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pt-BR');
        const selectedCompany = document.getElementById('payslip-company')?.value || '';
        const selectedMonth = document.getElementById('payslip-month')?.value || '';
        const selectedCurrency = normalizeCurrencyCode(document.getElementById('payslip-currency')?.value || 'JPY');
        const company = (state.companies || []).find(item => item.id === selectedCompany);
        const companyCurrency = company ? normalizeCurrencyCode(company.currency || 'JPY') : '';
        const currencyMismatch = Boolean(payslipPontoImportSnapshot.currency) &&
          (selectedCurrency !== payslipPontoImportSnapshot.currency || (companyCurrency && companyCurrency !== payslipPontoImportSnapshot.currency));
        const stale = selectedCompany !== payslipPontoImportSnapshot.companyId ||
          selectedMonth !== payslipPontoImportSnapshot.referenceMonth || currencyMismatch;
        status.textContent = stale
          ? `Importação anterior: ${payslipPontoImportSnapshot.referenceMonth || 'período não informado'} · ${payslipPontoImportSnapshot.workedDays || 0} dias. Empresa, mês ou moeda divergente; confira a moeda e importe novamente para atualizar os proventos.`
          : `Ponto importado: ${payslipPontoImportSnapshot.workedDays || 0} dias · ${formatHours((payslipPontoImportSnapshot.normalMinutes || 0) + (payslipPontoImportSnapshot.overtimeMinutes || 0))} · ${payslipPontoImportSnapshot.completedRecords || 0} registros concluídos · ${payslipPontoImportSnapshot.currency || selectedCurrency}${dateLabel ? ' · ' + dateLabel : ''}. Valores continuam editáveis.`;
      }

      function importPayslipPontoData() {
        const companyId = document.getElementById('payslip-company')?.value || '';
        const month = document.getElementById('payslip-month')?.value || '';
        const company = (state.companies || []).find(item => item.id === companyId);
        const result = buildPayslipPontoImport(companyId, month);
        if (!result.ok) {
          showToast(result.error, 'info');
          return;
        }
        const companyCurrency = normalizeCurrencyCode(company.currency || 'JPY');
        const currencySelect = document.getElementById('payslip-currency');
        const supportedCurrency = Array.from(currencySelect?.options || []).some(option => option.value === companyCurrency);
        if (!supportedCurrency) {
          showToast(`A moeda ${companyCurrency} da empresa não está disponível no cadastro de holerite. Preencha os valores manualmente para evitar conversão incorreta.`, 'error');
          return;
        }
        if (normalizeCurrencyCode(currencySelect.value || 'JPY') !== companyCurrency) {
          if (!window.confirm(`Os valores importados do Ponto estão em ${companyCurrency}. Deseja alterar a moeda do holerite para ${companyCurrency} antes de importar?`)) return;
          currencySelect.value = companyCurrency;
        }
        const existing = collectPayslipLines('earning');
        if (existing.ok && existing.rows.length && !window.confirm('A importação substituirá os proventos preenchidos atualmente. Os descontos serão mantidos. Deseja continuar?')) {
          return;
        }
        const container = document.getElementById('payslip-earnings-list');
        if (!container) return;
        container.innerHTML = '';
        result.earnings.forEach(item => addPayslipLine('earning', {
          ...item,
          source: 'ponto',
          importedAmount: item.amount
        }));
        payslipPontoImportSnapshot = result.snapshot;
        renderPayslipPontoImportStatus();
        updatePayslipPreview();
        showToast('Dados do Ponto importados. Revise e ajuste os proventos antes de salvar.', 'success');
      }

      function updatePayslipPreview() {
        const currency = normalizeCurrencyCode(document.getElementById('payslip-currency')?.value || 'JPY');
        const earnings = collectPayslipLines('earning');
        const deductions = collectPayslipLines('deduction');
        const gross = earnings.ok ? earnings.rows.reduce((sum, item) => sum + item.amount, 0) : 0;
        const deductionTotal = deductions.ok ? deductions.rows.reduce((sum, item) => sum + item.amount, 0) : 0;
        const net = gross - deductionTotal;
        const grossEl = document.getElementById('payslip-preview-gross');
        const deductionsEl = document.getElementById('payslip-preview-deductions');
        const netEl = document.getElementById('payslip-preview-net');
        if (grossEl) grossEl.textContent = formatCurrency(gross, currency);
        if (deductionsEl) deductionsEl.textContent = formatCurrency(deductionTotal, currency);
        if (netEl) {
          netEl.textContent = formatCurrency(net, currency);
          netEl.classList.toggle('text-rose-600', net < 0);
          netEl.classList.toggle('text-emerald-700', net >= 0);
        }
      }

      function openPayslipStatementModal(record = null) {
        const companies = Array.isArray(state.companies) ? state.companies : [];
        if (!companies.length) {
          showToast('Cadastre uma empresa no Meu Ponto antes de registrar um holerite.', 'info');
          return;
        }
        editingPayslipStatementId = record ? record.id : null;
        payslipPontoImportSnapshot = record && record.pontoImportSnapshot ? { ...record.pontoImportSnapshot } : null;
        editingPayslipSnapshot = record ? {
          companyId: record.companyId,
          companyNameSnapshot: record.companyNameSnapshot || record.companyName || '',
          employmentTypeSnapshot: record.employmentTypeSnapshot === 'outsourced' ? 'outsourced' : 'direct',
          staffingAgencySnapshot: record.staffingAgencySnapshot || ''
        } : null;

        const select = document.getElementById('payslip-company');
        const options = companies.map(company => `<option value="${esc(company.id)}">${esc(company.name || 'Empresa')}</option>`);
        if (record && !companies.some(company => company.id === record.companyId)) {
          options.unshift(`<option value="${esc(record.companyId)}">${esc(record.companyNameSnapshot || 'Empresa arquivada')}</option>`);
        }
        select.innerHTML = options.join('');
        select.value = record ? record.companyId : companies[0].id;
        const localNow = new Date();
        const localMonth = localNow.getFullYear() + '-' + String(localNow.getMonth() + 1).padStart(2, '0');
        document.getElementById('payslip-month').value = record && /^\d{4}-\d{2}$/.test(record.referenceMonth || '')
          ? record.referenceMonth
          : localMonth;
        document.getElementById('payslip-payment-date').value = record && record.paymentDate ? record.paymentDate : '';
        document.getElementById('payslip-currency').value = normalizeCurrencyCode(record ? record.currency : companies[0].currency);
        document.getElementById('payslip-notes').value = record ? (record.notes || '') : '';
        document.getElementById('payslip-modal-title').textContent = record ? 'Editar holerite' : 'Novo holerite';
        document.getElementById('payslip-earnings-list').innerHTML = '';
        document.getElementById('payslip-deductions-list').innerHTML = '';

        const earnings = record && Array.isArray(record.earnings) ? record.earnings : [{ description: '', amount: '' }];
        const deductions = record && Array.isArray(record.deductions) ? record.deductions : [{ description: '', amount: '' }];
        earnings.forEach(item => addPayslipLine('earning', item));
        deductions.forEach(item => addPayslipLine('deduction', item));
        updatePayslipCompanySnapshot();
        if (record) document.getElementById('payslip-currency').value = normalizeCurrencyCode(record.currency);
        renderPayslipPontoImportStatus();
        document.getElementById('modal-payslip-statement').classList.remove('hidden');
        if (typeof lucide !== 'undefined') lucide.createIcons();
        updatePayslipPreview();
      }

      function renderFinPayslips() {
        const list = document.getElementById('fin-payslips-list');
        if (!list) return;
        const items = Array.isArray(state.payslipStatements) ? [...state.payslipStatements] : [];
        items.sort((a, b) => (b.referenceMonth || '').localeCompare(a.referenceMonth || '') || (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
        if (!items.length) {
          list.innerHTML = `
            <div class="bg-white border border-dashed border-slate-300 rounded-2xl p-6 text-center space-y-2">
              <div class="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto"><i data-lucide="file-text" class="w-5 h-5"></i></div>
              <p class="text-sm font-semibold text-slate-700">Nenhum holerite cadastrado ainda.</p>
              <p class="text-[11px] text-slate-500">Cadastre manualmente o demonstrativo para acompanhar proventos, descontos e líquido recebido.</p>
            </div>`;
          if (typeof lucide !== 'undefined') lucide.createIcons();
          return;
        }
        list.innerHTML = items.map(item => {
          const currency = normalizeCurrencyCode(item.currency || 'JPY');
          const month = /^\d{4}-\d{2}$/.test(item.referenceMonth || '')
            ? new Date(Number(item.referenceMonth.slice(0, 4)), Number(item.referenceMonth.slice(5, 7)) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
            : esc(item.referenceMonth || 'Sem referência');
          const employment = item.employmentTypeSnapshot === 'outsourced'
            ? 'Terceirizado' + (item.staffingAgencySnapshot ? ' · ' + esc(item.staffingAgencySnapshot) : '')
            : 'Contratação direta';
          return `
            <article class="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <h4 class="font-bold text-slate-900 text-sm truncate">${esc(item.companyNameSnapshot || 'Empresa')}</h4>
                  <p class="text-[11px] text-slate-500 capitalize">${month} · ${employment}</p>
                  ${item.paymentDate ? `<p class="text-[10px] text-slate-400">Pagamento: ${esc(item.paymentDate)}</p>` : ''}
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" data-print-payslip="${esc(item.id)}" title="Gerar PDF do holerite" aria-label="Gerar PDF do holerite" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation rounded-xl text-indigo-600 hover:bg-indigo-50"><i data-lucide="file-down" class="w-5 h-5 pointer-events-none"></i></button>
                  <button type="button" data-edit-payslip="${esc(item.id)}" title="Editar holerite" aria-label="Editar holerite" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation rounded-xl text-slate-500 hover:bg-slate-100"><i data-lucide="pencil" class="w-5 h-5 pointer-events-none"></i></button>
                  <button type="button" data-delete-payslip="${esc(item.id)}" title="Excluir holerite" aria-label="Excluir holerite" class="w-11 h-11 inline-flex items-center justify-center shrink-0 touch-manipulation rounded-xl text-rose-500 hover:bg-rose-50"><i data-lucide="trash-2" class="w-5 h-5 pointer-events-none"></i></button>
                </div>
              </div>
              <div class="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2">
                <div><p class="text-[10px] text-slate-500">Bruto</p><strong class="block text-xs text-slate-800 tabular-nums">${formatCurrency(item.grossTotal, currency)}</strong></div>
                <div><p class="text-[10px] text-slate-500">Descontos</p><strong class="block text-xs text-rose-600 tabular-nums">${formatCurrency(item.deductionsTotal, currency)}</strong></div>
                <div><p class="text-[10px] text-slate-500">Líquido</p><strong class="block text-xs text-emerald-700 tabular-nums">${formatCurrency(item.netTotal, currency)}</strong></div>
              </div>
              ${item.notes ? `<p class="text-[11px] text-slate-500 border-t border-slate-100 pt-2">${esc(item.notes)}</p>` : ''}
            </article>`;
        }).join('');
        if (typeof lucide !== 'undefined') lucide.createIcons();
      }

      function generatePayslipPdf(record) {
        if (!record || typeof record !== 'object') {
          showToast('Não foi possível localizar este holerite.', 'error');
          return;
        }
        const currency = normalizeCurrencyCode(record.currency || 'JPY');
        const month = /^\\d{4}-\\d{2}$/.test(record.referenceMonth || '')
          ? new Date(Number(record.referenceMonth.slice(0, 4)), Number(record.referenceMonth.slice(5, 7)) - 1, 1)
              .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
          : String(record.referenceMonth || 'Sem referência');
        const company = String(record.companyNameSnapshot || 'Empresa');
        const employment = record.employmentTypeSnapshot === 'outsourced'
          ? 'Terceirizado' + (record.staffingAgencySnapshot ? ' · ' + String(record.staffingAgencySnapshot) : '')
          : 'Contratação direta';
        const dateLabel = record.paymentDate
          ? new Date(record.paymentDate + 'T00:00:00').toLocaleDateString('pt-BR')
          : 'Não informada';
        const renderRows = (rows) => (Array.isArray(rows) ? rows : []).map(item => `
          <tr><td>${esc(item.description || '')}</td><td class="amount">${esc(formatCurrency(Number(item.amount) || 0, currency))}</td></tr>
        `).join('') || '<tr><td colspan="2" class="empty">Nenhum lançamento informado.</td></tr>';
        const root = document.createElement('section');
        root.id = 'payslip-print-root';
        root.innerHTML = `
          <div class="document">
            <header class="hero">
              <div class="brandline"><span class="brand-icon">MH</span><span>MEU HUB <i>•</i> FINANÇAS</span></div>
              <div class="hero-row">
                <div><p class="eyebrow">DEMONSTRATIVO DE PAGAMENTO</p><h1>Seu holerite</h1><p class="period">${esc(month)}</p></div>
                <div class="doc-badge">DOCUMENTO<br><strong>PESSOAL</strong></div>
              </div>
            </header>
            <section class="identity-card">
              <div class="identity-main"><span class="label">EMPRESA</span><strong>${esc(company)}</strong></div>
              <div class="identity-grid">
                <div><span class="label">TIPO DE VÍNCULO</span><strong>${esc(employment)}</strong></div>
                <div><span class="label">DATA DE PAGAMENTO</span><strong>${esc(dateLabel)}</strong></div>
              </div>
            </section>
            <section class="summary-grid">
              <div class="summary-card gross"><span class="label">TOTAL BRUTO</span><strong>${esc(formatCurrency(Number(record.grossTotal) || 0, currency))}</strong><small>Proventos</small></div>
              <div class="summary-card deductions"><span class="label">DESCONTOS</span><strong>${esc(formatCurrency(Number(record.deductionsTotal) || 0, currency))}</strong><small>Deduções</small></div>
              <div class="summary-card net"><span class="label">VALOR LÍQUIDO</span><strong>${esc(formatCurrency(Number(record.netTotal) || 0, currency))}</strong><small>Valor recebido</small></div>
            </section>
            <section class="detail-card earnings-card">
              <div class="section-heading"><span class="section-icon plus">＋</span><div><h2>Proventos</h2><p>Valores que compõem sua remuneração</p></div></div>
              <table><thead><tr><th>Descrição</th><th class="amount">Valor</th></tr></thead><tbody>${renderRows(record.earnings)}</tbody></table>
            </section>
            <section class="detail-card deductions-card">
              <div class="section-heading"><span class="section-icon minus">−</span><div><h2>Descontos</h2><p>Valores deduzidos da remuneração</p></div></div>
              <table><thead><tr><th>Descrição</th><th class="amount">Valor</th></tr></thead><tbody>${renderRows(record.deductions)}</tbody></table>
            </section>
            ${record.notes ? `<section class="notes-card"><span class="label">OBSERVAÇÕES</span><p>${esc(record.notes)}</p></section>` : ''}
            <footer><strong>Meu Hub · Registro pessoal</strong><span>Documento elaborado com informações registradas, importadas do Ponto e/ou ajustadas manualmente pelo usuário. Não substitui o holerite oficial emitido pela empresa.</span></footer>
          </div>`;
        const style = document.createElement('style');
        style.id = 'payslip-print-styles';
        style.textContent = `
          #payslip-print-root { display:none; }
          @page { size:A4; margin:12mm; }
          @media print {
            * { box-sizing:border-box; -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
            body.payslip-print-mode { margin:0; background:#fff !important; color:#182338; font:11px/1.45 Arial,sans-serif; }
            body.payslip-print-mode > *:not(#payslip-print-root) { display:none !important; }
            body.payslip-print-mode #payslip-print-root { display:block !important; }
            #payslip-print-root .document { width:100%; max-width:186mm; margin:0 auto; }
            #payslip-print-root .hero { padding:20px 22px 22px; color:#fff; background:#172b4d; border-radius:13px; }
            #payslip-print-root .brandline { display:flex; align-items:center; gap:8px; color:#dbeafe; font-size:9px; font-weight:700; letter-spacing:1.4px; }
            #payslip-print-root .brandline i { color:#7dd3fc; font-style:normal; }
            #payslip-print-root .brand-icon { display:inline-flex; width:25px; height:25px; align-items:center; justify-content:center; border-radius:7px; background:#ffffff24; color:#fff; font-size:10px; letter-spacing:0; }
            #payslip-print-root .hero-row { display:flex; justify-content:space-between; align-items:flex-end; gap:15px; margin-top:22px; }
            #payslip-print-root .eyebrow { margin:0 0 5px; color:#bfdbfe; font-size:8px; font-weight:700; letter-spacing:1.3px; }
            #payslip-print-root h1 { margin:0; color:#fff; font-size:25px; line-height:1.1; }
            #payslip-print-root .period { margin:7px 0 0; color:#dbeafe; font-size:12px; text-transform:capitalize; }
            #payslip-print-root .doc-badge { padding:7px 10px; border:1px solid #ffffff55; border-radius:8px; color:#dbeafe; text-align:center; font-size:7px; letter-spacing:1px; line-height:1.5; }
            #payslip-print-root .doc-badge strong { color:#fff; font-size:9px; }
            #payslip-print-root .identity-card { margin-top:13px; padding:15px 17px; border:1px solid #e1e8f0; border-radius:11px; background:#f8fafc; }
            #payslip-print-root .label { display:block; color:#718096; font-size:8px; font-weight:700; letter-spacing:1px; }
            #payslip-print-root .identity-main strong { display:block; margin-top:4px; color:#182338; font-size:14px; overflow-wrap:anywhere; }
            #payslip-print-root .identity-grid { display:grid; grid-template-columns:1fr 1fr; gap:15px; margin-top:13px; padding-top:11px; border-top:1px solid #e2e8f0; }
            #payslip-print-root .identity-grid strong { display:block; margin-top:4px; color:#334155; font-size:10px; overflow-wrap:anywhere; }
            #payslip-print-root .summary-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin-top:13px; }
            #payslip-print-root .summary-card { min-width:0; padding:13px 12px; border:1px solid #e2e8f0; border-radius:10px; background:#fff; }
            #payslip-print-root .summary-card strong { display:block; margin-top:7px; color:#182338; font-size:14px; overflow-wrap:anywhere; }
            #payslip-print-root .summary-card small { display:block; margin-top:3px; color:#8290a3; font-size:8px; }
            #payslip-print-root .summary-card.deductions { background:#fffafa; border-color:#f3dede; }
            #payslip-print-root .summary-card.deductions strong { color:#b45353; }
            #payslip-print-root .summary-card.net { background:#effaf6; border-color:#bfe8d8; }
            #payslip-print-root .summary-card.net strong { color:#087f5b; font-size:16px; }
            #payslip-print-root .detail-card { margin-top:13px; padding:14px 16px 8px; border:1px solid #e2e8f0; border-radius:10px; background:#fff; break-inside:avoid; }
            #payslip-print-root .section-heading { display:flex; align-items:center; gap:9px; margin-bottom:9px; }
            #payslip-print-root .section-icon { display:flex; width:25px; height:25px; align-items:center; justify-content:center; border-radius:7px; font-size:16px; font-weight:700; }
            #payslip-print-root .section-icon.plus { color:#087f5b; background:#e8f7f0; }
            #payslip-print-root .section-icon.minus { color:#b45353; background:#fff0f0; }
            #payslip-print-root h2 { margin:0; color:#182338; font-size:12px; }
            #payslip-print-root .section-heading p { margin:2px 0 0; color:#8290a3; font-size:8px; }
            #payslip-print-root table { width:100%; border-collapse:collapse; }
            #payslip-print-root th, #payslip-print-root td { padding:7px 5px; border-bottom:1px solid #edf1f5; text-align:left; }
            #payslip-print-root th { color:#8290a3; font-size:8px; font-weight:700; letter-spacing:.5px; text-transform:uppercase; }
            #payslip-print-root td { color:#334155; font-size:10px; }
            #payslip-print-root .amount { text-align:right; white-space:nowrap; }
            #payslip-print-root .empty { color:#94a3b8; font-style:italic; }
            #payslip-print-root .notes-card { margin-top:13px; padding:12px 15px; border:1px solid #e2e8f0; border-radius:9px; background:#f8fafc; }
            #payslip-print-root .notes-card p { margin:5px 0 0; color:#475569; white-space:pre-wrap; overflow-wrap:anywhere; }
            #payslip-print-root footer { display:flex; flex-direction:column; gap:4px; margin-top:20px; padding-top:10px; border-top:1px solid #e2e8f0; color:#8290a3; font-size:8px; }
            #payslip-print-root footer strong { color:#475569; font-size:9px; }
          }
        `;
        // Página isolada para evitar interferência do layout e dos estilos do aplicativo.
        const printWindow = window.open('', '_blank');
        if (!printWindow) {
          showToast('O navegador bloqueou a janela do PDF. Permita pop-ups para este aplicativo e tente novamente.', 'error');
          return;
        }
        const printTitle = 'Holerite - ' + company + ' - ' + String(record.referenceMonth || '');
        printWindow.document.open();
        printWindow.document.write(`<!DOCTYPE html>
          <html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(printTitle)}</title></head>
          <body class="payslip-print-mode">${root.outerHTML}</body></html>`);
        printWindow.document.close();
        printWindow.document.head.appendChild(style.cloneNode(true));
        let printStarted = false;
        const runPrint = () => {
          if (printStarted || printWindow.closed) return;
          printStarted = true;
          try { printWindow.focus(); printWindow.print(); }
          catch (error) { printWindow.close(); showToast('Não foi possível abrir a impressão neste navegador.', 'error'); }
        };
        printWindow.addEventListener('afterprint', () => { try { printWindow.close(); } catch (_) {} }, { once:true });
        printWindow.addEventListener('load', runPrint, { once:true });
        window.setTimeout(() => { if (!printWindow.closed) runPrint(); }, 500);
      }

      function savePayslipStatementFromForm(event) {
        event.preventDefault();
        const companyId = document.getElementById('payslip-company').value;
        const company = (state.companies || []).find(item => item.id === companyId);
        const month = document.getElementById('payslip-month').value;
        const paymentDate = document.getElementById('payslip-payment-date').value || null;
        const currency = normalizeCurrencyCode(document.getElementById('payslip-currency').value || 'JPY');
        const earningsResult = collectPayslipLines('earning');
        const deductionsResult = collectPayslipLines('deduction');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
          showToast('Informe um mês de referência válido.', 'error');
          return;
        }
        if (!company && !(editingPayslipSnapshot && editingPayslipSnapshot.companyId === companyId)) {
          showToast('Selecione uma empresa válida.', 'error');
          return;
        }
        if (!earningsResult.ok) { showToast(earningsResult.error, 'error'); return; }
        if (!deductionsResult.ok) { showToast(deductionsResult.error, 'error'); return; }
        if (!earningsResult.rows.length) {
          showToast('Adicione ao menos um provento.', 'error');
          return;
        }
        const earnings = earningsResult.rows;
        const deductions = deductionsResult.rows;
        const grossTotal = Math.round(earnings.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
        const deductionsTotal = Math.round(deductions.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
        const netTotal = Math.round((grossTotal - deductionsTotal) * 100) / 100;
        const snapshot = editingPayslipSnapshot && editingPayslipSnapshot.companyId === companyId
          ? editingPayslipSnapshot
          : getPayslipCompanySnapshot(company);
        const previous = (state.payslipStatements || []).find(item => item.id === editingPayslipStatementId);
        const now = new Date().toISOString();
        const record = {
          id: editingPayslipStatementId || createPayslipLineId('ps'),
          companyId,
          companyNameSnapshot: snapshot.companyNameSnapshot,
          employmentTypeSnapshot: snapshot.employmentTypeSnapshot,
          staffingAgencySnapshot: snapshot.staffingAgencySnapshot,
          currency,
          referenceMonth: month,
          paymentDate,
          earnings,
          deductions,
          grossTotal,
          deductionsTotal,
          netTotal,
          notes: String(document.getElementById('payslip-notes').value || '').trim().slice(0, 2000),
          pontoImportSnapshot: payslipPontoImportSnapshot ? { ...payslipPontoImportSnapshot } : null,
          createdAt: previous ? previous.createdAt : now,
          updatedAt: now
        };
        const ok = atomicStateUpdate((st) => {
          if (!Array.isArray(st.payslipStatements)) st.payslipStatements = [];
          const index = st.payslipStatements.findIndex(item => item.id === record.id);
          if (index >= 0) st.payslipStatements[index] = record;
          else st.payslipStatements.push(record);
        });
        if (!ok) return;
        document.getElementById('modal-payslip-statement').classList.add('hidden');
        editingPayslipStatementId = null;
        editingPayslipSnapshot = null;
        renderFinPayslips();
        showToast(previous ? 'Holerite atualizado com sucesso!' : 'Holerite cadastrado com sucesso!', 'success');
      }

      const btnImportPayslipPonto = document.getElementById('btn-import-payslip-ponto');
      if (btnImportPayslipPonto) btnImportPayslipPonto.addEventListener('click', importPayslipPontoData);
      const btnAddPayslipStatement = document.getElementById('btn-add-payslip-statement');
      if (btnAddPayslipStatement) btnAddPayslipStatement.addEventListener('click', () => openPayslipStatementModal());
      const btnAddPayslipEarning = document.getElementById('btn-add-payslip-earning');
      if (btnAddPayslipEarning) btnAddPayslipEarning.addEventListener('click', () => addPayslipLine('earning'));
      const btnAddPayslipDeduction = document.getElementById('btn-add-payslip-deduction');
      if (btnAddPayslipDeduction) btnAddPayslipDeduction.addEventListener('click', () => addPayslipLine('deduction'));
      const payslipForm = document.getElementById('form-payslip-statement');
      if (payslipForm) payslipForm.addEventListener('submit', savePayslipStatementFromForm);
      const payslipCompanySelect = document.getElementById('payslip-company');
      if (payslipCompanySelect) payslipCompanySelect.addEventListener('change', () => {
        if (editingPayslipSnapshot && editingPayslipSnapshot.companyId !== payslipCompanySelect.value) editingPayslipSnapshot = null;
        updatePayslipCompanySnapshot();
        renderPayslipPontoImportStatus();
        updatePayslipPreview();
      });
      const payslipMonthInput = document.getElementById('payslip-month');
      if (payslipMonthInput) payslipMonthInput.addEventListener('change', renderPayslipPontoImportStatus);
      const payslipCurrencySelect = document.getElementById('payslip-currency');
      if (payslipCurrencySelect) payslipCurrencySelect.addEventListener('change', updatePayslipPreview);
      document.addEventListener('input', (event) => {
        const line = event.target.closest('[data-payslip-line]');
        if (line) {
          if (line.dataset.source === 'ponto') {
            line.dataset.source = 'editado';
            const label = line.querySelector('[data-payslip-source-label]');
            if (label) {
              label.textContent = 'Editado após importação';
              label.className = 'block text-[9px] font-semibold text-amber-700 mb-0.5';
            }
          }
          updatePayslipPreview();
        }
      });
      document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        const removeLine = target && target.closest('[data-remove-payslip-line]');
        if (removeLine) {
          const row = removeLine.closest('[data-payslip-line]');
          if (row) row.remove();
          updatePayslipPreview();
        }
      });

      // Ações delegadas diretamente na lista: não dependem do listener global do documento.
      const payslipList = document.getElementById('fin-payslips-list');
      if (payslipList) payslipList.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (!target) return;
        const printButton = target.closest('[data-print-payslip]');
        if (printButton) {
          const record = (state.payslipStatements || []).find(item => item.id === printButton.dataset.printPayslip);
          if (record) generatePayslipPdf(record);
          else showToast('Holerite não encontrado.', 'error');
          return;
        }
        const editButton = target.closest('[data-edit-payslip]');
        if (editButton) {
          const record = (state.payslipStatements || []).find(item => item.id === editButton.dataset.editPayslip);
          if (record) openPayslipStatementModal(record);
          return;
        }
        const deleteButton = target.closest('[data-delete-payslip]');
        if (deleteButton) {
          const id = deleteButton.dataset.deletePayslip;
          openConfirm('Excluir holerite', 'Este registro será removido permanentemente. Deseja continuar?', () => {
            const ok = atomicStateUpdate((st) => {
              st.payslipStatements = (st.payslipStatements || []).filter(item => item.id !== id);
            });
            if (ok) {
              renderFinPayslips();
              showToast('Holerite excluído.', 'info');
            }
          });
        }
      }, true);

