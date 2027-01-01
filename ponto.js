// Meu Hub - Módulo Meu Ponto (Empresas, Jornadas, Relatórios e Holerites)

      let activeCompanyId = null;
      let activeCompanyTab = 'ponto';
      let selectedShift = 'day';
      let viewDate = new Date();
      let genViewDate = new Date();
      let tempCompanyImage = '';
      let companyDailyChartInstance = null;
      let generalChartInstance = null;
      let indivAnnualChartInstance = null;
      let indivReportMode = 'monthly';
      let genReportMode = 'monthly';

      // ==================== SEGURANÇA: VALIDAÇÃO DE URLs E MÍDIA ====================
      const RASTER_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
      const PAYSLIP_ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);
      const RASTER_DATA_URL_RE = /^data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
      const PDF_DATA_URL_RE = /^data:(application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i;

      function normalizeMediaMime(mime) {
        const m = String(mime || '').trim().toLowerCase();
        return m === 'image/jpg' ? 'image/jpeg' : m;
      }

      function decodeBase64PrefixBytes(b64, maxChars = 24) {
        if (typeof b64 !== 'string') return null;
        const cleaned = b64.replace(/\s+/g, '');
        if (!cleaned || cleaned.length < 8) return null;
        if (cleaned.length % 4 === 1) return null;
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
        const sliceLen = Math.min(cleaned.length, maxChars);
        const alignedLen = sliceLen - (sliceLen % 4);
        if (alignedLen < 8) return null;
        const prefix = cleaned.slice(0, alignedLen);
        try {
          const bin = atob(prefix);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return bytes;
        } catch (e) {
          return null;
        }
      }

      function detectBinaryMediaType(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;
        if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
            bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) return 'image/png';
        if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
        if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
            (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif';
        if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
            bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
        if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2D) return 'application/pdf';
        return null;
      }

      function verifyDataUrlSignature(url, regex, allowedMimes) {
        if (typeof url !== 'string') return false;
        const trimmed = url.trim();
        const m = regex.exec(trimmed);
        if (!m) return false;
        const declared = normalizeMediaMime(m[1]);
        if (!allowedMimes.has(declared)) return false;
        const bytes = decodeBase64PrefixBytes(m[2], 24);
        if (!bytes) return false;
        const detected = detectBinaryMediaType(bytes);
        return Boolean(detected && detected === declared && allowedMimes.has(detected));
      }

      function isSafeExternalImageUrl(url, opts) {
        if (typeof url !== 'string') return false;
        const trimmed = url.trim();
        if (!trimmed) return false;
        let parsed;
        try {
          parsed = new URL(trimmed);
        } catch (e) {
          return false;
        }
        if (parsed.protocol !== 'https:') return false;
        if (opts && opts.wikimediaOnly) {
          const host = (parsed.hostname || '').toLowerCase();
          if (host !== 'wikimedia.org' && !host.endsWith('.wikimedia.org')) return false;
        }
        return true;
      }

      function isSafeRasterDataUrl(url) {
        return verifyDataUrlSignature(url, RASTER_DATA_URL_RE, RASTER_IMAGE_MIMES);
      }

      function isSafeCompanyImage(url) {
        if (typeof url !== 'string') return false;
        const trimmed = url.trim();
        if (!trimmed) return false;
        return isSafeExternalImageUrl(trimmed) || isSafeRasterDataUrl(trimmed);
      }

      function isSafeDailyPhotoUrl(url) {
        return isSafeRasterDataUrl(url);
      }

      function isSafePdfUrl(url) {
        return verifyDataUrlSignature(url, PDF_DATA_URL_RE, new Set(['application/pdf']));
      }

      async function verifyFileBinaryType(file, allowedMimes) {
        if (!file || typeof file.slice !== 'function') return null;
        const buf = await file.slice(0, 16).arrayBuffer();
        const detected = detectBinaryMediaType(new Uint8Array(buf));
        if (!detected || !allowedMimes.has(detected)) return null;
        return detected;
      }

      // ==================== RENDER HOME ====================
      function updateGreetings() {
        const hour = new Date().getHours();
        const greetBase = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
        const text = state.userName ? `${greetBase}, ${state.userName}` : greetBase;
        ['dash-greeting', 'home-greeting', 'fin-greeting', 'docs-greeting'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.textContent = text;
        });
      }


      function renderHome() {
        updateGreetings();
        document.getElementById('home-company-count').textContent = `${state.companies.length} ${state.companies.length === 1 ? 'empresa' : 'empresas'}`;

        const list = document.getElementById('company-cards-list');
        list.innerHTML = '';

        if (state.companies.length === 0) {
          list.innerHTML = `<div class="text-center py-10 px-4 bg-white rounded-2xl border border-slate-200 text-slate-500 text-sm">Nenhuma empresa cadastrada ainda. Clique em <strong>Adicionar nova empresa</strong> para começar.</div>`;
          lucide.createIcons();
          return;
        }

        const now = new Date();
        state.companies.forEach(comp => {
          const activeRec = state.records.find(r => r.companyId === comp.id && !r.end);
          const monthRecs = getCompanyRecordsForPeriod(comp.id, now);
          let totalMin = 0;
          let totalGross = 0;
          let completedCount = 0;
          let hasAbsence = false;
          monthRecs.forEach(r => {
            if (r.dayType === 'absence') { hasAbsence = true; return; }
            if (r.dayType === 'off') return;
            const calc = calculateRecordMetrics(r, comp);
            totalMin += calc.netMin;
            totalGross += calc.gross;
            if (r.end) completedCount++;
          });
          totalGross += getMonthlyBonuses(comp, completedCount, hasAbsence);

          const card = document.createElement('div');
          card.className = 'bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-3 relative';

          const safeCompImg = isSafeCompanyImage(comp.image) ? comp.image.trim() : '';
          const compInitials = String(comp.name || '').slice(0, 2).toUpperCase();
          const avatarHtml = safeCompImg
            ? `<img src="${esc(safeCompImg)}" alt="${esc(comp.name)}" class="w-full h-full object-cover" />`
            : `<span class="text-xl font-extrabold">${esc(compInitials)}</span>`;

          card.innerHTML = `
            ${activeRec ? '<span class="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>Ativo</span>' : ''}
            <div class="flex flex-col items-center text-center pt-1">
              <div class="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center overflow-hidden border border-slate-200 mb-2.5 shadow-xs">
                ${avatarHtml}
              </div>
              <h3 class="font-bold text-slate-900 text-sm leading-tight line-clamp-1 w-full">${esc(comp.name)}</h3>
              ${comp.employmentType === 'outsourced' && typeof comp.staffingAgency === 'string' && comp.staffingAgency.trim() !== '' ? `<p class="text-[10px] font-medium text-slate-500 mt-0.5 line-clamp-1 w-full">Terceirizado • ${esc(comp.staffingAgency.trim())}</p>` : ''}
              <p class="text-[11px] text-slate-500 mt-1">${formatCurrency(comp.hourlyRate, comp.currency)}/h</p>
              <p class="text-xs font-bold text-indigo-600 mt-1 tabular-nums">${formatHours(totalMin)} · ${formatCurrency(totalGross, comp.currency)}</p>
            </div>
            <div class="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100">
              <button type="button" data-open-company="${esc(comp.id)}" title="Abrir Ponto" aria-label="Abrir Ponto" class="py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white transition flex items-center justify-center accent-bg">
                <i data-lucide="clock" class="w-4 h-4"></i>
              </button>
              <button type="button" data-config-company="${esc(comp.id)}" title="Configurar Empresa" aria-label="Configurar Empresa" class="py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition flex items-center justify-center">
                <i data-lucide="settings-2" class="w-4 h-4"></i>
              </button>
            </div>
          `;
          list.appendChild(card);
        });

        lucide.createIcons();
        if (typeof renderPaymentConferencesList === 'function') renderPaymentConferencesList();
        renderPayslipsList();
      }

      // ==================== RENDER COMPANY VIEW ====================
      function openCompanyView(companyId) {
        activeCompanyId = companyId;
        activeCompanyTab = 'ponto';
        viewDate = new Date();
        showMainView('view-company');
        switchCompanyTab('ponto');
        renderCompanyView();
      }

      function switchCompanyTab(tab) {
        activeCompanyTab = tab;
        document.querySelectorAll('.company-tab-btn').forEach(btn => {
          const isTarget = btn.dataset.companyTab === tab;
          btn.classList.toggle('tab-active', isTarget);
          btn.classList.toggle('text-slate-600', !isTarget);
        });
        ['ponto', 'relatorio', 'graficos', 'pagamentos'].forEach(t => {
          const sec = document.getElementById(`tab-${t}`);
          sec.classList.toggle('hidden', t !== tab);
        });
        if (tab === 'relatorio') renderIndividualReport();
        if (tab === 'graficos') renderCompanyChart();
        if (tab === 'pagamentos') renderPaymentsTab();
      }

      function renderCompanyView() {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;

        document.getElementById('company-header-name').textContent = comp.name;
        document.getElementById('company-header-meta').textContent = `${formatCurrency(comp.hourlyRate, comp.currency)}/h · Extra ${comp.overtimePct}% · Noturno ${comp.nightPct}%`;

        const avatarEl = document.getElementById('company-header-avatar');
        const safeHeaderImg = isSafeCompanyImage(comp.image) ? comp.image.trim() : '';
        const headerInitials = esc(String(comp.name || '').slice(0, 2).toUpperCase());
        avatarEl.innerHTML = safeHeaderImg
          ? `<img src="${esc(safeHeaderImg)}" alt="${esc(comp.name)}" class="w-full h-full object-cover" />`
          : `<span>${headerInitials}</span>`;

        // Active punch check
        const activeRec = state.records.find(r => r.companyId === comp.id && !r.end);
        const statusBox = document.getElementById('punch-status-box');
        const punchBtn = document.getElementById('btn-punch-action');

        if (activeRec) {
          const start = new Date(activeRec.start);
          const diffMin = Math.max(0, Math.round((new Date() - start) / 60000));
          statusBox.innerHTML = `Entrada: <strong>${start.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${start.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</strong> · Trabalhado: <strong>${formatHours(diffMin)}</strong>`;
          punchBtn.className = 'flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-rose-500 hover:bg-rose-400 active:scale-[0.98] transition text-white shadow-sm flex items-center justify-center gap-2';
          punchBtn.innerHTML = '<i data-lucide="stop-circle" class="w-4 h-4"></i><span>Registrar saída</span>';
        } else {
          statusBox.textContent = 'Nenhum ponto em andamento.';
          punchBtn.className = 'flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-indigo-500 hover:bg-indigo-400 active:scale-[0.98] transition text-white shadow-sm flex items-center justify-center gap-2';
          punchBtn.innerHTML = '<i data-lucide="play-circle" class="w-4 h-4"></i><span>Registrar entrada</span>';
        }

        // Month label & stats
        document.getElementById('company-month-label').textContent = viewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        const recs = getCompanyRecordsForPeriod(comp.id, viewDate);
        let totalMin = 0;
        let totalGross = 0;
        const uniqueDays = new Set();

        let completedCount = 0;
        let hasAbsence = false;
        let workedOnlyGross = 0;
        const recordedDates = new Set();
        recs.forEach(r => {
          recordedDates.add(r.start.slice(0, 10));
          if (r.dayType === 'absence') { hasAbsence = true; return; }
          if (r.dayType === 'off') return;
          const calc = calculateRecordMetrics(r, comp);
          totalMin += calc.netMin;
          totalGross += calc.gross;
          workedOnlyGross += calc.gross;
          if (r.end) {
            uniqueDays.add(r.start.slice(0, 10));
            completedCount++;
          }
        });
        totalGross += getMonthlyBonuses(comp, completedCount, hasAbsence);

        // Salary Projection until closing day
        const { end: periodEnd } = getPeriodRange(viewDate, comp.closingDay);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        let remainingWeekdays = 0;
        if (periodEnd >= today) {
          const cursor = new Date(today.getTime() + 86400000);
          while (cursor <= periodEnd) {
            const dow = cursor.getDay();
            const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
            if (dow !== 0 && dow !== 6 && !recordedDates.has(iso)) remainingWeekdays++;
            cursor.setDate(cursor.getDate() + 1);
          }
        }
        const avgDayPay = uniqueDays.size > 0
          ? (workedOnlyGross / uniqueDays.size)
          : ((getNormalLimitMinutes(comp) / 60) * ((Number(comp.hourlyRate) || 0) + (Number(comp.bonusPerHour) || 0)));
        const projectedTotal = totalGross + (remainingWeekdays * avgDayPay) + (completedCount === 0 ? getMonthlyBonuses(comp, 1, hasAbsence) : 0);
        document.getElementById('company-projection-val').textContent = formatCurrency(projectedTotal, comp.currency);
        document.getElementById('company-projection-sub').textContent = remainingWeekdays > 0
          ? `Baseado na média atual (+${remainingWeekdays} dias úteis restantes)`
          : 'Período encerrado ou sem dias úteis restantes';

        document.getElementById('stat-month-hours').textContent = formatHours(totalMin);
        document.getElementById('stat-month-days').textContent = uniqueDays.size;
        document.getElementById('stat-month-gross').textContent = formatCurrency(totalGross, comp.currency);

        // Goal progress
        const goalBox = document.getElementById('company-goal-box');
        if (Number(comp.goalHours) > 0) {
          goalBox.classList.remove('hidden');
          const pct = Math.min(100, Math.round(((totalMin / 60) / Number(comp.goalHours)) * 100));
          document.getElementById('company-goal-text').textContent = `${formatHours(totalMin)} / ${comp.goalHours}h (${pct}%)`;
          document.getElementById('company-goal-bar').style.width = `${pct}%`;
        } else {
          goalBox.classList.add('hidden');
        }

        // Render Monthly Calendar Grid
        const calGrid = document.getElementById('company-calendar-grid');
        if (calGrid) {
          const y = viewDate.getFullYear();
          const m = viewDate.getMonth();
          const firstDow = new Date(y, m, 1).getDay();
          const daysInM = new Date(y, m + 1, 0).getDate();
          const cells = [];
          for (let i = 0; i < firstDow; i++) cells.push('<div></div>');
          for (let d = 1; d <= daysInM; d++) {
            const isoPrefix = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dayRecs = recs.filter(r => r.start.startsWith(isoPrefix));
            const hasAbsenceDay = dayRecs.some(r => r.dayType === 'absence');
            const hasOffDay = dayRecs.some(r => r.dayType === 'off');
            const workedRecs = dayRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
            let hasOt = false;
            let hasNight = false;
            workedRecs.forEach(r => {
              if (r.shift === 'night') hasNight = true;
              if (calculateRecordMetrics(r, comp).overtimeMin > 0) hasOt = true;
            });
            let cls = 'text-slate-500 hover:bg-slate-100';
            if (hasAbsenceDay) cls = 'bg-rose-100 text-rose-700 font-bold border border-rose-300';
            else if (hasOffDay && workedRecs.length === 0) cls = 'bg-slate-200 text-slate-700 font-semibold border border-slate-300';
            else if (workedRecs.length > 0) {
              if (hasNight && hasOt) cls = 'bg-slate-800 text-amber-300 font-bold border-2 border-amber-400';
              else if (hasNight) cls = 'bg-slate-800 text-white font-bold border border-slate-900';
              else cls = hasOt ? 'bg-amber-100 text-amber-800 font-bold border border-amber-300' : 'bg-indigo-100 text-indigo-800 font-bold border border-indigo-200';
            }
            cells.push(`<button type="button" data-cal-day="${esc(isoPrefix)}" class="py-1.5 rounded-lg transition ${cls}">${d}</button>`);
          }
          calGrid.innerHTML = cells.join('');
        }

        // Records list
        document.getElementById('records-count-label').textContent = `${recs.length} ${recs.length === 1 ? 'registro' : 'registros'}`;
        const list = document.getElementById('company-records-list');
        list.innerHTML = '';

        if (recs.length === 0) {
          list.innerHTML = `<div class="text-center py-8 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-500">Nenhum registro neste período.</div>`;
        } else {
          recs.forEach(r => {
            const s = new Date(r.start);
            const e = r.end ? new Date(r.end) : null;
            const calc = calculateRecordMetrics(r, comp);
            const item = document.createElement('div');
            item.className = 'w-full bg-white border border-slate-200 hover:border-indigo-300 rounded-2xl p-3.5 transition flex items-center justify-between gap-2';
            const isOff = r.dayType === 'off';
            const isAbsence = r.dayType === 'absence';
            const badge = isAbsence
              ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">Falta</span>'
              : isOff
                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700">Folga</span>'
                : `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.shift === 'night' ? 'bg-slate-800 text-white' : 'bg-amber-100 text-amber-800'}">${r.shift === 'night' ? 'Noite' : 'Dia'}</span>`;

            item.innerHTML = `
              <button type="button" data-edit-record="${esc(r.id)}" class="flex-1 text-left min-w-0">
                <div class="flex items-center gap-2">
                  <span class="font-bold text-slate-900 text-xs">${s.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                  ${badge}
                  ${!isOff && !isAbsence && !e ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">em andamento</span>' : ''}
                </div>
                ${isOff || isAbsence
                  ? `<p class="text-xs text-slate-500 mt-1">${isAbsence ? 'Ausência registrada (desconta bônus de assiduidade)' : 'Dia de folga'}</p>`
                  : `<p class="text-xs text-slate-500 mt-1">${s.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} → ${e ? e.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '...'}${e && calc.totalBreakMin ? ` · Int. ${calc.totalBreakMin}m` : ''}</p>`}
                ${!isOff && !isAbsence && e && calc.overtimeMin > 0 ? `<p class="text-[11px] text-amber-600 font-medium mt-0.5">Comum ${formatHours(calc.normalMin)} · Extra ${formatHours(calc.overtimeMin)}</p>` : ''}
                ${r.note ? `<p class="text-[11px] text-slate-400 truncate mt-0.5">${esc(r.note)}</p>` : ''}
              </button>
              <div class="flex items-center gap-2 shrink-0">
                <div class="text-right">
                  <p class="font-bold text-slate-900 text-sm tabular-nums">${isOff || isAbsence ? '--' : (e ? formatHours(calc.netMin) : '--')}</p>
                  <p class="text-xs font-semibold text-indigo-600 tabular-nums">${isOff || isAbsence ? '--' : (e ? formatCurrency(calc.gross, comp.currency) : '--')}</p>
                </div>
                ${!isOff && !isAbsence ? (r.hasReportPhoto
                  ? `<button type="button" data-view-daily-photo="${esc(r.id)}" title="Ver foto do relatório diário" aria-label="Ver foto do relatório diário" class="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"><i data-lucide="file-image" class="w-4 h-4"></i></button>`
                  : `<button type="button" data-attach-daily-photo="${esc(r.id)}" title="Anexar foto do relatório diário" aria-label="Anexar foto do relatório diário" class="p-2 rounded-xl bg-slate-100 hover:bg-indigo-100 text-slate-500 hover:text-indigo-700 transition"><i data-lucide="camera" class="w-4 h-4"></i></button>`) : ''}
                ${!isOff && !isAbsence && e ? `<button type="button" data-duplicate-record="${esc(r.id)}" title="Duplicar para o dia seguinte" aria-label="Duplicar para o dia seguinte" class="p-2 rounded-xl bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 transition">
                  <i data-lucide="copy" class="w-4 h-4"></i>
                </button>` : ''}
              </div>
            `;
            list.appendChild(item);
          });
        }

        if (activeCompanyTab === 'relatorio') renderIndividualReport();
        if (activeCompanyTab === 'graficos') renderCompanyChart();
        if (activeCompanyTab === 'pagamentos') renderPaymentsTab();
        lucide.createIcons();
      }

      function renderReportAdditionals(nightMin, satMin, sunMin) {
        const box = document.getElementById('indiv-report-additionals');
        if (!box) return;
        const items = [];
        if (nightMin > 0) items.push({ label: 'Noturno', val: formatHours(nightMin), cls: 'bg-slate-800 text-white border-slate-700', lblCls: 'text-slate-300' });
        if (satMin > 0) items.push({ label: 'Sábado', val: formatHours(satMin), cls: 'bg-sky-50 text-sky-900 border-sky-200', lblCls: 'text-sky-700' });
        if (sunMin > 0) items.push({ label: 'Domingo', val: formatHours(sunMin), cls: 'bg-rose-50 text-rose-900 border-rose-200', lblCls: 'text-rose-700' });
        if (!items.length) {
          box.classList.add('hidden');
          box.innerHTML = '';
          return;
        }
        box.className = `grid grid-cols-${items.length} gap-2`;
        box.innerHTML = items.map(it => `
          <div class="border rounded-xl px-3 py-2 flex items-center justify-between gap-2 ${it.cls}">
            <span class="text-[11px] font-semibold ${it.lblCls}">${it.label}</span>
            <span class="text-xs font-extrabold tabular-nums">${it.val}</span>
          </div>
        `).join('');
      }

      function renderIndividualReport() {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;
        const isAnnual = indivReportMode === 'annual';
        document.getElementById('indiv-monthly-wrap').classList.toggle('hidden', isAnnual);
        document.getElementById('indiv-annual-wrap').classList.toggle('hidden', !isAnnual);

        if (isAnnual) {
          const year = viewDate.getFullYear();
          document.getElementById('indiv-report-period').textContent = `${esc(comp.name)} · Ano ${year}`;
          const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
          let yNet = 0, yOt = 0, yNight = 0, ySat = 0, ySun = 0, yBonus = 0, yGross = 0;
          const mHours = [], mGross = [], rows = [];

          for (let m = 0; m < 12; m++) {
            const mRecs = getCompanyRecordsForPeriod(comp.id, new Date(year, m, 1));
            const workedRecs = mRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
            const hasAbs = mRecs.some(r => r.dayType === 'absence');
            let mMin = 0, mOt = 0, mG = 0;
            const dSet = new Set();
            workedRecs.forEach(r => {
              const c = calculateRecordMetrics(r, comp);
              mMin += c.netMin; mOt += c.overtimeMin; yNight += c.nightMin; ySat += c.satMin; ySun += c.sunMin; mG += c.gross;
              dSet.add(r.start.slice(0, 10));
            });
            const mBon = getMonthlyBonuses(comp, workedRecs.length, hasAbs);
            mG += mBon;
            yNet += mMin; yOt += mOt; yBonus += mBon; yGross += mG;
            mHours.push(Number((mMin / 60).toFixed(1)));
            mGross.push(Math.round(mG));
            rows.push(`<tr>
              <td class="px-3 py-2 font-semibold">${monthNames[m]}</td>
              <td class="px-3 py-2">${dSet.size}</td>
              <td class="px-3 py-2 tabular-nums">${formatHours(mMin)}</td>
              <td class="px-3 py-2 text-right font-semibold text-indigo-600 tabular-nums">${formatCurrency(mG, comp.currency)}</td>
            </tr>`);
          }

          document.getElementById('indiv-report-breakdown').innerHTML = `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Horas no Ano</p><p class="font-bold text-slate-900 text-sm mt-0.5">${formatHours(yNet)}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Extras no Ano</p><p class="font-bold text-amber-600 text-sm mt-0.5">${formatHours(yOt)}</p></div>
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Bônus no Ano</p><p class="font-bold text-emerald-600 text-sm mt-0.5">${formatCurrency(yBonus, comp.currency)}</p></div>
            <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-3"><p class="text-[11px] text-indigo-700">Total Anual</p><p class="font-bold text-indigo-700 text-sm mt-0.5">${formatCurrency(yGross, comp.currency)}</p></div>
          `;
          renderReportAdditionals(yNight, ySat, ySun);
          document.getElementById('indiv-annual-tbody').innerHTML = rows.join('');

          const ctx = document.getElementById('indiv-annual-chart').getContext('2d');
          if (indivAnnualChartInstance) indivAnnualChartInstance.destroy();
          indivAnnualChartInstance = new Chart(ctx, {
            type: 'bar',
            data: { labels: monthNames, datasets: [{ label: `Estimativa (${comp.currency})`, data: mGross, backgroundColor: '#4f46e5', borderRadius: 6 }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
          });
          return;
        }

        const allPeriodRecs = getCompanyRecordsForPeriod(comp.id, viewDate);
        const hasAbsence = allPeriodRecs.some(r => r.dayType === 'absence');
        const recs = allPeriodRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
        document.getElementById('indiv-report-period').textContent = `${esc(comp.name)} · ${viewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`;

        let netMin = 0, otMin = 0, nightMin = 0, satMin = 0, sunMin = 0, gross = 0;
        recs.forEach(r => {
          const c = calculateRecordMetrics(r, comp);
          netMin += c.netMin;
          otMin += c.overtimeMin;
          nightMin += c.nightMin;
          satMin += c.satMin;
          sunMin += c.sunMin;
          gross += c.gross;
        });
        const monthlyBonus = getMonthlyBonuses(comp, recs.length, hasAbsence);
        gross += monthlyBonus;

        document.getElementById('indiv-report-breakdown').innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Total Líquido</p><p class="font-bold text-slate-900 text-sm mt-0.5">${formatHours(netMin)}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Horas Extras</p><p class="font-bold text-amber-600 text-sm mt-0.5">${formatHours(otMin)}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3"><p class="text-[11px] text-slate-500">Bônus / Ajudas</p><p class="font-bold text-emerald-600 text-sm mt-0.5">${formatCurrency(monthlyBonus, comp.currency)}</p></div>
          <div class="bg-indigo-50 border border-indigo-200 rounded-xl p-3"><p class="text-[11px] text-indigo-700">Estimativa Bruta</p><p class="font-bold text-indigo-700 text-sm mt-0.5">${formatCurrency(gross, comp.currency)}</p></div>
        `;
        renderReportAdditionals(nightMin, satMin, sunMin);

        // Render Calendar Format Report
        const calWrap = document.getElementById('indiv-report-calendar');
        const y = viewDate.getFullYear();
        const m = viewDate.getMonth();
        const firstDow = new Date(y, m, 1).getDay();
        const daysInM = new Date(y, m + 1, 0).getDate();
        const calCells = [];
        for (let i = 0; i < firstDow; i++) calCells.push('<div></div>');
        for (let d = 1; d <= daysInM; d++) {
          const isoPrefix = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const dayAll = allPeriodRecs.filter(r => r.start && r.start.startsWith(isoPrefix));
          const hasAbs = dayAll.some(r => r.dayType === 'absence');
          const hasOff = dayAll.some(r => r.dayType === 'off');
          const dayWorked = dayAll.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
          let dayNet = 0, dayOt = 0, dayNight = false;
          dayWorked.forEach(r => {
            const c = calculateRecordMetrics(r, comp);
            dayNet += c.netMin;
            dayOt += c.overtimeMin;
            if (r.shift === 'night') dayNight = true;
          });
          const hasNote = dayAll.some(r => r.note && r.note.trim());

          let cls = 'bg-slate-50/70 text-slate-400 border-slate-100';
          let subHtml = '<span class="text-[10px] opacity-40">—</span>';
          let dotCls = 'bg-indigo-500';

          if (hasAbs) {
            cls = 'bg-rose-50 text-rose-700 border-rose-200';
            subHtml = '<span class="text-[9px] font-bold">Falta</span>';
          } else if (hasOff && dayWorked.length === 0) {
            cls = 'bg-slate-200/80 text-slate-700 border-slate-300';
            subHtml = '<span class="text-[9px] font-semibold">Folga</span>';
          } else if (dayWorked.length > 0) {
            if (dayNight && dayOt > 0) {
              cls = 'bg-slate-800 text-amber-300 border-2 border-amber-400';
              dotCls = 'bg-amber-300';
            } else if (dayNight) {
              cls = 'bg-slate-800 text-white border-slate-900';
              dotCls = 'bg-sky-400';
            } else if (dayOt > 0) {
              cls = 'bg-amber-50 text-amber-900 border-amber-300';
              dotCls = 'bg-amber-600';
            } else {
              cls = 'bg-indigo-50 text-indigo-900 border-indigo-200';
              dotCls = 'bg-indigo-600';
            }
            subHtml = `<span class="text-[10px] font-extrabold tabular-nums leading-tight">${formatHours(dayNet)}</span>${dayOt > 0 ? `<span class="text-[9px] font-semibold opacity-85 tabular-nums leading-none">+${formatHours(dayOt)}</span>` : ''}`;
          }

          calCells.push(`
            <div class="rounded-xl border p-1.5 min-h-[54px] flex flex-col justify-between ${cls}">
              <div class="flex items-center justify-between w-full">
                <span class="text-[10px] font-bold tabular-nums">${d}</span>
                ${hasNote ? `<span title="Possui observação" class="w-1.5 h-1.5 rounded-full ${dotCls}"></span>` : ''}
              </div>
              <div class="flex flex-col items-center justify-center text-center mt-0.5">${subHtml}</div>
            </div>
          `);
        }
        calWrap.innerHTML = calCells.join('');

        // Render Notes List
        const notesBox = document.getElementById('indiv-report-notes');
        const notedRecs = allPeriodRecs
          .filter(r => r.note && r.note.trim())
          .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
        if (!notedRecs.length) {
          notesBox.innerHTML = '<p class="text-slate-400">Nenhuma observação registrada neste período.</p>';
        } else {
          notesBox.innerHTML = notedRecs.map(r => {
            const dt = new Date(r.start);
            const dateStr = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', weekday: 'short' });
            const tag = r.dayType === 'absence' ? 'Falta' : r.dayType === 'off' ? 'Folga' : (r.shift === 'night' ? 'Noite' : 'Dia');
            return `<div class="flex items-start gap-2 py-1.5 border-b border-slate-100 last:border-0">
              <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px] shrink-0">${esc(dateStr)} · ${tag}</span>
              <p class="text-slate-700 leading-snug">${esc(r.note)}</p>
            </div>`;
          }).join('');
        }
      }

      function renderCompanyChart() {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;
        const recs = getCompanyRecordsForPeriod(comp.id, viewDate).filter(r => r.end);
        const daysInMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
        const labels = [];
        const dataHours = [];
        const bgColors = [];

        for (let d = 1; d <= daysInMonth; d++) {
          labels.push(String(d));
          const dt = new Date(viewDate.getFullYear(), viewDate.getMonth(), d);
          const isoPrefix = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          let dayMin = 0;
          recs.filter(r => r.start.startsWith(isoPrefix)).forEach(r => {
            dayMin += calculateRecordMetrics(r, comp).netMin;
          });
          dataHours.push(Number((dayMin / 60).toFixed(2)));
          const dow = dt.getDay();
          bgColors.push(dow === 0 || dow === 6 ? '#F59E0B' : '#0891B2');
        }

        const ctx = document.getElementById('company-daily-chart').getContext('2d');
        if (companyDailyChartInstance) companyDailyChartInstance.destroy();
        const themeOpts = typeof getChartThemeOptions === 'function'
          ? getChartThemeOptions({ plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'Horas' } }, x: {} } })
          : { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'Horas' } } } };
        companyDailyChartInstance = new Chart(ctx, {
          type: 'bar',
          data: {
            labels,
            datasets: [{ label: 'Horas trabalhadas', data: dataHours, backgroundColor: bgColors, borderRadius: 6 }]
          },
          options: themeOpts
        });
      }

      function renderPaymentsTab() {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;
        const allPeriodRecs = getCompanyRecordsForPeriod(comp.id, viewDate);
        const hasAbsence = allPeriodRecs.some(r => r.dayType === 'absence');
        const recs = allPeriodRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
        let baseSum = 0, otSum = 0, nightSum = 0, wkndSum = 0, gross = 0;
        recs.forEach(r => {
          const c = calculateRecordMetrics(r, comp);
          baseSum += c.basePay || 0;
          otSum += c.otExtraPay || 0;
          nightSum += c.nightExtraPay || 0;
          wkndSum += c.weekendExtraPay || 0;
          gross += c.gross;
        });
        const bonusSum = getMonthlyBonuses(comp, recs.length, hasAbsence);
        gross += bonusSum;

        const pays = state.payments
          .filter(p => p.companyId === comp.id)
          .sort((a, b) => b.date.localeCompare(a.date));
        const totalPaid = pays.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
        const diff = totalPaid - gross;

        document.getElementById('payments-reconciliation').innerHTML = `
          <div class="flex items-center justify-between font-bold text-slate-700 pb-1.5 border-b border-slate-100">
            <span>Conferência da Estimativa</span>
            <span class="text-[11px] font-medium text-slate-400">${comp.stackRule === 'sum' ? 'Percentuais somados' : 'Maior percentual (sem sobrepor)'}</span>
          </div>
          <div class="flex justify-between"><span>Horas trabalhadas + bônus/h</span><span class="font-semibold tabular-nums">${formatCurrency(baseSum, comp.currency)}</span></div>
          <div class="flex justify-between"><span>Adicional hora extra</span><span class="font-semibold tabular-nums">${formatCurrency(otSum, comp.currency)}</span></div>
          <div class="flex justify-between"><span>Adicional noturno</span><span class="font-semibold tabular-nums">${formatCurrency(nightSum, comp.currency)}</span></div>
          <div class="flex justify-between"><span>Adicional sábado / domingo</span><span class="font-semibold tabular-nums">${formatCurrency(wkndSum, comp.currency)}</span></div>
          <div class="flex justify-between"><span>Bônus e ajudas mensais ${hasAbsence ? "(assiduidade zerada)" : ""}</span><span class="font-semibold text-emerald-600 tabular-nums">${formatCurrency(bonusSum, comp.currency)}</span></div>
          <div class="flex justify-between pt-1.5 border-t border-slate-100 font-bold text-indigo-700"><span>Estimativa Bruta Total</span><span class="tabular-nums">${formatCurrency(gross, comp.currency)}</span></div>
        `;

        document.getElementById('payments-summary-cards').innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3"><p class="text-[11px] text-slate-500">Estimativa Mês</p><p class="font-bold text-slate-900 text-sm mt-0.5">${formatCurrency(gross, comp.currency)}</p></div>
          <div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-3"><p class="text-[11px] text-emerald-700">Recebido</p><p class="font-bold text-emerald-700 text-sm mt-0.5">${formatCurrency(totalPaid, comp.currency)}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3"><p class="text-[11px] text-slate-500">Diferença</p><p class="font-bold ${diff >= 0 ? 'text-emerald-600' : 'text-amber-600'} text-sm mt-0.5">${formatCurrency(diff, comp.currency)}</p></div>
        `;

        const list = document.getElementById('payments-list');
        list.innerHTML = pays.length === 0
          ? '<div class="text-center py-8 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-500">Nenhum pagamento registrado para esta empresa.</div>'
          : pays.map(p => `
              <div class="bg-white border border-slate-200 rounded-2xl p-3.5 flex items-center justify-between">
                <div>
                  <p class="font-bold text-slate-900 text-sm">${formatCurrency(p.amount, comp.currency)}</p>
                  <p class="text-xs text-slate-500">${new Date(p.date + 'T12:00:00').toLocaleDateString('pt-BR')} ${p.note ? `· ${esc(p.note)}` : ''}</p>
                </div>
                <button type="button" data-delete-payment="${esc(p.id)}" class="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition">
                  <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
              </div>
            `).join('');
        lucide.createIcons();
      }

      // ==================== GENERAL REPORT VIEW ====================
      function openGeneralReportView() {
        showMainView('view-general-report');

        const filterSel = document.getElementById('gen-company-filter');
        const currentVal = filterSel.value || 'all';
        filterSel.innerHTML = '<option value="all">Todas as empresas</option>' +
          state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
        filterSel.value = state.companies.some(c => c.id === currentVal) ? currentVal : 'all';

        renderGeneralReport();
      }

      function renderGeneralReport() {
        const isAnnual = genReportMode === 'annual';
        const year = genViewDate.getFullYear();
        document.getElementById('gen-month-label').textContent = isAnnual
          ? `Ano ${year}`
          : genViewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        const filterId = document.getElementById('gen-company-filter').value;
        const targetCompanies = filterId === 'all' ? state.companies : state.companies.filter(c => c.id === filterId);

        let grandMin = 0;
        let grandDays = 0;
        const labels = [];
        const hoursData = [];
        const rowsHtml = [];

        if (isAnnual) {
          const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
          for (let m = 0; m < 12; m++) {
            let mMin = 0, mDays = 0;
            targetCompanies.forEach(comp => {
              const recs = getCompanyRecordsForPeriod(comp.id, new Date(year, m, 1))
                .filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
              const dSet = new Set();
              recs.forEach(r => {
                mMin += calculateRecordMetrics(r, comp).netMin;
                dSet.add(r.start.slice(0, 10));
              });
              mDays += dSet.size;
            });
            grandMin += mMin; grandDays += mDays;
            labels.push(monthNames[m]);
            hoursData.push(Number((mMin / 60).toFixed(1)));
            rowsHtml.push(`<div class="p-3.5 flex items-center justify-between gap-3">
              <p class="font-bold text-slate-900 text-xs">${monthNames[m]} / ${year}</p>
              <p class="text-xs text-slate-500">${mDays} dias · <strong class="text-indigo-600">${formatHours(mMin)}</strong></p>
            </div>`);
          }
        } else {
        targetCompanies.forEach(comp => {
          const allRecs = getCompanyRecordsForPeriod(comp.id, genViewDate);
          const hasAbs = allRecs.some(r => r.dayType === 'absence');
          const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
          let compMin = 0;
          let compGross = 0;
          const days = new Set();
          recs.forEach(r => {
            const calc = calculateRecordMetrics(r, comp);
            compMin += calc.netMin;
            compGross += calc.gross;
            days.add(r.start.slice(0, 10));
          });
          compGross += getMonthlyBonuses(comp, recs.length, hasAbs);
          grandMin += compMin;
          grandDays += days.size;
          labels.push(comp.name);
          hoursData.push(Number((compMin / 60).toFixed(2)));

          rowsHtml.push(`
            <div class="p-4 flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="font-bold text-slate-900 text-sm truncate">${esc(comp.name)}</p>
                <p class="text-xs text-slate-500">${days.size} dias · ${recs.length} registros</p>
              </div>
              <div class="text-right shrink-0">
                <p class="font-bold text-slate-900 text-sm tabular-nums">${formatHours(compMin)}</p>
                <p class="text-xs font-semibold text-indigo-600 tabular-nums">${formatCurrency(compGross, comp.currency)}</p>
              </div>
            </div>
          `);
        });
        }

        document.getElementById('gen-totals-grid').innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3"><p class="text-[11px] text-slate-500">Empresas</p><p class="text-lg font-extrabold text-slate-900 mt-0.5">${targetCompanies.length}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3"><p class="text-[11px] text-slate-500">Total Horas</p><p class="text-lg font-extrabold text-indigo-600 mt-0.5 tabular-nums">${formatHours(grandMin)}</p></div>
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3"><p class="text-[11px] text-slate-500">Dias Somados</p><p class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">${grandDays}</p></div>
        `;

        document.getElementById('gen-company-breakdown-list').innerHTML = rowsHtml.length
          ? rowsHtml.join('')
          : '<p class="p-5 text-center text-xs text-slate-400">Nenhuma empresa encontrada.</p>';

        const paysList = state.payments
          .filter(p => filterId === 'all' || p.companyId === filterId)
          .sort((a, b) => b.date.localeCompare(a.date));
        document.getElementById('gen-payments-list').innerHTML = paysList.length
          ? paysList.map(p => {
              const comp = state.companies.find(c => c.id === p.companyId);
              const cName = comp ? comp.name : 'Empresa';
              const cCurr = comp ? comp.currency : '¥';
              return `<div class="p-3.5 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-bold text-slate-900 text-xs truncate">${esc(cName)}</p>
                  <p class="text-[11px] text-slate-500">${new Date(p.date + 'T12:00:00').toLocaleDateString('pt-BR')} ${p.note ? `· ${esc(p.note)}` : ''}</p>
                </div>
                <p class="font-bold text-emerald-600 text-sm tabular-nums shrink-0">${formatCurrency(p.amount, cCurr)}</p>
              </div>`;
            }).join('')
          : '<p class="p-5 text-center text-xs text-slate-400">Nenhum pagamento registrado.</p>';

        const ctx = document.getElementById('general-companies-chart').getContext('2d');
        if (generalChartInstance) generalChartInstance.destroy();
        generalChartInstance = new Chart(ctx, {
          type: 'bar',
          data: {
            labels,
            datasets: [{ label: 'Horas no mês', data: hoursData, backgroundColor: '#4f46e5', borderRadius: 8 }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true } }
          }
        });
      }

      // ==================== CSV EXPORT ====================
      function downloadFile(filename, content, mime = 'text/csv;charset=utf-8;') {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }

      function exportCsv(companiesList, refDate, filename) {
        const lines = ['Empresa,Data,Turno,Entrada,Saida,Intervalo(min),Liquido(min),Noturno(min),Sabado(min),Domingo(min),Estimativa,Moeda,Observacao'];
        companiesList.forEach(comp => {
          const recs = getCompanyRecordsForPeriod(comp.id, refDate).filter(r => r.end);
          recs.forEach(r => {
            const c = calculateRecordMetrics(r, comp);
            lines.push([
              `"${esc(comp.name)}"`,
              r.start.slice(0, 10),
              r.shift === 'night' ? 'Noite' : 'Dia',
              r.start.slice(11, 16),
              r.end.slice(11, 16),
              c.totalBreakMin || 0,
              c.netMin,
              c.nightMin || 0,
              c.satMin || 0,
              c.sunMin || 0,
              c.gross.toFixed(2),
              comp.currency,
              `"${(r.note || '').replace(/"/g, '""')}"`
            ].join(','));
          });
        });
        downloadFile(filename, lines.join('\n'));
        showToast('CSV exportado!', 'success');
      }

      // ==================== COMPANY MODAL ====================
      function syncCompanyEmploymentFields() {
        const typeEl = document.getElementById('comp-employment-type');
        const wrapEl = document.getElementById('comp-staffing-agency-wrap');
        const agencyEl = document.getElementById('comp-staffing-agency');
        if (!typeEl || !wrapEl || !agencyEl) return;
        const isOutsourced = typeEl.value === 'outsourced';
        wrapEl.classList.toggle('hidden', !isOutsourced);
        agencyEl.required = isOutsourced;
      }

      function openCompanyModal(companyId = null) {
        const isEdit = Boolean(companyId);
        const comp = isEdit ? state.companies.find(c => c.id === companyId) : null;
        document.getElementById('modal-company-title').textContent = isEdit ? `Configurar: ${esc(comp.name)}` : 'Nova Empresa';
        document.getElementById('comp-id').value = comp ? comp.id : '';
        document.getElementById('comp-name').value = comp ? comp.name : '';
        const employmentType = comp && comp.employmentType === 'outsourced' ? 'outsourced' : 'direct';
        const compTypeEl = document.getElementById('comp-employment-type');
        const compAgencyEl = document.getElementById('comp-staffing-agency');
        if (compTypeEl) compTypeEl.value = employmentType;
        if (compAgencyEl) compAgencyEl.value = comp && typeof comp.staffingAgency === 'string' ? comp.staffingAgency : '';
        syncCompanyEmploymentFields();
        document.getElementById('comp-currency').value = comp ? comp.currency : '¥';
        document.getElementById('comp-hourly-rate').value = comp ? comp.hourlyRate : 1200;
        document.getElementById('comp-closing-day').value = comp ? comp.closingDay : 'last';
        document.getElementById('comp-payment-day').value = comp && comp.paymentDay ? comp.paymentDay : '';
        document.getElementById('comp-payment-month-offset').value = comp && comp.paymentMonthOffset !== undefined ? String(comp.paymentMonthOffset) : '1';
        document.getElementById('comp-payment-weekend-rule').value = comp && comp.paymentWeekendRule ? comp.paymentWeekendRule : 'prev_friday';
        document.getElementById('comp-goal-hours').value = comp ? comp.goalHours : 160;
        document.getElementById('comp-ot-pct').value = comp ? comp.overtimePct : 25;
        document.getElementById('comp-normal-hours').value = comp ? (comp.normalHours !== undefined ? comp.normalHours : Math.floor(comp.overtimeAfter || 8)) : 7;
        document.getElementById('comp-normal-mins').value = comp ? (comp.normalMins !== undefined ? comp.normalMins : 0) : 50;
        document.getElementById('comp-night-pct').value = comp ? comp.nightPct : 25;
        document.getElementById('comp-bonus-hour').value = comp ? (comp.bonusPerHour || 0) : 0;
        document.getElementById('comp-bonus-rent').value = comp ? (comp.bonusRent || 0) : 0;
        document.getElementById('comp-bonus-fuel').value = comp ? (comp.bonusFuel || 0) : 0;
        document.getElementById('comp-bonus-fuel-daily').value = comp ? (comp.bonusFuelDaily || 0) : 0;
        document.getElementById('comp-bonus-attendance').value = comp ? (comp.bonusAttendance || 0) : 0;
        document.getElementById('comp-bonus-other').value = comp ? (comp.bonusOther || 0) : 0;
        document.getElementById('comp-sat-pct').value = comp ? comp.satPct : 0;
        document.getElementById('comp-sun-pct').value = comp ? comp.sunPct : 35;
        document.getElementById('comp-night-start').value = comp ? comp.nightStart : '22:00';
        document.getElementById('comp-night-end').value = comp ? comp.nightEnd : '05:00';
        document.getElementById('comp-stack-rule').value = comp ? (comp.stackRule || 'highest') : 'highest';
        document.getElementById('comp-weekend-rule').value = comp ? (comp.weekendRule || 'minute') : 'entry';
        document.getElementById('comp-break-day').value = comp ? (comp.breakDayMin !== undefined ? comp.breakDayMin : 70) : 70;
        document.getElementById('comp-break-day-extra').value = comp ? (comp.breakDayExtraMin !== undefined ? comp.breakDayExtraMin : 30) : 30;
        document.getElementById('comp-break-night').value = comp ? (comp.breakNightMin !== undefined ? comp.breakNightMin : 70) : 70;
        document.getElementById('comp-break-night-extra').value = comp ? (comp.breakNightExtraMin !== undefined ? comp.breakNightExtraMin : 30) : 30;
        document.getElementById('comp-break-night-inside').value = comp ? (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null ? comp.breakNightInsideMin : '') : 60;

        tempCompanyImage = comp ? (comp.image || '') : '';
        document.getElementById('comp-img-search-panel').classList.add('hidden');
        document.getElementById('comp-img-results').innerHTML = '';
        document.getElementById('comp-img-search-status').classList.add('hidden');
        document.getElementById('comp-img-url-input').value = tempCompanyImage.startsWith('http') ? tempCompanyImage : '';
        document.getElementById('comp-img-query').value = comp ? comp.name : '';
        updateCompanyImagePreview();

        document.getElementById('btn-delete-company').classList.toggle('hidden', !isEdit);
        document.getElementById('modal-company').classList.remove('hidden');
        lucide.createIcons();
      }

      function updateCompanyImagePreview() {
        const prev = document.getElementById('comp-image-preview');
        const removeBtn = document.getElementById('btn-remove-comp-image');
        const safePreviewImg = isSafeCompanyImage(tempCompanyImage) ? tempCompanyImage.trim() : '';
        if (safePreviewImg) {
          prev.textContent = '';
          const img = document.createElement('img');
          img.src = safePreviewImg;
          img.alt = 'Logo';
          img.className = 'w-full h-full object-cover';
          prev.appendChild(img);
          removeBtn.classList.remove('hidden');
        } else {
          prev.innerHTML = '<i data-lucide="building-2" class="w-7 h-7"></i>';
          removeBtn.classList.add('hidden');
          lucide.createIcons();
        }
      }

      // ==================== RECORD MODAL ====================
      function updateRecordLivePreview() {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        const box = document.getElementById('rec-live-preview');
        const startVal = document.getElementById('rec-start').value;
        const endVal = document.getElementById('rec-end').value;
        if (!comp || !startVal || !endVal) { box.classList.add('hidden'); return; }
        const fakeRec = {
          start: startVal,
          end: endVal,
          shift: document.getElementById('rec-shift').value,
          breakNormalMin: Number(document.getElementById('rec-break-normal').value) || 0,
          breakExtraMin: Number(document.getElementById('rec-break-extra').value) || 0
        };
        const c = calculateRecordMetrics(fakeRec, comp);
        box.textContent = `Comum: ${formatHours(c.normalMin)} · Extra: ${formatHours(c.overtimeMin)} · Total: ${formatHours(c.netMin)} (Int. ${c.totalBreakMin}m)`;
        box.classList.remove('hidden');
      }

      ['rec-start', 'rec-end', 'rec-break-normal', 'rec-break-extra', 'rec-shift'].forEach(id => {
        document.getElementById(id).addEventListener('input', updateRecordLivePreview);
      });

      function toggleRecordDayTypeFields() {
        const dt = document.getElementById('rec-day-type').value;
        const isWorked = dt === 'worked';
        document.getElementById('rec-shift-wrap').classList.toggle('hidden', !isWorked);
        document.getElementById('rec-work-fields').classList.toggle('hidden', !isWorked);
        document.getElementById('rec-start').required = isWorked;
        if (!isWorked) document.getElementById('rec-live-preview').classList.add('hidden');
        else updateRecordLivePreview();
      }
      document.getElementById('rec-day-type').addEventListener('change', toggleRecordDayTypeFields);

      document.getElementById('indiv-mode-monthly').addEventListener('click', () => {
        indivReportMode = 'monthly';
        document.getElementById('indiv-mode-monthly').className = 'px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
        document.getElementById('indiv-mode-annual').className = 'px-3 py-1.5 rounded-lg text-slate-600 transition';
        renderIndividualReport();
      });
      document.getElementById('indiv-mode-annual').addEventListener('click', () => {
        indivReportMode = 'annual';
        document.getElementById('indiv-mode-annual').className = 'px-3 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
        document.getElementById('indiv-mode-monthly').className = 'px-3 py-1.5 rounded-lg text-slate-600 transition';
        renderIndividualReport();
      });

      document.getElementById('gen-mode-monthly').addEventListener('click', () => {
        genReportMode = 'monthly';
        document.getElementById('gen-mode-monthly').className = 'px-2.5 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
        document.getElementById('gen-mode-annual').className = 'px-2.5 py-1.5 rounded-lg text-slate-600 transition';
        renderGeneralReport();
      });
      document.getElementById('gen-mode-annual').addEventListener('click', () => {
        genReportMode = 'annual';
        document.getElementById('gen-mode-annual').className = 'px-2.5 py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
        document.getElementById('gen-mode-monthly').className = 'px-2.5 py-1.5 rounded-lg text-slate-600 transition';
        renderGeneralReport();
      });

      function openRecordModal(recordId = null) {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;
        const isEdit = Boolean(recordId);
        const rec = isEdit ? state.records.find(r => r.id === recordId) : null;
        document.getElementById('modal-record-title').textContent = isEdit ? 'Editar Registro' : 'Novo Registro';
        document.getElementById('rec-id').value = rec ? rec.id : '';
        document.getElementById('rec-day-type').value = rec && rec.dayType ? rec.dayType : 'worked';
        document.getElementById('rec-shift').value = rec ? rec.shift : selectedShift;
        toggleRecordDayTypeFields();
        document.getElementById('rec-start').value = rec ? rec.start : toLocalInputValue(new Date());
        document.getElementById('rec-end').value = rec && rec.end ? rec.end : '';
        const defNormal = selectedShift === 'night' ? (comp.breakNightMin ?? 70) : (comp.breakDayMin ?? 70);
        document.getElementById('rec-break-normal').value = rec ? (rec.breakNormalMin !== undefined ? rec.breakNormalMin : (rec.breakMin ?? defNormal)) : defNormal;
        document.getElementById('rec-break-extra').value = rec ? (rec.breakExtraMin ?? 0) : 0;
        document.getElementById('rec-note').value = rec ? (rec.note || '') : '';
        updateRecordLivePreview();
        document.getElementById('btn-delete-record').classList.toggle('hidden', !isEdit);
        document.getElementById('btn-duplicate-modal-record').classList.toggle('hidden', !(isEdit && rec && rec.end));
        loadModalRecordDailyPhoto(rec);
        document.getElementById('modal-record').classList.remove('hidden');
      }

      function duplicateRecord(recordId) {
        const orig = state.records.find(r => r.id === recordId);
        if (!orig || !orig.start || !orig.end) return;
        const nextStart = new Date(orig.start);
        nextStart.setDate(nextStart.getDate() + 1);
        const nextEnd = new Date(orig.end);
        nextEnd.setDate(nextEnd.getDate() + 1);
        const previousState = JSON.parse(JSON.stringify(state));
        state.records.push({
          id: `r_${Date.now()}`,
          companyId: orig.companyId,
          shift: orig.shift,
          start: toLocalInputValue(nextStart),
          end: toLocalInputValue(nextEnd),
          breakNormalMin: orig.breakNormalMin !== undefined ? orig.breakNormalMin : (orig.breakMin || 0),
          breakExtraMin: orig.breakExtraMin || 0,
          rateSnapshot: orig.rateSnapshot || buildRateSnapshot(state.companies.find(c => c.id === orig.companyId)),
          note: orig.note || ''
        });
        logHistory(orig.companyId, 'Duplicação', `Duplicado para ${toLocalInputValue(nextStart).slice(0, 10)}`, null, state.records[state.records.length - 1].id);
        if (!saveState()) {
          state = previousState;
          return;
        }
        renderCompanyView();
        showToast('Registro duplicado para o dia seguinte!', 'success');
      }

      function renderHistoryModal() {
        const list = document.getElementById('history-list');
        const items = (state.history || []).filter(h => h.companyId === activeCompanyId);
        if (items.length === 0) {
          list.innerHTML = '<p class="text-center text-slate-400 py-8">Nenhuma alteração registrada ainda.</p>';
          return;
        }
        list.innerHTML = items.map(h => `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700">${esc(h.action)}</span>
                <span class="text-[11px] text-slate-400">${new Date(h.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <p class="text-xs font-medium text-slate-700 mt-1">${esc(h.summary)}</p>
            </div>
            ${h.snapshotBefore ? `<button type="button" data-restore-history="${esc(h.id)}" class="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-indigo-50 text-indigo-600 font-semibold text-[11px] shrink-0">Restaurar</button>` : ''}
          </div>
        `).join('');
      }

      document.getElementById('btn-open-history').addEventListener('click', () => {
        renderHistoryModal();
        document.getElementById('modal-history').classList.remove('hidden');
      });

      document.addEventListener('click', (e) => {
        const calBtn = e.target.closest('[data-cal-day]');
        if (calBtn) {
          const day = calBtn.dataset.calDay;
          const existing = state.records.find(r => r.companyId === activeCompanyId && r.start.startsWith(day));
          if (existing) {
            openRecordModal(existing.id);
          } else {
            openRecordModal(null);
            document.getElementById('rec-start').value = `${day}T08:00`;
            document.getElementById('rec-end').value = `${day}T17:00`;
            updateRecordLivePreview();
          }
          return;
        }
        const restBtn = e.target.closest('[data-restore-history]');
        if (restBtn) {
          const h = (state.history || []).find(x => x.id === restBtn.dataset.restoreHistory);
          if (!h || !h.snapshotBefore) return;
          const previousState = JSON.parse(JSON.stringify(state));
          const snap = JSON.parse(JSON.stringify(h.snapshotBefore));
          const idx = state.records.findIndex(r => r.id === snap.id);
          if (idx !== -1) state.records[idx] = snap;
          else state.records.push(snap);
          logHistory(activeCompanyId, 'Restauração', `Restaurado registro de ${snap.start.slice(0, 10)}`, null, snap.id);
          if (!saveState()) {
            state = previousState;
            return;
          }
          renderCompanyView();
          renderHistoryModal();
          showToast('Registro restaurado!', 'success');
        }
      });


      async function renderPayslipsList() {
        const list = document.getElementById('payslips-list');
        if (!list || !activeCompanyId) return;
        const items = await listPayslipsByCompany(activeCompanyId);
        if (items.length === 0) {
          list.innerHTML = '<p class="text-center py-4 text-xs text-slate-400 bg-slate-50 rounded-xl border border-slate-200">Nenhum holerite anexado.</p>';
          return;
        }
        list.innerHTML = items.map(item => `
          <div class="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <p class="font-semibold text-slate-900 text-xs truncate">${esc(item.name)}</p>
              <p class="text-[11px] text-slate-400">${new Date(item.createdAt).toLocaleDateString('pt-BR')} · ${(item.size / 1024).toFixed(0)} KB</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-view-payslip="${esc(item.id)}" class="p-2 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition" title="Visualizar">
                <i data-lucide="eye" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-del-payslip="${esc(item.id)}" class="p-2 rounded-lg text-rose-500 hover:bg-rose-50 transition" title="Excluir">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        `).join('');
        lucide.createIcons();
      }

      // ==================== EXCEL (.XLSX) EXPORT ====================
      function exportExcel(companiesList, refDate, filename) {
        if (typeof XLSX === 'undefined') {
          exportCsv(companiesList, refDate, filename.replace(/\.xlsx$/i, '.csv'));
          return;
        }
        const rows = [];
        const summaryRows = [];
        companiesList.forEach(comp => {
          const allRecs = getCompanyRecordsForPeriod(comp.id, refDate);
          const hasAbs = allRecs.some(r => r.dayType === 'absence');
          const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
          let sumMin = 0, sumOt = 0, sumNight = 0, sumSat = 0, sumSun = 0, sumGross = 0;
          recs.forEach(r => {
            const c = calculateRecordMetrics(r, comp);
            sumMin += c.netMin; sumOt += c.overtimeMin; sumNight += c.nightMin; sumSat += c.satMin; sumSun += c.sunMin; sumGross += c.gross;
            rows.push({
              Empresa: comp.name,
              Data: r.start.slice(0, 10),
              Turno: r.shift === 'night' ? 'Noite' : 'Dia',
              Entrada: r.start.slice(11, 16),
              Saida: r.end.slice(11, 16),
              Intervalo_min: c.totalBreakMin,
              Horas_Liquidas: formatHours(c.netMin),
              Horas_Extras: formatHours(c.overtimeMin),
              Noturno: formatHours(c.nightMin),
              Sabado: formatHours(c.satMin),
              Domingo: formatHours(c.sunMin),
              Estimativa: Number(c.gross.toFixed(2)),
              Moeda: comp.currency,
              Observacao: r.note || ''
            });
          });
          const bonus = getMonthlyBonuses(comp, recs.length, hasAbs);
          summaryRows.push({
            Empresa: comp.name,
            Total_Horas: formatHours(sumMin),
            Horas_Extras: formatHours(sumOt),
            Noturno: formatHours(sumNight),
            Sabado: formatHours(sumSat),
            Domingo: formatHours(sumSun),
            Bonus_Mensais: bonus,
            Estimativa_Total: Number((sumGross + bonus).toFixed(2)),
            Moeda: comp.currency
          });
        });

        const wb = XLSX.utils.book_new();
        const ws1 = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Aviso: 'Sem registros no período' }]);
        const ws2 = XLSX.utils.json_to_sheet(summaryRows.length ? summaryRows : [{ Aviso: 'Sem resumo' }]);
        XLSX.utils.book_append_sheet(wb, ws1, 'Registros');
        XLSX.utils.book_append_sheet(wb, ws2, 'Resumo');
        XLSX.writeFile(wb, filename);
        showToast('Excel (.xlsx) exportado!', 'success');
      }

      // ==================== DEPENDENTES E DESPESAS ====================
      function renderFinanceModal() {
        const deps = state.dependents || [];
        const exps = state.expenses || [];
        const totalExp = exps.reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
        const now = new Date();
        let totalEstGross = 0;
        state.companies.forEach(comp => {
          const allRecs = getCompanyRecordsForPeriod(comp.id, now);
          const hasAbs = allRecs.some(r => r.dayType === 'absence');
          const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
          recs.forEach(r => { totalEstGross += calculateRecordMetrics(r, comp).gross; });
          totalEstGross += getMonthlyBonuses(comp, recs.length, hasAbs);
        });
        const mainCurrency = state.companies[0] ? state.companies[0].currency : '¥';
        document.getElementById('finance-summary-banner').innerHTML = `
          <div><p class="text-indigo-700 font-medium">Despesas Mensais</p><p class="text-base font-extrabold text-rose-600 tabular-nums">${formatCurrency(totalExp, mainCurrency)}</p></div>
          <div><p class="text-indigo-700 font-medium">Dependentes / Saldo Est.</p><p class="text-base font-extrabold text-indigo-700 tabular-nums">${deps.length} · ${formatCurrency(totalEstGross - totalExp, mainCurrency)}</p></div>
        `;

        document.getElementById('dependents-list').innerHTML = deps.length
          ? deps.map(d => `
              <div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                <span><strong>${esc(d.name)}</strong> · ${esc(d.relation)}</span>
                <button type="button" data-del-dep="${esc(d.id)}" class="text-rose-500 hover:text-rose-700 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
              </div>
            `).join('')
          : '<p class="text-xs text-slate-400">Nenhum dependente cadastrado.</p>';

        document.getElementById('expenses-list').innerHTML = exps.length
          ? exps.map(x => `
              <div class="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                <span><strong>${esc(x.name)}</strong> (${esc(x.category)}${x.dueDay ? ` · dia ${x.dueDay}` : ''})</span>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-slate-800 tabular-nums money-val">${formatCurrency(x.amount, x.currency || mainCurrency)}</span>
                  <button type="button" data-del-exp="${esc(x.id)}" class="text-rose-500 hover:text-rose-700 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                </div>
              </div>
            `).join('')
          : '<p class="text-xs text-slate-400">Nenhuma despesa cadastrada.</p>';
        lucide.createIcons();
      }

      // ==================== EVENT LISTENERS ====================
      document.addEventListener('click', (e) => {
        const closeTarget = e.target.closest('[data-close-modal]');
        if (closeTarget) {
          closeModal(closeTarget.dataset.closeModal);
          return;
        }
        const openCompBtn = e.target.closest('[data-open-company]');
        if (openCompBtn) {
          openCompanyView(openCompBtn.dataset.openCompany);
          return;
        }
        const cfgCompBtn = e.target.closest('[data-config-company]');
        if (cfgCompBtn) {
          openCompanyModal(cfgCompBtn.dataset.configCompany);
          return;
        }
        const dupRecBtn = e.target.closest('[data-duplicate-record]');
        if (dupRecBtn) {
          duplicateRecord(dupRecBtn.dataset.duplicateRecord);
          return;
        }
        const editRecBtn = e.target.closest('[data-edit-record]');
        if (editRecBtn) {
          openRecordModal(editRecBtn.dataset.editRecord);
          return;
        }
        const delPayBtn = e.target.closest('[data-delete-payment]');
        if (delPayBtn) {
          const id = delPayBtn.dataset.deletePayment;
          openConfirm('Excluir pagamento', 'Deseja remover este registro de pagamento?', () => {
            const previousState = JSON.parse(JSON.stringify(state));
            state.payments = state.payments.filter(p => p.id !== id);
            if (state.finance && Array.isArray(state.finance.transactions)) { state.finance.transactions = state.finance.transactions.filter(t => t.linkedPaymentId !== id); }
            if (!saveState()) {
              state = previousState;
              return;
            }
            renderPaymentsTab();
            showToast('Pagamento removido.');
          });
        }
      });

      document.getElementById('btn-add-company-top').addEventListener('click', () => openCompanyModal(null));
      document.getElementById('btn-add-company-bottom').addEventListener('click', () => openCompanyModal(null));
      document.getElementById('btn-edit-current-company').addEventListener('click', () => openCompanyModal(activeCompanyId));

      document.getElementById('btn-back-home').addEventListener('click', () => {
        showMainView('view-home');
        renderHome();
      });


      document.getElementById('drawer-relatorio').addEventListener('click', () => {
        closeDrawer();
        openGeneralReportView();
      });
      document.getElementById('drawer-graficos').addEventListener('click', () => {
        closeDrawer();
        openGeneralReportView();
        document.getElementById('general-companies-chart').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      document.getElementById('drawer-pagamentos').addEventListener('click', () => {
        closeDrawer();
        openGeneralReportView();
        document.getElementById('gen-payments-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      document.getElementById('drawer-pdf').addEventListener('click', () => {
        closeDrawer();
        openGeneralReportView();
        setTimeout(() => window.print(), 250);
      });
      document.getElementById('drawer-csv').addEventListener('click', () => {
        closeDrawer();
        exportCsv(state.companies, new Date(), 'relatorio_geral_empresas.csv');
      });

      document.getElementById('btn-toggle-img-search').addEventListener('click', () => {
        const panel = document.getElementById('comp-img-search-panel');
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden') && !document.getElementById('comp-img-query').value.trim()) {
          document.getElementById('comp-img-query').value = document.getElementById('comp-name').value.trim();
        }
        lucide.createIcons();
      });

      document.getElementById('btn-run-img-search').addEventListener('click', async () => {
        const q = document.getElementById('comp-img-query').value.trim() || document.getElementById('comp-name').value.trim();
        if (!q) { showToast('Digite um nome para pesquisar.', 'error'); return; }
        const resultsEl = document.getElementById('comp-img-results');
        const statusEl = document.getElementById('comp-img-search-status');
        resultsEl.innerHTML = '';
        statusEl.textContent = 'Buscando imagens...';
        statusEl.classList.remove('hidden');

        try {
          const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=240&format=json&origin=*`;
          const res = await fetch(url);
          if (!res.ok) throw new Error('Erro na busca');
          const data = await res.json();
          const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
          const imgs = pages
            .map(p => p.imageinfo && p.imageinfo[0])
            .filter(info => info && (info.thumburl || info.url) && /^image\//i.test(info.mime || 'image/'));

          if (imgs.length === 0) {
            statusEl.textContent = 'Nenhuma imagem encontrada. Tente outro termo ou use o Google Imagens abaixo.';
            return;
          }
          statusEl.classList.add('hidden');
          imgs.forEach(info => {
            const thumb = info.thumburl || info.url;
            if (!isSafeExternalImageUrl(thumb, { wikimediaOnly: true })) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'aspect-square rounded-xl overflow-hidden border border-slate-200 hover:border-indigo-500 hover:ring-2 hover:ring-indigo-400 bg-white transition';
            const img = document.createElement('img');
            img.src = thumb;
            img.alt = 'Resultado';
            img.className = 'w-full h-full object-contain p-1';
            btn.appendChild(img);
            btn.addEventListener('click', () => {
              if (!isSafeExternalImageUrl(thumb, { wikimediaOnly: true })) {
                showToast('URL de imagem inválida ou não permitida.', 'error');
                return;
              }
              tempCompanyImage = thumb;
              document.getElementById('comp-img-url-input').value = thumb;
              updateCompanyImagePreview();
              showToast('Imagem selecionada!', 'success');
            });
            resultsEl.appendChild(btn);
          });
        } catch (err) {
          statusEl.textContent = 'Não foi possível buscar online agora. Cole o link da imagem abaixo ou envie do aparelho.';
        }
      });

      document.getElementById('btn-apply-img-url').addEventListener('click', () => {
        const val = document.getElementById('comp-img-url-input').value.trim();
        if (!val) return;
        if (!isSafeCompanyImage(val)) {
          showToast('URL de imagem inválida. Use HTTPS ou uma imagem PNG, JPEG, GIF ou WebP.', 'error');
          return;
        }
        tempCompanyImage = val;
        updateCompanyImagePreview();
        showToast('Imagem aplicada!', 'success');
      });

      document.getElementById('btn-open-google-images').addEventListener('click', () => {
        const q = document.getElementById('comp-img-query').value.trim() || document.getElementById('comp-name').value.trim() || 'logo empresa';
        window.open(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`, '_blank', 'noopener');
      });

      document.getElementById('comp-image-input').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const declaredMime = normalizeMediaMime(file.type);
        if (declaredMime && !RASTER_IMAGE_MIMES.has(declaredMime)) {
          e.target.value = '';
          showToast('Formato não permitido. Envie apenas PNG, JPEG, GIF ou WebP.', 'error');
          return;
        }
        try {
          const detected = await verifyFileBinaryType(file, RASTER_IMAGE_MIMES);
          if (!detected || (declaredMime && declaredMime !== detected)) {
            e.target.value = '';
            showToast('Arquivo de imagem inválido ou formato não suportado (use PNG, JPEG, GIF ou WebP).', 'error');
            return;
          }
        } catch (err) {
          e.target.value = '';
          showToast('Não foi possível validar o arquivo de imagem.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (!isSafeRasterDataUrl(reader.result)) {
            showToast('Conteúdo de imagem inválido ou não permitido.', 'error');
            return;
          }
          tempCompanyImage = reader.result;
          updateCompanyImagePreview();
        };
        reader.readAsDataURL(file);
      });

      document.getElementById('btn-remove-comp-image').addEventListener('click', () => {
        tempCompanyImage = '';
        document.getElementById('comp-image-input').value = '';
        updateCompanyImagePreview();
      });

      const compEmploymentTypeEl = document.getElementById('comp-employment-type');
      if (compEmploymentTypeEl) {
        compEmploymentTypeEl.addEventListener('change', syncCompanyEmploymentFields);
      }

      document.getElementById('form-company').addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('comp-id').value;
        const employmentTypeEl = document.getElementById('comp-employment-type');
        const staffingAgencyEl = document.getElementById('comp-staffing-agency');
        const employmentType = employmentTypeEl && employmentTypeEl.value === 'outsourced' ? 'outsourced' : 'direct';
        const staffingAgency = employmentType === 'outsourced'
          ? String(staffingAgencyEl ? staffingAgencyEl.value : '').trim()
          : '';
        if (employmentType === 'outsourced' && !staffingAgency) {
          showToast('Informe o nome da empreiteira.', 'error');
          if (staffingAgencyEl && typeof staffingAgencyEl.focus === 'function') staffingAgencyEl.focus();
          return;
        }
        const existingComp = id ? state.companies.find(c => c.id === id) : null;
        const payload = {
          ...(existingComp || {}),
          id: id || `comp_${Date.now()}`,
          name: document.getElementById('comp-name').value.trim(),
          employmentType,
          staffingAgency,
          image: tempCompanyImage,
          currency: document.getElementById('comp-currency').value,
          hourlyRate: Number(document.getElementById('comp-hourly-rate').value) || 0,
          closingDay: document.getElementById('comp-closing-day').value,
          paymentDay: document.getElementById('comp-payment-day').value.trim() ? Math.min(31, Math.max(1, Number(document.getElementById('comp-payment-day').value))) : null,
          paymentMonthOffset: Number(document.getElementById('comp-payment-month-offset').value ?? 1),
          paymentWeekendRule: document.getElementById('comp-payment-weekend-rule').value || 'prev_friday',
          goalHours: Number(document.getElementById('comp-goal-hours').value) || 0,
          overtimePct: Number(document.getElementById('comp-ot-pct').value) || 0,
          normalHours: Number(document.getElementById('comp-normal-hours').value) || 0,
          normalMins: Number(document.getElementById('comp-normal-mins').value) || 0,
          nightPct: Number(document.getElementById('comp-night-pct').value) || 0,
          bonusPerHour: Number(document.getElementById('comp-bonus-hour').value) || 0,
          bonusRent: Number(document.getElementById('comp-bonus-rent').value) || 0,
          bonusFuel: Number(document.getElementById('comp-bonus-fuel').value) || 0,
          bonusFuelDaily: Number(document.getElementById('comp-bonus-fuel-daily').value) || 0,
          bonusAttendance: Number(document.getElementById('comp-bonus-attendance').value) || 0,
          bonusOther: Number(document.getElementById('comp-bonus-other').value) || 0,
          satPct: Number(document.getElementById('comp-sat-pct').value) || 0,
          sunPct: Number(document.getElementById('comp-sun-pct').value) || 0,
          nightStart: document.getElementById('comp-night-start').value || '22:00',
          nightEnd: document.getElementById('comp-night-end').value || '05:00',
          stackRule: document.getElementById('comp-stack-rule').value || 'highest',
          weekendRule: document.getElementById('comp-weekend-rule').value || 'entry',
          breakDayMin: Number(document.getElementById('comp-break-day').value) || 0,
          breakDayExtraMin: Number(document.getElementById('comp-break-day-extra').value) || 0,
          breakNightMin: Number(document.getElementById('comp-break-night').value) || 0,
          breakNightExtraMin: Number(document.getElementById('comp-break-night-extra').value) || 0,
          breakNightInsideMin: document.getElementById('comp-break-night-inside').value.trim() === '' ? null : (Number(document.getElementById('comp-break-night-inside').value) || 0)
        };

        const prevCompanies = state.companies.slice();
        if (id) {
          const idx = state.companies.findIndex(c => c.id === id);
          if (idx !== -1) state.companies[idx] = payload;
        } else {
          state.companies.push(payload);
        }
        if (!saveState()) {
          state.companies = prevCompanies;
          showToast('Erro ao salvar empresa. Os dados foram mantidos para nova tentativa.', 'error');
          return;
        }
        closeModal('modal-company');
        renderHome();
        if (activeCompanyId === payload.id) renderCompanyView();
        showToast('Empresa salva!', 'success');
      });

      document.getElementById('btn-delete-company').addEventListener('click', () => {
        const id = document.getElementById('comp-id').value;
        const comp = state.companies.find(c => c.id === id);
        if (!comp) return;
        openConfirm('Mover empresa para lixeira', `A empresa "${comp.name}" e seus registros serão movidos para a lixeira recuperável. Continuar?`, () => {
          const ok = atomicStateUpdate((st) => {
            if (!Array.isArray(st.trash)) st.trash = [];
            const compRecs = st.records.filter(r => r.companyId === id);
            const compPays = st.payments.filter(p => p.companyId === id);
            const compConferences = (st.paymentConferences || []).filter(item => item.companyId === id);
            const compPayslipStatements = (st.payslipStatements || []).filter(item => item.companyId === id);
            const paymentIds = new Set(compPays.map(item => item && item.id).filter(id => id !== undefined && id !== null));
            const compFinanceTransactions = st.finance && Array.isArray(st.finance.transactions)
              ? st.finance.transactions.filter(item => item && item.linkedPaymentId !== undefined && item.linkedPaymentId !== null && paymentIds.has(item.linkedPaymentId))
              : [];
            st.trash.unshift({
              id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              deletedAt: new Date().toISOString(),
              entityType: 'company',
              label: `Empresa: ${comp.name}`,
              item: JSON.parse(JSON.stringify(comp)),
              extra: {
                version: 2,
                records: JSON.parse(JSON.stringify(compRecs)),
                payments: JSON.parse(JSON.stringify(compPays)),
                paymentConferences: JSON.parse(JSON.stringify(compConferences)),
                payslipStatements: JSON.parse(JSON.stringify(compPayslipStatements)),
                financeTransactions: JSON.parse(JSON.stringify(compFinanceTransactions))
              }
            });
            st.companies = st.companies.filter(c => c.id !== id);
            st.records = st.records.filter(r => r.companyId !== id);
            st.payments = st.payments.filter(p => p.companyId !== id);
            st.paymentConferences = (st.paymentConferences || []).filter(item => item.companyId !== id);
            st.payslipStatements = (st.payslipStatements || []).filter(item => item.companyId !== id);
            if (st.finance && Array.isArray(st.finance.transactions)) {
              st.finance.transactions = st.finance.transactions.filter(item => !item || !paymentIds.has(item.linkedPaymentId));
            }
            logHistory(id, 'Lixeira', `Empresa "${comp.name}" movida para lixeira`, comp, id);
          });
          if (!ok) {
            showToast('Não foi possível mover a empresa para a lixeira. Os dados foram preservados.', 'error');
            return;
          }
          closeModal('modal-company');
          if (activeCompanyId === id) {
            activeCompanyId = null;
            document.getElementById('view-company').classList.add('hidden');
            document.getElementById('view-home').classList.remove('hidden');
          }
          renderHome();
          showToast('Empresa movida para a lixeira.', 'info');
        });
      });

      // Tabs inside company
      document.querySelectorAll('.company-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchCompanyTab(btn.dataset.companyTab));
      });

      // Shift selector
      document.getElementById('shift-day-btn').addEventListener('click', () => {
        selectedShift = 'day';
        document.getElementById('shift-day-btn').className = 'shift-btn px-3.5 py-2 rounded-lg transition bg-white text-slate-900 flex items-center justify-center';
        document.getElementById('shift-night-btn').className = 'shift-btn px-3.5 py-2 rounded-lg transition text-slate-200 hover:text-white flex items-center justify-center';
      });
      document.getElementById('shift-night-btn').addEventListener('click', () => {
        selectedShift = 'night';
        document.getElementById('shift-night-btn').className = 'shift-btn px-3.5 py-2 rounded-lg transition bg-white text-slate-900 flex items-center justify-center';
        document.getElementById('shift-day-btn').className = 'shift-btn px-3.5 py-2 rounded-lg transition text-slate-200 hover:text-white flex items-center justify-center';
      });

      // Punch In / Out
      document.getElementById('btn-punch-action').addEventListener('click', () => {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (!comp) return;
        const activeRec = state.records.find(r => r.companyId === comp.id && !r.end);
        const nowStr = toLocalInputValue(new Date());

        if (!activeRec) {
          const previousState = JSON.parse(JSON.stringify(state));
          const newRec = {
            id: `r_${Date.now()}`,
            companyId: comp.id,
            shift: selectedShift,
            start: nowStr,
            end: '',
            breakNormalMin: selectedShift === 'night' ? (comp.breakNightMin ?? 70) : (comp.breakDayMin ?? 70),
            breakExtraMin: 0,
            note: ''
          };
          state.records.push(newRec);
          logHistory(comp.id, 'Entrada', `Ponto iniciado em ${nowStr.replace('T', ' ')}`, null, newRec.id);
          if (!saveState()) {
            state = previousState;
            return;
          }
          renderCompanyView();
          showToast('Entrada registrada!', 'success');
        } else {
          openConfirm('Registrar saída', `Deseja encerrar o ponto em aberto na empresa ${esc(comp.name)}?`, () => {
            const previousState = JSON.parse(JSON.stringify(state));
            const currentRec = state.records.find(r => r.id === activeRec.id);
            if (!currentRec) return;
            const snap = JSON.parse(JSON.stringify(currentRec));
            currentRec.end = nowStr;
            if (!currentRec.rateSnapshot) currentRec.rateSnapshot = buildRateSnapshot(comp);
            const totalMin = Math.max(0, Math.round((new Date(nowStr) - new Date(currentRec.start)) / 60000));
            const bNorm = currentRec.breakNormalMin !== undefined ? currentRec.breakNormalMin : (currentRec.breakMin || 0);
            const normalSpan = getNormalLimitMinutes(comp) + bNorm;
            const defExtraBreak = currentRec.shift === 'night' ? (comp.breakNightExtraMin ?? 0) : (comp.breakDayExtraMin ?? 0);
            if (totalMin - normalSpan > defExtraBreak && defExtraBreak > 0) {
              currentRec.breakExtraMin = defExtraBreak;
            }
            logHistory(comp.id, 'Saída', `Ponto encerrado em ${nowStr.replace('T', ' ')}`, snap, currentRec.id);
            if (!saveState()) {
              state = previousState;
              return;
            }
            renderCompanyView();
            showToast('Saída registrada!', 'success');
          });
        }
      });

      // Month Navigation
      document.getElementById('btn-prev-month').addEventListener('click', () => {
        viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1);
        renderCompanyView();
      });
      document.getElementById('btn-next-month').addEventListener('click', () => {
        viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
        renderCompanyView();
      });

      document.getElementById('btn-gen-prev-month').addEventListener('click', () => {
        genViewDate = new Date(genViewDate.getFullYear(), genViewDate.getMonth() - 1, 1);
        renderGeneralReport();
      });
      document.getElementById('btn-gen-next-month').addEventListener('click', () => {
        genViewDate = new Date(genViewDate.getFullYear(), genViewDate.getMonth() + 1, 1);
        renderGeneralReport();
      });
      document.getElementById('gen-company-filter').addEventListener('change', renderGeneralReport);

      // Manual Record
      document.getElementById('btn-add-manual-record').addEventListener('click', () => openRecordModal(null));
      document.getElementById('form-record').addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('rec-id').value;
        const dayType = document.getElementById('rec-day-type').value;
        let startVal = document.getElementById('rec-start').value;
        let endVal = document.getElementById('rec-end').value;
        if (dayType !== 'worked') {
          const dayPart = (startVal || toLocalInputValue(new Date())).slice(0, 10);
          startVal = `${dayPart}T08:00`;
          endVal = '';
        } else if (endVal && new Date(endVal) < new Date(startVal)) {
          showToast('A saída não pode ser anterior à entrada.', 'error');
          return;
        }
        const compObj = state.companies.find(c => c.id === activeCompanyId);
        const existingRec = id ? state.records.find(r => r.id === id) : null;
        const payload = {
          id: id || `r_${Date.now()}`,
          companyId: activeCompanyId,
          dayType,
          shift: document.getElementById('rec-shift').value,
          start: startVal,
          end: endVal,
          breakNormalMin: dayType === 'worked' ? (Number(document.getElementById('rec-break-normal').value) || 0) : 0,
          breakExtraMin: dayType === 'worked' ? (Number(document.getElementById('rec-break-extra').value) || 0) : 0,
          rateSnapshot: existingRec && existingRec.rateSnapshot ? existingRec.rateSnapshot : buildRateSnapshot(compObj),
          hasReportPhoto: existingRec ? Boolean(existingRec.hasReportPhoto) : false,
          note: document.getElementById('rec-note').value.trim()
        };
        const previousState = JSON.parse(JSON.stringify(state));
        if (id) {
          const idx = state.records.findIndex(r => r.id === id);
          if (idx !== -1) {
            logHistory(activeCompanyId, 'Edição', `Editado registro de ${startVal.slice(0, 10)}`, state.records[idx], id);
            state.records[idx] = payload;
          }
        } else {
          state.records.push(payload);
          logHistory(activeCompanyId, 'Criação', `Criado registro manual em ${startVal.slice(0, 10)}`, null, payload.id);
        }
        if (!saveState()) {
          state = previousState;
          return;
        }
        if (pendingModalPhotoRemoved && id) {
          removeDailyReportPhoto(id).then(() => renderCompanyView());
          pendingModalPhotoRemoved = false;
        } else if (pendingModalPhotoDataUrl) {
          const dUrl = pendingModalPhotoDataUrl;
          pendingModalPhotoDataUrl = null;
          saveDailyReportPhoto(payload, dUrl).then(() => renderCompanyView());
        }
        closeModal('modal-record');
        renderCompanyView();
        showToast('Registro salvo!', 'success');
      });

      document.getElementById('btn-duplicate-modal-record').addEventListener('click', () => {
        const id = document.getElementById('rec-id').value;
        closeModal('modal-record');
        duplicateRecord(id);
      });

      document.getElementById('btn-delete-record').addEventListener('click', () => {
        const id = document.getElementById('rec-id').value;
        openConfirm('Mover registro para lixeira', 'Deseja mover este registro de ponto para a lixeira recuperável?', () => {
          const ok = atomicStateUpdate((st) => {
            const target = st.records.find(r => r.id === id);
            if (!target) return false;
            if (!Array.isArray(st.trash)) st.trash = [];
            st.trash.unshift({
              id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              deletedAt: new Date().toISOString(),
              entityType: 'ponto_record',
              label: `Ponto ${(target.start || '').slice(0, 10)}`,
              item: JSON.parse(JSON.stringify(target)),
              extra: null
            });
            logHistory(activeCompanyId, 'Lixeira', `Movido para lixeira registro de ${(target.start || '').slice(0, 10)}`, target, id);
            st.records = st.records.filter(r => r.id !== id);
          });
          if (!ok) {
            showToast('Não foi possível mover o registro para a lixeira. Os dados foram preservados.', 'error');
            return;
          }
          closeModal('modal-record');
          renderCompanyView();
          showToast('Registro movido para a lixeira.', 'info');
        });
      });

      // Payments
      document.getElementById('btn-open-add-payment').addEventListener('click', () => {
        const payComp = state.companies.find(c => c.id === activeCompanyId);
        const calcPayDt = (payComp && payComp.paymentDay && typeof getCompanyPaymentDate === 'function')
          ? getCompanyPaymentDate(payComp, viewDate)
          : null;
        document.getElementById('pay-date').value = calcPayDt ? toLocalDateStr(calcPayDt) : toLocalDateStr();
        document.getElementById('pay-amount').value = '';
        document.getElementById('pay-note').value = '';
        const accs = (state.finance && state.finance.accounts) ? state.finance.accounts : [];
        const box = document.getElementById('pay-sync-fin-box');
        const sel = document.getElementById('pay-fin-account');
        if (accs.length > 0) {
          box.classList.remove('hidden');
          sel.innerHTML = accs.map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
          document.getElementById('pay-sync-fin').checked = true;
        } else {
          box.classList.add('hidden');
          document.getElementById('pay-sync-fin').checked = false;
        }
        document.getElementById('modal-payment').classList.remove('hidden');
      });

      document.getElementById('form-payment').addEventListener('submit', (e) => {
        e.preventDefault();
        const payId = `p_${Date.now()}`;
        const payDate = document.getElementById('pay-date').value;
        const payAmt = Number(document.getElementById('pay-amount').value) || 0;
        const payNote = document.getElementById('pay-note').value.trim();
        const previousState = JSON.parse(JSON.stringify(state));
        state.payments.push({ id: payId, companyId: activeCompanyId, date: payDate, amount: payAmt, note: payNote });

        if (document.getElementById('pay-sync-fin').checked) {
          const accId = document.getElementById('pay-fin-account').value;
          const comp = state.companies.find(c => c.id === activeCompanyId);
          if (!state.finance) state.finance = { accounts: [], transactions: [], goals: [], investments: [] };
          state.finance.transactions.push({
            id: `tx_pay_${payId}`,
            type: 'income',
            date: payDate,
            desc: `Salário · ${comp ? comp.name : 'Empresa'}${payNote ? ' (' + payNote + ')' : ''}`,
            amount: payAmt,
            category: 'Outros',
            currency: normalizeCurrencyCode(comp ? comp.currency : 'JPY'),
            accountId: accId,
            linkedPaymentId: payId
          });
        }

        if (!saveState()) {
          state = previousState;
          return;
        }
        closeModal('modal-payment');
        renderPaymentsTab();
        showToast('Pagamento registrado!', 'success');
      });

      // Exports & Print
      document.getElementById('btn-export-company-xlsx').addEventListener('click', () => {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (comp) exportExcel([comp], viewDate, `relatorio_${comp.name.toLowerCase().replace(/\s+/g, '_')}.xlsx`);
      });

      document.getElementById('btn-export-general-xlsx').addEventListener('click', () => {
        const filterId = document.getElementById('gen-company-filter').value;
        const list = filterId === 'all' ? state.companies : state.companies.filter(c => c.id === filterId);
        exportExcel(list, genViewDate, 'relatorio_geral_empresas.xlsx');
      });

      document.getElementById('drawer-xlsx').addEventListener('click', () => {
        closeDrawer();
        exportExcel(state.companies, new Date(), 'relatorio_geral_empresas.xlsx');
      });

      document.getElementById('drawer-finance').addEventListener('click', () => {
        closeDrawer();
        renderFinanceModal();
        document.getElementById('modal-finance').classList.remove('hidden');
      });

      document.getElementById('form-add-dependent').addEventListener('submit', (e) => {
        e.preventDefault();
        const previousState = JSON.parse(JSON.stringify(state));
        state.dependents = state.dependents || [];
        state.dependents.push({
          id: `dep_${Date.now()}`,
          name: document.getElementById('dep-name').value.trim(),
          relation: document.getElementById('dep-relation').value
        });
        if (!saveState()) {
          state = previousState;
          return;
        }
        document.getElementById('dep-name').value = '';
        renderFinanceModal();
        showToast('Dependente adicionado!', 'success');
      });

      document.getElementById('form-add-expense').addEventListener('submit', (e) => {
        e.preventDefault();
        const previousState = JSON.parse(JSON.stringify(state));
        state.expenses = state.expenses || [];
        const dueRaw = document.getElementById('exp-due-day') ? Number(document.getElementById('exp-due-day').value) : 0;
        state.expenses.push({
          id: `exp_${Date.now()}`,
          name: document.getElementById('exp-name').value.trim(),
          category: document.getElementById('exp-category').value,
          currency: normalizeCurrencyCode(document.getElementById('exp-currency') ? document.getElementById('exp-currency').value : 'JPY'),
          dueDay: dueRaw >= 1 && dueRaw <= 31 ? dueRaw : null,
          amount: Number(document.getElementById('exp-amount').value) || 0
        });
        if (!saveState()) {
          state = previousState;
          return;
        }
        document.getElementById('exp-name').value = '';
        document.getElementById('exp-amount').value = '';
        if (document.getElementById('exp-due-day')) document.getElementById('exp-due-day').value = '';
        renderFinanceModal();
        showToast('Despesa adicionada!', 'success');
      });

      document.getElementById('input-attach-payslip').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file || !activeCompanyId) return;
        const declaredMime = normalizeMediaMime(file.type);
        if (declaredMime && !PAYSLIP_ALLOWED_MIMES.has(declaredMime)) {
          showToast('Formato não permitido. Envie apenas PNG, JPEG, GIF, WebP ou PDF.', 'error');
          return;
        }
        let detectedMime = null;
        try {
          detectedMime = await verifyFileBinaryType(file, PAYSLIP_ALLOWED_MIMES);
        } catch (err) {
          showToast('Não foi possível validar o arquivo do holerite.', 'error');
          return;
        }
        if (!detectedMime || (declaredMime && declaredMime !== detectedMime)) {
          showToast('Arquivo de holerite inválido ou incompatível com o tipo declarado.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          showToast('Erro ao ler o arquivo do holerite.', 'error');
        };
        reader.onload = async () => {
          const okContent = detectedMime === 'application/pdf'
            ? isSafePdfUrl(reader.result)
            : isSafeRasterDataUrl(reader.result);
          if (!okContent) {
            showToast('Conteúdo do holerite inválido ou formato não permitido.', 'error');
            return;
          }
          try {
            const saveResult = await savePayslipRecord({
              id: `ps_${Date.now()}`,
              companyId: activeCompanyId,
              name: file.name,
              type: detectedMime,
              size: file.size,
              dataUrl: reader.result,
              createdAt: new Date().toISOString()
            });
            renderPayslipsList();
            if (!saveResult || saveResult.ok !== true || saveResult.temporary) {
              showToast('O holerite ficou apenas temporariamente disponível. O navegador não confirmou a gravação permanente; tente novamente antes de sair do app.', 'error');
              return;
            }
            showToast('Holerite anexado!', 'success');
          } catch (err) {
            showToast('Não foi possível salvar permanentemente o holerite.', 'error');
          }
        };
        reader.readAsDataURL(file);
      });

      document.addEventListener('click', async (e) => {
        const delDep = e.target.closest('[data-del-dep]');
        if (delDep) {
          const dep = (state.dependents || []).find(d => d.id === delDep.dataset.delDep);
          if (!dep) return;
          openConfirm('Mover dependente para lixeira', `Deseja mover "${dep.name}" para a lixeira recuperável?`, () => {
            const ok = atomicStateUpdate((st) => {
              if (!Array.isArray(st.trash)) st.trash = [];
              st.trash.unshift({
                id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                deletedAt: new Date().toISOString(),
                entityType: 'dependent',
                label: `Dependente: ${dep.name}`,
                item: JSON.parse(JSON.stringify(dep)),
                extra: null
              });
              st.dependents = (st.dependents || []).filter(d => d.id !== dep.id);
              logHistory(activeCompanyId || 'geral', 'Lixeira', `Dependente movido para lixeira: ${dep.name}`, dep, dep.id);
            });
            if (!ok) {
              showToast('Não foi possível mover o dependente para a lixeira. Os dados foram preservados.', 'error');
              return;
            }
            renderFinanceModal();
            showToast('Dependente movido para a lixeira.', 'info');
          });
          return;
        }
        const delExp = e.target.closest('[data-del-exp]');
        if (delExp) {
          const exp = (state.expenses || []).find(x => x.id === delExp.dataset.delExp);
          if (!exp) return;
          openConfirm('Mover despesa fixa para lixeira', `Deseja mover "${exp.name}" para a lixeira recuperável?`, () => {
            const ok = atomicStateUpdate((st) => {
              if (!Array.isArray(st.trash)) st.trash = [];
              st.trash.unshift({
                id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                deletedAt: new Date().toISOString(),
                entityType: 'fixed_expense',
                label: `Despesa fixa: ${exp.name}`,
                item: JSON.parse(JSON.stringify(exp)),
                extra: null
              });
              st.expenses = (st.expenses || []).filter(x => x.id !== exp.id);
              if (typeof logFinHistory === 'function') {
                logFinHistory('move_to_trash', `Despesa fixa movida para lixeira: ${exp.name}`, exp, {
                  origin: 'Lixeira', type: 'archive', entityType: 'fixed_expense', entityId: exp.id, amount: exp.amount, currency: exp.currency
                });
              }
            });
            if (!ok) {
              showToast('Não foi possível mover a despesa fixa para a lixeira. Os dados foram preservados.', 'error');
              return;
            }
            renderFinanceModal();
            if (typeof renderFinanceHub === 'function' && !document.getElementById('view-finance-hub').classList.contains('hidden')) renderFinanceHub();
            showToast('Despesa fixa movida para a lixeira.', 'info');
          });
          return;
        }
        const viewPs = e.target.closest('[data-view-payslip]');
        if (viewPs) {
          const items = await listPayslipsByCompany(activeCompanyId);
          const item = items.find(x => x.id === viewPs.dataset.viewPayslip);
          if (!item) return;
          document.getElementById('payslip-preview-title').textContent = item.name;
          const footer = document.getElementById('payslip-preview-footer');
          if (footer) footer.classList.add('hidden');
          const body = document.getElementById('payslip-preview-body');
          body.textContent = '';
          const itemType = String(item.type || '').toLowerCase();
          if (itemType.startsWith('image/')) {
            if (!RASTER_IMAGE_MIMES.has(itemType) || !isSafeDailyPhotoUrl(item.dataUrl)) {
              const warn = document.createElement('p');
              warn.className = 'text-xs text-rose-600 py-6 text-center';
              warn.textContent = 'Imagem inválida ou formato não permitido.';
              body.appendChild(warn);
              document.getElementById('modal-payslip-preview').classList.remove('hidden');
              return;
            }
            const img = document.createElement('img');
            img.src = item.dataUrl.trim();
            img.alt = String(item.name || 'Holerite');
            img.className = 'max-w-full max-h-[70vh] rounded-xl object-contain';
            body.appendChild(img);
          } else {
            if (!isSafePdfUrl(item.dataUrl)) {
              const warn = document.createElement('p');
              warn.className = 'text-xs text-rose-600 py-6 text-center';
              warn.textContent = 'Arquivo PDF inválido ou formato não permitido.';
              body.appendChild(warn);
              document.getElementById('modal-payslip-preview').classList.remove('hidden');
              return;
            }
            const wrap = document.createElement('div');
            wrap.className = 'text-center space-y-3 py-6';
            const p = document.createElement('p');
            p.className = 'text-xs text-slate-600';
            p.appendChild(document.createTextNode('Arquivo PDF anexado: '));
            const strong = document.createElement('strong');
            strong.textContent = String(item.name || 'holerite.pdf');
            p.appendChild(strong);
            const a = document.createElement('a');
            a.href = item.dataUrl.trim();
            a.download = String(item.name || 'holerite.pdf');
            a.className = 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold';
            a.textContent = 'Baixar PDF';
            wrap.appendChild(p);
            wrap.appendChild(a);
            body.appendChild(wrap);
          }
          document.getElementById('modal-payslip-preview').classList.remove('hidden');
          return;
        }
        const delPs = e.target.closest('[data-del-payslip]');
        if (delPs) {
          const id = delPs.dataset.delPayslip;
          openConfirm('Excluir holerite', 'Deseja remover este holerite anexado?', async () => {
            const delRes = await deletePayslipById(id);
            if (!delRes || delRes.ok !== true || delRes.persistent !== true) {
              showToast('Não foi possível excluir permanentemente o holerite.', 'error');
              return;
            }
            renderPayslipsList();
            showToast('Holerite removido.');
          });
        }
      });

      document.getElementById('btn-export-company-csv').addEventListener('click', () => {
        const comp = state.companies.find(c => c.id === activeCompanyId);
        if (comp) exportCsv([comp], viewDate, `relatorio_${comp.name.toLowerCase().replace(/\s+/g, '_')}.csv`);
      });
      document.getElementById('btn-print-company-report').addEventListener('click', () => window.print());

      document.getElementById('btn-export-general-csv').addEventListener('click', () => {
        const filterId = document.getElementById('gen-company-filter').value;
        const list = filterId === 'all' ? state.companies : state.companies.filter(c => c.id === filterId);
        exportCsv(list, genViewDate, 'relatorio_geral_empresas.csv');
      });
      document.getElementById('btn-print-general-report').addEventListener('click', () => window.print());


      // ==================== FOTO DO RELATÓRIO DIÁRIO POR DIA TRABALHADO ====================
      let pendingDailyPhotoRecordId = null;
      let pendingModalPhotoDataUrl = null;
      let pendingModalPhotoRemoved = false;
      let activePreviewPhotoRecordId = null;

      async function getDailyReportPhoto(recordId) {
        if (!recordId) return null;
        const id = `dr_${recordId}`;
        try {
          const db = await openPayslipDB();
          const res = await new Promise((res, rej) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(id);
            req.onsuccess = () => res(req.result || null);
            req.onerror = rej;
          });
          if (res) return res;
        } catch (e) {}
        return memoryPayslipsFallback.find(x => x.id === id) || null;
      }

      async function saveDailyReportPhoto(rec, dataUrl) {
        if (!rec || !dataUrl) return false;
        if (!isSafeDailyPhotoUrl(dataUrl)) {
          showToast('Foto diária inválida ou formato não permitido.', 'error');
          return false;
        }
        const photoId = `dr_${rec.id}`;
        const dateFmt = rec.start ? rec.start.slice(0, 10).split('-').reverse().join('/') : '';
        const mimeMatch = typeof dataUrl === 'string' ? dataUrl.match(/^data:([^;,]+);base64,/i) : null;
        const photoType = (mimeMatch ? normalizeMediaMime(mimeMatch[1]) : '') || 'image/jpeg';
        let saveRes = null;
        try {
          saveRes = await savePayslipRecord({
            id: photoId,
            companyId: rec.companyId,
            recordId: rec.id,
            kind: 'daily_report',
            name: `Relatório Diário ${dateFmt}`,
            type: photoType,
            dataUrl,
            createdAt: new Date().toISOString()
          });
        } catch (err) {
          showToast('Erro ao salvar permanentemente a foto do relatório.', 'error');
          return false;
        }
        if (!saveRes || saveRes.ok === false) {
          showToast('Não foi possível salvar a foto do relatório.', 'error');
          return false;
        }
        if (saveRes.temporary) {
          if (typeof memoryPayslipsFallback !== 'undefined' && Array.isArray(memoryPayslipsFallback)) {
            memoryPayslipsFallback = memoryPayslipsFallback.filter(x => x.id !== photoId);
          }
          showToast('Armazenamento permanente indisponível. A foto diária não foi salva.', 'error');
          return false;
        }
        const prevHadFlag = Object.prototype.hasOwnProperty.call(rec, 'hasReportPhoto');
        const prevHasReportPhoto = rec.hasReportPhoto;
        rec.hasReportPhoto = true;
        let stateSaved = false;
        try {
          stateSaved = saveState() !== false;
        } catch (err) {
          stateSaved = false;
        }
        if (!stateSaved) {
          if (!prevHadFlag) {
            delete rec.hasReportPhoto;
          } else {
            rec.hasReportPhoto = prevHasReportPhoto;
          }
          let rollbackFailed = false;
          try {
            if (typeof deletePayslipById === 'function') {
              const delRes = await deletePayslipById(photoId);
              if (!delRes || delRes.ok !== true || delRes.persistent !== true) {
                rollbackFailed = true;
                console.warn('Exclusão persistente da foto diária não confirmada no rollback:', delRes && delRes.error);
              }
            } else {
              rollbackFailed = true;
            }
          } catch (err) {
            rollbackFailed = true;
            console.warn('Falha ao reverter foto diária após erro em saveState():', err);
          }
          showToast(
            rollbackFailed
              ? 'Falha ao salvar o estado da foto diária e ao remover o registro temporário do armazenamento local.'
              : 'Não foi possível salvar o estado da foto diária. Nenhuma alteração foi mantida.',
            'error'
          );
          return false;
        }
        return true;
      }

      async function removeDailyReportPhoto(recordId) {
        if (!recordId) return false;
        const rec = state.records.find(r => r.id === recordId);
        const prevHadFlag = rec ? Object.prototype.hasOwnProperty.call(rec, 'hasReportPhoto') : false;
        const prevHasReportPhoto = rec ? rec.hasReportPhoto : undefined;

        const restoreFlagInMemory = () => {
          if (!rec) return;
          if (!prevHadFlag) {
            delete rec.hasReportPhoto;
          } else {
            rec.hasReportPhoto = prevHasReportPhoto;
          }
        };

        if (rec) {
          rec.hasReportPhoto = false;
          let stateSaved = false;
          try {
            stateSaved = saveState() !== false;
          } catch (err) {
            stateSaved = false;
            console.warn('Falha ao persistir estado antes de remover foto diária:', recordId, err);
          }
          if (!stateSaved) {
            restoreFlagInMemory();
            showToast('Não foi possível confirmar a atualização do estado local. A foto foi preservada no armazenamento local, mas verifique seus dados.', 'error');
            return false;
          }
        }

        let delRes = null;
        try {
          delRes = await deletePayslipById(`dr_${recordId}`);
        } catch (err) {
          delRes = { ok: false, persistent: false, error: err && err.message };
        }
        if (!delRes || delRes.ok !== true || delRes.persistent !== true) {
          if (rec) {
            restoreFlagInMemory();
            let stateRestored = false;
            try {
              stateRestored = saveState() !== false;
            } catch (err) {
              stateRestored = false;
              console.warn('Falha ao restaurar estado após erro ao excluir foto diária:', recordId, err);
            }
            if (!stateRestored) {
              console.warn('Inconsistência na remoção de foto diária: arquivo preservado no IndexedDB, mas saveState() falhou ao restaurar hasReportPhoto para o registro:', recordId, delRes && delRes.error);
              showToast('A foto foi preservada no armazenamento local, mas o estado persistido precisa de recuperação.', 'error');
            } else {
              showToast('Não foi possível remover permanentemente a foto do relatório. O estado anterior foi restaurado.', 'error');
            }
          } else {
            showToast('Não foi possível remover permanentemente a foto do relatório.', 'error');
          }
          return false;
        }
        return true;
      }

      async function compressReportImage(file) {
        if (!file) throw new Error('Arquivo ausente');
        const declaredMime = normalizeMediaMime(file.type);
        if (declaredMime && !RASTER_IMAGE_MIMES.has(declaredMime)) {
          throw new Error('Formato de imagem não permitido. Use PNG, JPEG, GIF ou WebP.');
        }
        const detectedMime = await verifyFileBinaryType(file, RASTER_IMAGE_MIMES);
        if (!detectedMime || (declaredMime && declaredMime !== detectedMime)) {
          throw new Error('Arquivo de imagem inválido ou incompatível com o tipo declarado.');
        }
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => {
            if (!isSafeRasterDataUrl(reader.result)) {
              reject(new Error('Conteúdo de imagem inválido.'));
              return;
            }
            const img = new Image();
            img.onerror = reject;
            img.onload = () => {
              const maxSide = 1600;
              let w = img.width, h = img.height;
              if (w > maxSide || h > maxSide) {
                if (w >= h) { h = Math.round(h * maxSide / w); w = maxSide; }
                else { w = Math.round(w * maxSide / h); h = maxSide; }
              }
              const c = document.createElement('canvas');
              c.width = w; c.height = h;
              c.getContext('2d').drawImage(img, 0, 0, w, h);
              resolve(c.toDataURL('image/jpeg', 0.85));
            };
            img.src = reader.result;
          };
          reader.readAsDataURL(file);
        });
      }

      async function loadModalRecordDailyPhoto(rec) {
        pendingModalPhotoDataUrl = null;
        pendingModalPhotoRemoved = false;
        const wrap = document.getElementById('rec-daily-photo-wrap');
        const prev = document.getElementById('rec-daily-photo-preview');
        const img = document.getElementById('rec-daily-photo-img');
        const btnPick = document.getElementById('btn-rec-pick-photo');
        const btnDel = document.getElementById('btn-rec-del-photo');
        const dayType = document.getElementById('rec-day-type').value;
        wrap.classList.toggle('hidden', dayType === 'off' || dayType === 'absence');
        prev.classList.add('hidden');
        btnDel.classList.add('hidden');
        btnPick.textContent = 'Galeria';
        if (rec && rec.id) {
          const photo = await getDailyReportPhoto(rec.id);
          if (photo && photo.dataUrl) {
            if (!isSafeDailyPhotoUrl(photo.dataUrl)) {
              img.removeAttribute('src');
              prev.classList.add('hidden');
              btnDel.classList.add('hidden');
              showToast('Foto do relatório inválida ou formato não permitido.', 'error');
            } else {
              img.src = photo.dataUrl.trim();
              prev.classList.remove('hidden');
              btnDel.classList.remove('hidden');
            }
          }
        }
      }

      async function openDailyPhotoPreview(recordId) {
        const rec = state.records.find(r => r.id === recordId);
        const photo = await getDailyReportPhoto(recordId);
        if (!photo || !photo.dataUrl) {
          if (rec) {
            const previousHasReportPhoto = rec.hasReportPhoto;
            rec.hasReportPhoto = false;
            if (saveState()) {
              renderCompanyView();
            } else {
              rec.hasReportPhoto = previousHasReportPhoto;
            }
          }
          showToast('Foto não encontrada.', 'warning');
          return;
        }
        activePreviewPhotoRecordId = recordId;
        const dateFmt = rec && rec.start ? rec.start.slice(0, 10).split('-').reverse().join('/') : '';
        document.getElementById('payslip-preview-title').textContent = `Relatório Diário · ${dateFmt}`;
        const previewBody = document.getElementById('payslip-preview-body');
        previewBody.textContent = '';
        if (!isSafeDailyPhotoUrl(photo.dataUrl)) {
          const warn = document.createElement('p');
          warn.className = 'text-xs text-rose-600 py-6 text-center';
          warn.textContent = 'Foto inválida ou formato não permitido.';
          previewBody.appendChild(warn);
        } else {
          const img = document.createElement('img');
          img.src = photo.dataUrl.trim();
          img.alt = 'Relatório Diário';
          img.className = 'max-w-full max-h-[70vh] rounded-xl shadow-sm object-contain';
          previewBody.appendChild(img);
        }
        document.getElementById('payslip-preview-footer').classList.remove('hidden');
        document.getElementById('modal-payslip-preview').classList.remove('hidden');
        lucide.createIcons();
      }

      document.getElementById('rec-day-type').addEventListener('change', () => {
        const dt = document.getElementById('rec-day-type').value;
        document.getElementById('rec-daily-photo-wrap').classList.toggle('hidden', dt === 'off' || dt === 'absence');
      });

      document.getElementById('btn-rec-pick-camera').addEventListener('click', () => {
        pendingDailyPhotoRecordId = '__modal__';
        document.getElementById('input-daily-report-camera').click();
      });

      document.getElementById('btn-rec-pick-photo').addEventListener('click', () => {
        pendingDailyPhotoRecordId = '__modal__';
        document.getElementById('input-daily-report-photo').click();
      });

      document.getElementById('btn-rec-del-photo').addEventListener('click', () => {
        pendingModalPhotoDataUrl = null;
        pendingModalPhotoRemoved = true;
        document.getElementById('rec-daily-photo-preview').classList.add('hidden');
        document.getElementById('btn-rec-del-photo').classList.add('hidden');
        document.getElementById('btn-rec-pick-photo').textContent = 'Galeria';
      });

      document.getElementById('rec-daily-photo-img').addEventListener('click', () => {
        const src = document.getElementById('rec-daily-photo-img').src;
        if (!src) return;
        const recId = document.getElementById('rec-id').value;
        if (recId && !pendingModalPhotoDataUrl) {
          openDailyPhotoPreview(recId);
        } else {
          document.getElementById('payslip-preview-title').textContent = 'Pré-visualização do Relatório';
          const previewBody = document.getElementById('payslip-preview-body');
          previewBody.textContent = '';
          if (!isSafeDailyPhotoUrl(src)) {
            showToast('Foto inválida ou formato não permitido.', 'error');
            return;
          }
          const img = document.createElement('img');
          img.src = src.trim();
          img.alt = 'Relatório Diário';
          img.className = 'max-w-full max-h-[70vh] rounded-xl shadow-sm object-contain';
          previewBody.appendChild(img);
          document.getElementById('payslip-preview-footer').classList.add('hidden');
          document.getElementById('modal-payslip-preview').classList.remove('hidden');
        }
      });

      document.getElementById('btn-preview-replace-photo').addEventListener('click', () => {
        if (!activePreviewPhotoRecordId) return;
        pendingDailyPhotoRecordId = activePreviewPhotoRecordId;
        document.getElementById('modal-daily-photo-source').classList.remove('hidden');
        lucide.createIcons();
      });

      document.getElementById('btn-preview-delete-photo').addEventListener('click', () => {
        if (!activePreviewPhotoRecordId) return;
        const targetId = activePreviewPhotoRecordId;
        openConfirm('Excluir foto do relatório', 'Deseja remover a foto do relatório diário deste registro?', async () => {
          const removed = await removeDailyReportPhoto(targetId);
          if (!removed) return;
          closeModal('modal-payslip-preview');
          renderCompanyView();
          showToast('Foto removida.', 'info');
        });
      });

      document.getElementById('company-records-list').addEventListener('click', (e) => {
        const attachBtn = e.target.closest('[data-attach-daily-photo]');
        if (attachBtn) {
          e.stopPropagation();
          pendingDailyPhotoRecordId = attachBtn.dataset.attachDailyPhoto;
          document.getElementById('modal-daily-photo-source').classList.remove('hidden');
          lucide.createIcons();
          return;
        }
        const viewBtn = e.target.closest('[data-view-daily-photo]');
        if (viewBtn) {
          e.stopPropagation();
          openDailyPhotoPreview(viewBtn.dataset.viewDailyPhoto);
        }
      });

      document.getElementById('btn-daily-photo-camera').addEventListener('click', () => {
        closeModal('modal-daily-photo-source');
        document.getElementById('input-daily-report-camera').click();
      });

      document.getElementById('btn-daily-photo-gallery').addEventListener('click', () => {
        closeModal('modal-daily-photo-source');
        document.getElementById('input-daily-report-photo').click();
      });

      async function handleDailyReportFileSelection(e) {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          const dataUrl = await compressReportImage(file);
          if (pendingDailyPhotoRecordId === '__modal__') {
            pendingModalPhotoDataUrl = dataUrl;
            pendingModalPhotoRemoved = false;
            document.getElementById('rec-daily-photo-img').src = dataUrl;
            document.getElementById('rec-daily-photo-preview').classList.remove('hidden');
            document.getElementById('btn-rec-del-photo').classList.remove('hidden');
          } else if (pendingDailyPhotoRecordId) {
            const rec = state.records.find(r => r.id === pendingDailyPhotoRecordId);
            if (rec) {
              const savedPhoto = await saveDailyReportPhoto(rec, dataUrl);
              if (savedPhoto === false) return;
              renderCompanyView();
              if (!document.getElementById('modal-payslip-preview').classList.contains('hidden')) {
                openDailyPhotoPreview(rec.id);
              }
              showToast('Foto do relatório salva!', 'success');
            }
          }
        } catch (err) {
          showToast('Não foi possível carregar a foto.', 'error');
        }
      }

      document.getElementById('input-daily-report-photo').addEventListener('change', handleDailyReportFileSelection);
      document.getElementById('input-daily-report-camera').addEventListener('change', handleDailyReportFileSelection);



      // ==================== CONFERÊNCIA DE PAGAMENTO (HOLERITE vs ESTIMATIVA) ====================
      function getEstimatedGrossForCompanyPeriod(compId, ym) {
        const comp = state.companies.find(c => c.id === compId);
        if (!comp || !ym) return 0;
        const [yy, mm] = ym.split('-').map(Number);
        const refDt = new Date(yy, (mm || 1) - 1, 15);
        const allRecs = getCompanyRecordsForPeriod(comp.id, refDt);
        const hasAbs = allRecs.some(r => r.dayType === 'absence');
        const recs = allRecs.filter(r => r.dayType !== 'off' && r.dayType !== 'absence' && r.end);
        let est = 0;
        recs.forEach(r => { est += calculateRecordMetrics(r, comp).gross; });
        est += getMonthlyBonuses(comp, recs.length, hasAbs);
        return est;
      }

      function updateConferenceModalPreview() {
        const compId = document.getElementById('conf-company').value;
        const ym = document.getElementById('conf-period').value;
        const comp = state.companies.find(c => c.id === compId);
        const curr = comp ? comp.currency : '¥';
        const est = getEstimatedGrossForCompanyPeriod(compId, ym);
        document.getElementById('conf-estimated-val').textContent = formatCurrency(est, curr);

        const metrics = computePaymentConferenceMetrics(
          est,
          document.getElementById('conf-bruto').value,
          document.getElementById('conf-discounts').value,
          document.getElementById('conf-net').value
        );
        const lines = [];
        if (metrics.diffBrutoVsEstimated !== null) {
          const sign = metrics.diffBrutoVsEstimated >= 0 ? '+' : '';
          lines.push(`<div>Bruto holerite − Estimativa: <strong class="${Math.abs(metrics.diffBrutoVsEstimated) < 1 ? 'text-emerald-700' : 'text-amber-700'}">${sign}${formatCurrency(metrics.diffBrutoVsEstimated, curr)}</strong></div>`);
        }
        if (metrics.expectedNet !== null) {
          lines.push(`<div>Líquido esperado (Bruto − Descontos): <strong>${formatCurrency(metrics.expectedNet, curr)}</strong></div>`);
        } else {
          lines.push('<div class="text-slate-600">Informe bruto e descontos para validar o líquido esperado.</div>');
        }
        if (metrics.diffNetVsExpectedNet !== null) {
          const sign2 = metrics.diffNetVsExpectedNet >= 0 ? '+' : '';
          lines.push(`<div>Líquido recebido − Esperado: <strong class="${Math.abs(metrics.diffNetVsExpectedNet) < 1 ? 'text-emerald-700' : 'text-rose-700'}">${sign2}${formatCurrency(metrics.diffNetVsExpectedNet, curr)}</strong></div>`);
        } else if (metrics.diffNetVsEstimated !== null) {
          const sign3 = metrics.diffNetVsEstimated >= 0 ? '+' : '';
          lines.push(`<div>Líquido recebido − Estimativa bruta: <strong>${sign3}${formatCurrency(metrics.diffNetVsEstimated, curr)}</strong></div>`);
        }
        document.getElementById('conf-live-diff').innerHTML = lines.join('');
      }

      function openPaymentConferenceModal(defaultCompId = null) {
        if (!state.companies || state.companies.length === 0) {
          showToast('Cadastre uma empresa primeiro.', 'error');
          return;
        }
        const sel = document.getElementById('conf-company');
        sel.innerHTML = state.companies.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
        sel.value = (defaultCompId && state.companies.some(c => c.id === defaultCompId)) ? defaultCompId : state.companies[0].id;
        const dt = typeof viewDate !== 'undefined' ? viewDate : new Date();
        document.getElementById('conf-id').value = '';
        document.getElementById('conf-period').value = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        document.getElementById('conf-bruto').value = '';
        document.getElementById('conf-discounts').value = '';
        document.getElementById('conf-net').value = '';
        document.getElementById('conf-status').value = 'conferido';
        document.getElementById('conf-notes').value = '';
        document.getElementById('conf-payslip-file').value = '';
        document.getElementById('conf-register-payment').checked = false;
        updateConferenceModalPreview();
        document.getElementById('modal-payment-conference').classList.remove('hidden');
        lucide.createIcons();
      }

      function renderPaymentConferencesList() {
        const container = document.getElementById('payment-conferences-list');
        if (!container) return;
        const comp = state.companies.find(c => c.id === activeCompanyId);
        const curr = comp ? comp.currency : '¥';
        const list = (state.paymentConferences || [])
          .filter(cf => cf.companyId === activeCompanyId)
          .sort((a, b) => (b.period || '').localeCompare(a.period || ''));
        if (list.length === 0) {
          container.innerHTML = '<p class="text-center py-3 text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">Nenhuma conferência registrada para esta empresa.</p>';
          return;
        }
        const statusMeta = {
          conferido: { label: 'Conferido', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: 'check-circle-2' },
          divergente: { label: 'Divergente', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: 'alert-triangle' },
          pendente: { label: 'Pendente', cls: 'bg-slate-100 text-slate-700 border-slate-200', icon: 'clock' }
        };
        container.innerHTML = list.map(cf => {
          const st = statusMeta[cf.status] || statusMeta.pendente;
          const diff = cf.diffNetVsExpectedNet !== null && cf.diffNetVsExpectedNet !== undefined ? cf.diffNetVsExpectedNet : (cf.diffBrutoVsEstimated ?? 0);
          return `<div class="bg-white border border-slate-200 rounded-2xl p-3 space-y-1.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="font-bold text-slate-900">${esc(cf.period)}</span>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold ${st.cls}">
                  <i data-lucide="${st.icon}" class="w-3 h-3"></i>${st.label}
                </span>
              </div>
              <button type="button" data-del-conf="${esc(cf.id)}" class="p-1 text-rose-500 hover:bg-rose-50 rounded-lg" title="Excluir conferência"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] pt-1">
              <div><span class="text-slate-500">Estimado:</span> <strong class="money-val">${formatCurrency(cf.estimatedGross, curr)}</strong></div>
              <div><span class="text-slate-500">Bruto:</span> <strong class="money-val">${cf.holeriteBruto !== null ? formatCurrency(cf.holeriteBruto, curr) : '--'}</strong></div>
              <div><span class="text-slate-500">Descontos:</span> <strong class="money-val text-rose-600">${cf.discounts !== null ? formatCurrency(cf.discounts, curr) : '--'}</strong></div>
              <div><span class="text-slate-500">Líquido:</span> <strong class="money-val text-emerald-700">${formatCurrency(cf.netReceived, curr)}</strong></div>
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-500">
              <span>Diferença: <strong class="money-val">${diff >= 0 ? '+' : ''}${formatCurrency(diff, curr)}</strong>${cf.payslipId ? ' · Holerite anexado' : ''}</span>
              ${cf.notes ? `<span class="truncate max-w-[55%]">${esc(cf.notes)}</span>` : ''}
            </div>
          </div>`;
        }).join('');
        lucide.createIcons();
      }

      ['conf-company', 'conf-period', 'conf-bruto', 'conf-discounts', 'conf-net'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('input', updateConferenceModalPreview);
          el.addEventListener('change', updateConferenceModalPreview);
        }
      });

      document.addEventListener('click', (e) => {
        const openBtn = e.target.closest('[data-open-conference]');
        if (openBtn) {
          openPaymentConferenceModal(activeCompanyId);
          return;
        }
        if (e.target.closest('#btn-open-company-conference')) {
          openPaymentConferenceModal(activeCompanyId);
          return;
        }
        const delBtn = e.target.closest('[data-del-conf]');
        if (delBtn) {
          const previousState = JSON.parse(JSON.stringify(state));
          state.paymentConferences = (state.paymentConferences || []).filter(c => c.id !== delBtn.dataset.delConf);
          if (!saveState()) {
            state = previousState;
            return;
          }
          renderPaymentConferencesList();
          showToast('Conferência removida.');
        }
      });

      const formConf = document.getElementById('form-payment-conference');
      if (formConf) {
        formConf.addEventListener('submit', async (e) => {
          e.preventDefault();
          const compId = document.getElementById('conf-company').value;
          const period = document.getElementById('conf-period').value;
          const est = getEstimatedGrossForCompanyPeriod(compId, period);
          const metrics = computePaymentConferenceMetrics(
            est,
            document.getElementById('conf-bruto').value,
            document.getElementById('conf-discounts').value,
            document.getElementById('conf-net').value
          );
          if (metrics.netReceived === null) {
            showToast('Informe o valor líquido recebido.', 'error');
            return;
          }

          let payslipId = null;
          let payslipRecordToSave = null;
          const fileInp = document.getElementById('conf-payslip-file');
          const file = fileInp && fileInp.files ? fileInp.files[0] : null;
          if (file) {
            const declaredMime = normalizeMediaMime(file.type);
            if (declaredMime && !PAYSLIP_ALLOWED_MIMES.has(declaredMime)) {
              showToast('Formato não permitido. Envie apenas PNG, JPEG, GIF, WebP ou PDF.', 'error');
              return;
            }
            let detectedMime = null;
            try {
              detectedMime = await verifyFileBinaryType(file, PAYSLIP_ALLOWED_MIMES);
            } catch (err) {
              showToast('Não foi possível validar o arquivo do holerite.', 'error');
              return;
            }
            if (!detectedMime || (declaredMime && declaredMime !== detectedMime)) {
              showToast('Arquivo de holerite inválido ou incompatível com o tipo declarado.', 'error');
              return;
            }
            let dataUrl = null;
            try {
              dataUrl = await new Promise((res, rej) => {
                const r = new FileReader();
                r.onload = () => res(r.result);
                r.onerror = () => rej(r.error || new Error('Erro ao ler o arquivo do holerite.'));
                r.readAsDataURL(file);
              });
            } catch (err) {
              showToast('Erro ao ler o arquivo do holerite.', 'error');
              return;
            }
            const okContent = detectedMime === 'application/pdf'
              ? isSafePdfUrl(dataUrl)
              : isSafeRasterDataUrl(dataUrl);
            if (!okContent) {
              showToast('Conteúdo do holerite inválido ou formato não permitido.', 'error');
              return;
            }
            const dataMimeMatch = typeof dataUrl === 'string' ? dataUrl.match(/^data:([^;,]+);base64,/i) : null;
            const dataUrlMime = dataMimeMatch ? normalizeMediaMime(dataMimeMatch[1]) : '';
            if (!dataUrlMime || dataUrlMime !== detectedMime) {
              showToast('Conteúdo do holerite incompatível com o tipo detectado.', 'error');
              return;
            }
            payslipId = `ps_${Date.now()}`;
            payslipRecordToSave = {
              id: payslipId,
              companyId: compId,
              name: `Holerite ${period} - ${file.name}`,
              type: detectedMime,
              size: file.size,
              dataUrl,
              createdAt: new Date().toISOString()
            };
          }

          let savedPayslip = false;
          if (payslipRecordToSave) {
            let saveRes = null;
            try {
              saveRes = await savePayslipRecord(payslipRecordToSave);
            } catch (err) {
              showToast('Erro ao salvar permanentemente o anexo do holerite. A conferência não foi registrada.', 'error');
              return;
            }
            if (!saveRes || saveRes.ok === false) {
              showToast('Não foi possível salvar o anexo do holerite. A conferência não foi registrada.', 'error');
              return;
            }
            if (saveRes.temporary) {
              if (typeof memoryPayslipsFallback !== 'undefined' && Array.isArray(memoryPayslipsFallback)) {
                memoryPayslipsFallback = memoryPayslipsFallback.filter(x => x.id !== payslipId);
              }
              showToast('Armazenamento permanente indisponível no navegador. O anexo não pôde ser salvo e a conferência não foi registrada.', 'error');
              return;
            }
            savedPayslip = true;
          }

          const prevHadConferences = Object.prototype.hasOwnProperty.call(state, 'paymentConferences');
          const prevConferencesVal = state.paymentConferences;
          if (!Array.isArray(state.paymentConferences)) state.paymentConferences = [];
          const confId = `conf_${Date.now()}`;
          state.paymentConferences.push({
            id: confId,
            companyId: compId,
            period,
            ...metrics,
            status: document.getElementById('conf-status').value,
            notes: document.getElementById('conf-notes').value.trim(),
            payslipId,
            createdAt: new Date().toISOString()
          });

          const prevHadPayments = Object.prototype.hasOwnProperty.call(state, 'payments');
          const prevPaymentsVal = state.payments;
          let addedPayId = null;
          let addedTxId = null;
          if (document.getElementById('conf-register-payment').checked) {
            const already = (state.payments || []).some(p => p.companyId === compId && p.date && p.date.startsWith(period));
            if (!already) {
              const payId = `pay_${Date.now()}`;
              const comp = state.companies.find(c => c.id === compId);
              const [pY, pM] = period.split('-').map(Number);
              const calcConfDt = (comp && comp.paymentDay && typeof getCompanyPaymentDate === 'function')
                ? getCompanyPaymentDate(comp, new Date(pY, (pM || 1) - 1, 15))
                : null;
              const payDate = calcConfDt ? toLocalDateStr(calcConfDt) : `${period}-28`;
              if (!Array.isArray(state.payments)) state.payments = [];
              state.payments.push({ id: payId, companyId: compId, date: payDate, amount: metrics.netReceived, note: `Conferência ${period}` });
              addedPayId = payId;
              if (state.finance && Array.isArray(state.finance.transactions)) {
                const txId = `tx_pay_${Date.now()}`;
                state.finance.transactions.push({
                  id: txId,
                  type: 'income',
                  date: payDate,
                  desc: `Pagamento ${comp ? comp.name : 'Ponto'} (${period})`,
                  amount: metrics.netReceived,
                  category: 'Salário / Hora',
                  currency: normalizeCurrencyCode(comp ? comp.currency : 'JPY'),
                  accountId: (state.finance.accounts && state.finance.accounts[0]) ? state.finance.accounts[0].id : '',
                  linkedPaymentId: payId
                });
                addedTxId = txId;
              }
            }
          }

          let stateSaved = false;
          try {
            stateSaved = saveState() !== false;
          } catch (err) {
            stateSaved = false;
          }

          if (!stateSaved) {
            if (Array.isArray(state.paymentConferences)) {
              state.paymentConferences = state.paymentConferences.filter(c => c.id !== confId);
            }
            if (!prevHadConferences) {
              delete state.paymentConferences;
            } else if (!Array.isArray(prevConferencesVal)) {
              state.paymentConferences = prevConferencesVal;
            }
            if (addedPayId) {
              if (Array.isArray(state.payments)) {
                state.payments = state.payments.filter(p => p.id !== addedPayId);
              }
              if (!prevHadPayments) {
                delete state.payments;
              } else if (!Array.isArray(prevPaymentsVal)) {
                state.payments = prevPaymentsVal;
              }
            }
            if (addedTxId && state.finance && Array.isArray(state.finance.transactions)) {
              state.finance.transactions = state.finance.transactions.filter(t => t.id !== addedTxId);
            }
            let rollbackFailed = false;
            if (savedPayslip && payslipId) {
              try {
                if (typeof deletePayslipById === 'function') {
                  const delRes = await deletePayslipById(payslipId);
                  if (!delRes || delRes.ok !== true || delRes.persistent !== true) {
                    rollbackFailed = true;
                    console.warn('Exclusão persistente do anexo não confirmada no rollback:', delRes && delRes.error);
                  }
                } else {
                  rollbackFailed = true;
                }
              } catch (err) {
                rollbackFailed = true;
                console.warn('Falha ao remover anexo recém-criado durante rollback:', err);
              }
            }
            showToast(
              rollbackFailed
                ? 'Não foi possível salvar a conferência. O estado foi revertido, mas o anexo recém-criado não pôde ser removido do armazenamento local.'
                : 'Não foi possível salvar a conferência. Nenhuma alteração foi mantida.',
              'error'
            );
            return;
          }
          closeModal('modal-payment-conference');
          if (typeof renderCompanyView === 'function' && activeCompanyId === compId) renderCompanyView();
          if (typeof renderFinanceHub === 'function' && !document.getElementById('view-finance-hub').classList.contains('hidden')) renderFinanceHub();
          if (typeof renderDashboard === 'function') renderDashboard();
          showToast('Conferência salva!', 'success');
        });
      }
