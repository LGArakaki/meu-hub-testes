// Meu Hub - Pure Calculations, Currency & Formatting

const CURRENCY_META = {
  JPY: { code: 'JPY', symbol: '¥', name: 'Iene (JPY)', decimals: 0 },
  BRL: { code: 'BRL', symbol: 'R$', name: 'Real (BRL)', decimals: 2 },
  USD: { code: 'USD', symbol: '$', name: 'Dólar (USD)', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro (EUR)', decimals: 2 }
};

function normalizeCurrencyCode(c) {
  const s = String(c || '').trim().toUpperCase();
  if (s === '¥' || s === 'JPY' || s === 'IEN' || s === 'IENE') return 'JPY';
  if (s === 'R

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrencyRaw = investment.quoteCurrency || investment.currency || 'JPY';
  const operationCurrencyRaw = operation.currency || expectedCurrencyRaw;
  if (!isSupportedCurrencyCode(expectedCurrencyRaw) || !isSupportedCurrencyCode(operationCurrencyRaw)) {
    return { ok: false, reason: 'Moeda não suportada para este ativo ou operação.' };
  }
  const expectedCurrency = normalizeCurrencyCode(expectedCurrencyRaw);
  const operationCurrency = normalizeCurrencyCode(operationCurrencyRaw);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const expectedCurrencyRaw = investment.quoteCurrency || investment.currency || 'JPY';
  const normalizedCurrency = normalizeCurrencyCode(expectedCurrencyRaw);
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quoteCurrencyRaw = (quote && quote.currency) || expectedCurrencyRaw;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = isSupportedCurrencyCode(quoteCurrencyRaw) ? normalizeCurrencyCode(quoteCurrencyRaw) : null;
  const quoteUsable = isSupportedCurrencyCode(expectedCurrencyRaw) && Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrencyRaw = investment.quoteCurrency || investment.currency || 'JPY';
  if (!isSupportedCurrencyCode(expectedCurrencyRaw)) return null;
  const expectedCurrency = normalizeCurrencyCode(expectedCurrencyRaw);
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id || quote.isValid === false || quote.valid === false) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      const quoteCurrencyRaw = quote.currency || expectedCurrencyRaw;
      if (!isSupportedCurrencyCode(quoteCurrencyRaw) || normalizeCurrencyCode(quoteCurrencyRaw) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void', 'pending', 'unverified'].includes(status)) return false;
      const quoteTimes = [quote.fetchedAt, quote.observedAt].filter(Boolean).map(value => Date.parse(value)).filter(Number.isFinite);
      if (Number.isFinite(referenceTime) && quoteTimes.some(timestamp => timestamp > referenceTime + 5 * 60 * 1000)) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    isSupportedCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
 || s === 'BRL') return 'BRL';
  if (s === '

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
 || s === 'USD' || s === 'US

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
) return 'USD';
  if (s === '€' || s === 'EUR') return 'EUR';
  return 'JPY';
}

function isSupportedCurrencyCode(value) {
  const raw = String(value || '').trim().toUpperCase();
  return ['JPY', 'BRL', 'USD', 'EUR', '¥', 'R

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
, '

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
, 'US

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
, '€', 'IEN', 'IENE'].includes(raw);
}

function getCurrencySymbol(c) {
  const code = normalizeCurrencyCode(c);
  return (CURRENCY_META[code] && CURRENCY_META[code].symbol) || '¥';
}

function getNormalLimitMinutes(comp) {
  if (comp && comp.normalHours !== undefined) {
    return (Number(comp.normalHours) || 0) * 60 + (Number(comp.normalMins) || 0);
  }
  return Math.round((Number(comp && comp.overtimeAfter) || 8) * 60);
}

function parseTimeToMin(hhmm) {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isMinuteInNightWindow(minOfDay, startMin, endMin) {
  if (startMin < endMin) return minOfDay >= startMin && minOfDay < endMin;
  return minOfDay >= startMin || minOfDay < endMin;
}

function calculateRecordMetrics(rec, baseComp) {
  const comp = rec && rec.rateSnapshot ? { ...baseComp, ...rec.rateSnapshot } : (baseComp || {});
  if (!rec || rec.dayType === 'off' || rec.dayType === 'absence') {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  if (!rec.start || !rec.end) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const start = new Date(rec.start);
  const end = new Date(rec.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin: 0, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }
  const totalMin = Math.max(0, Math.round((end - start) / 60000));

  const breakNormal = rec.breakNormalMin !== undefined ? (Number(rec.breakNormalMin) || 0) : (Number(rec.breakMin) || 0);
  const breakExtra = rec.breakExtraMin !== undefined ? (Number(rec.breakExtraMin) || 0) : 0;
  const normalLimitMin = getNormalLimitMinutes(comp);
  const normalSpanMin = normalLimitMin + breakNormal;

  const normalRaw = Math.min(totalMin, normalSpanMin);
  const normalMin = Math.max(0, normalRaw - breakNormal);

  const extraRaw = Math.max(0, totalMin - normalSpanMin);
  const appliedBreakExtra = extraRaw > 0 ? Math.min(extraRaw, breakExtra) : 0;
  const overtimeMin = Math.max(0, extraRaw - appliedBreakExtra);

  const netMin = normalMin + overtimeMin;
  const totalBreakMin = Math.min(totalMin, breakNormal) + appliedBreakExtra;

  if (netMin === 0) {
    return { netMin: 0, normalMin: 0, overtimeMin: 0, nightMin: 0, satMin: 0, sunMin: 0, totalBreakMin, basePay: 0, otExtraPay: 0, nightExtraPay: 0, weekendExtraPay: 0, gross: 0 };
  }

  const nightStartMin = parseTimeToMin(comp.nightStart || '22:00');
  const nightEndMin = parseTimeToMin(comp.nightEnd || '05:00');
  const hourly = Number(comp.hourlyRate) || 0;
  const bonusHr = Number(comp.bonusPerHour) || 0;
  const otPct = Number(comp.overtimePct) || 0;
  const nightPct = Number(comp.nightPct) || 0;
  const satPct = Number(comp.satPct) || 0;
  const sunPct = Number(comp.sunPct) || 0;
  const stackRule = comp.stackRule || 'highest';

  const normScale = normalRaw > 0 ? (normalMin / normalRaw) : 0;
  const extScale = extraRaw > 0 ? (overtimeMin / extraRaw) : 0;

  let rawNightMin = 0;
  let rawNormalNightMin = 0;
  let rawExtraNightMin = 0;
  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    if (isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin)) {
      rawNightMin++;
      if (i >= normalSpanMin) rawExtraNightMin++;
      else rawNormalNightMin++;
    }
  }

  const rawNightInsideVal = (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '')
    ? Number(comp.breakNightInsideMin)
    : (baseComp && baseComp.breakNightInsideMin !== undefined && baseComp.breakNightInsideMin !== null && baseComp.breakNightInsideMin !== '' ? Number(baseComp.breakNightInsideMin) : null);

  const useExactNightBreak = rawNightInsideVal !== null && rawNightMin > 0;
  const nightBreakMin = useExactNightBreak ? Math.min(rawNightMin, totalBreakMin, Math.max(0, rawNightInsideVal)) : 0;
  const normalNightBreak = useExactNightBreak && rawNightMin > 0 ? nightBreakMin * (rawNormalNightMin / rawNightMin) : 0;
  const normalDayBreak = useExactNightBreak ? Math.max(0, Math.min(totalMin, breakNormal) - normalNightBreak) : 0;
  const rawNormalDayMin = Math.max(0, normalRaw - rawNormalNightMin);
  const normNightScale = useExactNightBreak && rawNormalNightMin > 0 ? Math.max(0, (rawNormalNightMin - normalNightBreak) / rawNormalNightMin) : normScale;
  const normDayScale = useExactNightBreak && rawNormalDayMin > 0 ? Math.max(0, (rawNormalDayMin - normalDayBreak) / rawNormalDayMin) : normScale;

  const weekendRule = comp.weekendRule || 'minute';
  const entryDow = start.getDay();

  let satMinRaw = 0;
  let sunMinRaw = 0;
  let otExtraPay = 0;
  let nightExtraPay = 0;
  let weekendExtraPay = 0;

  for (let i = 0; i < totalMin; i++) {
    const cur = new Date(start.getTime() + i * 60000);
    const minOfDay = cur.getHours() * 60 + cur.getMinutes();
    const isNight = isMinuteInNightWindow(minOfDay, nightStartMin, nightEndMin);

    const isExtra = i >= normalSpanMin;
    const weightMin = isExtra
      ? extScale
      : (useExactNightBreak ? (isNight ? normNightScale : normDayScale) : normScale);
    if (weightMin <= 0) continue;

    // Weekend rule: 'entry' uses shift start day; 'minute' uses real calendar day of each minute
    const dow = weekendRule === 'entry' ? entryDow : cur.getDay();
    if (dow === 6) satMinRaw += weightMin;
    else if (dow === 0) sunMinRaw += weightMin;
    const dayPct = dow === 0 ? sunPct : dow === 6 ? satPct : 0;
    const minRate = hourly / 60;

    if (stackRule === 'sum') {
      if (dayPct > 0) weekendExtraPay += weightMin * minRate * (dayPct / 100);
      if (isExtra && otPct > 0) otExtraPay += weightMin * minRate * (otPct / 100);
      if (isNight && nightPct > 0) nightExtraPay += weightMin * minRate * (nightPct / 100);
    } else {
      const pOt = isExtra ? otPct : 0;
      const pNi = isNight ? nightPct : 0;
      const best = Math.max(dayPct, pOt, pNi);
      if (best > 0) {
        if (best === pOt && pOt > 0) otExtraPay += weightMin * minRate * (best / 100);
        else if (best === pNi && pNi > 0) nightExtraPay += weightMin * minRate * (best / 100);
        else weekendExtraPay += weightMin * minRate * (best / 100);
      }
    }
  }

  const nightMin = useExactNightBreak ? Math.max(0, rawNightMin - nightBreakMin) : Math.round(rawNightMin * (totalMin > 0 ? (netMin / totalMin) : 0));
  const satMin = Math.round(satMinRaw);
  const sunMin = Math.round(sunMinRaw);
  const basePay = (netMin / 60) * (hourly + bonusHr);

  const gross = basePay + otExtraPay + nightExtraPay + weekendExtraPay;
  return { netMin, normalMin, overtimeMin, nightMin, satMin, sunMin, totalBreakMin, basePay, otExtraPay, nightExtraPay, weekendExtraPay, gross };
}

function getMonthlyBonuses(comp, completedWorkedCount, hasAbsence = false) {
  if (!comp || completedWorkedCount === 0) return 0;
  const attendance = hasAbsence ? 0 : (Number(comp.bonusAttendance) || 0);
  return (Number(comp.bonusRent) || 0) +
         (Number(comp.bonusFuel) || 0) +
         ((Number(comp.bonusFuelDaily) || 0) * completedWorkedCount) +
         attendance +
         (Number(comp.bonusOther) || 0);
}

function formatHours(minutes) {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h${String(rem).padStart(2, '0')}`;
}

function formatCurrency(val, symbolOrCode = 'JPY') {
  const n = Number(val) || 0;
  const sym = getCurrencySymbol(symbolOrCode);
  if (sym === '¥') return `${sym}${Math.round(n).toLocaleString('pt-BR')}`;
  return `${sym}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function summarizeByCurrency(items, getVal, getCurr, defaultCurr = 'JPY') {
  const map = {};
  (items || []).forEach((item) => {
    const v = Number(getVal(item)) || 0;
    const code = normalizeCurrencyCode(getCurr(item) || defaultCurr);
    map[code] = (map[code] || 0) + v;
  });
  return map;
}

function formatMultiCurrency(currMap, defaultCurr = 'JPY') {
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return formatCurrency(0, defaultCurr);
  return entries.map(([code, val]) => formatCurrency(val, code)).join(' · ');
}

function isFxRateStale(dateStr, refDate = new Date(), maxDays = 30) {
  if (!dateStr) return true;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
  if (isNaN(d.getTime())) return true;
  const diffDays = Math.floor((refDate.getTime() - d.getTime()) / 86400000);
  return diffDays > maxDays;
}

function findDirectOrInverseFx(from, to, fxRates = [], refDate = new Date()) {
  const list = Array.isArray(fxRates) ? fxRates : [];
  const candidates = [];
  list.forEach((r) => {
    if (!r || !(Number(r.rate) > 0)) return;
    const rf = normalizeCurrencyCode(r.from);
    const rt = normalizeCurrencyCode(r.to);
    if (rf === from && rt === to) {
      candidates.push({
        rate: Number(r.rate),
        date: r.date || '',
        source: r.source || 'Manual',
        inverted: false,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    } else if (rf === to && rt === from) {
      candidates.push({
        rate: 1 / Number(r.rate),
        date: r.date || '',
        source: `${r.source || 'Manual'} (invertida)`,
        inverted: true,
        stale: isFxRateStale(r.date, refDate),
        via: null
      });
    }
  });
  if (candidates.length === 0) return null;
  // Select the most recent valid rate
  candidates.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return candidates[0];
}

function findFxRate(fromCode, toCode, fxRates = [], refDate = new Date()) {
  const from = normalizeCurrencyCode(fromCode);
  const to = normalizeCurrencyCode(toCode);
  if (from === to) return { rate: 1, date: '', source: 'Mesma moeda', inverted: false, stale: false, via: null };

  const direct = findDirectOrInverseFx(from, to, fxRates, refDate);
  if (direct) return direct;

  // 2-hop intermediate currency triangulation (only with valid traceable rates)
  const mids = ['USD', 'JPY', 'BRL', 'EUR'].filter(c => c !== from && c !== to);
  let bestTri = null;
  for (const mid of mids) {
    const leg1 = findDirectOrInverseFx(from, mid, fxRates, refDate);
    const leg2 = findDirectOrInverseFx(mid, to, fxRates, refDate);
    if (leg1 && leg2) {
      const olderDate = (!leg1.date || !leg2.date) ? (leg1.date || leg2.date) : (leg1.date < leg2.date ? leg1.date : leg2.date);
      const tri = {
        rate: leg1.rate * leg2.rate,
        date: olderDate,
        source: `${leg1.source} + ${leg2.source} (via ${mid})`,
        inverted: false,
        stale: leg1.stale || leg2.stale,
        via: mid,
        legs: [leg1, leg2]
      };
      if (!bestTri || (tri.date || '') > (bestTri.date || '')) {
        bestTri = tri;
      }
    }
  }
  return bestTri;
}

function convertCurrencyMap(currMap, baseCurrency = 'JPY', fxRates = [], refDate = new Date()) {
  const base = normalizeCurrencyCode(baseCurrency);
  const entries = Object.entries(currMap || {}).filter(([, v]) => Math.abs(v) > 0.0001);
  if (entries.length === 0) return { ok: true, total: 0, baseCurrency: base, usedRates: [], missing: [], hasStaleRates: false };
  let total = 0;
  const usedRates = [];
  const missing = [];
  let hasStaleRates = false;
  for (const [code, val] of entries) {
    if (code === base) {
      total += val;
      continue;
    }
    const fx = findFxRate(code, base, fxRates, refDate);
    if (!fx) {
      missing.push(code);
    } else {
      total += val * fx.rate;
      if (fx.stale) hasStaleRates = true;
      usedRates.push({ from: code, to: base, ...fx });
    }
  }
  if (missing.length > 0) {
    return { ok: false, total: null, baseCurrency: base, usedRates, missing, hasStaleRates };
  }
  return { ok: true, total, baseCurrency: base, usedRates, missing: [], hasStaleRates };
}

function toLocalDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addMonthsToLocalDateStr(dateStr, monthsToAdd = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) {
    const now = new Date();
    const dt = new Date(now.getFullYear(), now.getMonth() + Number(monthsToAdd || 0), now.getDate(), 12, 0, 0);
    return toLocalDateStr(dt);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthStart = new Date(y, mo + Number(monthsToAdd || 0), 1, 12, 0, 0);
  const lastDay = new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, lastDay);
  return toLocalDateStr(new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay, 12, 0, 0));
}

function computeAccountBalances(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const todayStr = toLocalDateStr(refDate);
  const endOfMonthDate = new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0);
  const endOfMonthStr = toLocalDateStr(endOfMonthDate);

  const currentByCurr = {};
  const monthEndByCurr = {};
  const perAccount = {};

  (fin.accounts || []).forEach((acc) => {
    const accCurr = normalizeCurrencyCode(acc.currency || base);
    let curBal = Number(acc.balance) || 0;
    let endBal = Number(acc.balance) || 0;

    (fin.transactions || []).forEach((t) => {
      const tDate = t.date ? String(t.date).slice(0, 10) : '';
      const applyTo = (bal) => {
        let next = bal;
        if (t.accountId === acc.id) {
          if (t.type === 'income' || t.type === 'investment_redemption' || t.type === 'investment_yield') {
            next += (Number(t.amount) || 0);
          } else {
            next -= (Number(t.amount) || 0);
          }
        }
        if (t.type === 'transfer' && t.toAccountId === acc.id) {
          const credit = t.toAmount !== undefined && t.toAmount !== null ? Number(t.toAmount) : Number(t.amount);
          next += (credit || 0);
        }
        return next;
      };
      if (!tDate || tDate <= todayStr) curBal = applyTo(curBal);
      if (!tDate || tDate <= endOfMonthStr) endBal = applyTo(endBal);
    });

    perAccount[acc.id] = { current: curBal, monthEnd: endBal, currency: accCurr };
    currentByCurr[accCurr] = (currentByCurr[accCurr] || 0) + curBal;
    monthEndByCurr[accCurr] = (monthEndByCurr[accCurr] || 0) + endBal;
  });

  return { baseCurrency: base, todayStr, endOfMonthStr, currentByCurr, monthEndByCurr, perAccount };
}

function computeCardCycleYM(purchaseDateStr, closingDay = 15) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(purchaseDateStr || '').trim());
  if (!m) return toLocalDateStr(new Date()).slice(0, 7);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const close = Math.min(31, Math.max(1, Number(closingDay) || 15));
  const target = d > close ? new Date(y, mo + 1, 1, 12, 0, 0) : new Date(y, mo, 1, 12, 0, 0);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function getInvestmentCurrentValue(inv) {
  if (!inv || typeof inv !== 'object') return 0;
  if (inv.currentValue !== undefined && inv.currentValue !== null && inv.currentValue !== '') {
    return Number(inv.currentValue) || 0;
  }
  return Number(inv.amount) || 0;
}

function computeCardsSummary(fin = {}, refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || 'JPY');
  const cards = Array.isArray(fin.cards) ? fin.cards : [];
  const purchases = Array.isArray(fin.cardPurchases) ? fin.cardPurchases : [];
  const paidInvoices = Array.isArray(fin.cardInvoicePayments) ? fin.cardInvoicePayments : [];
  const todayStr = toLocalDateStr(refDate);
  const curYM = todayStr.slice(0, 7);

  const unpaidByCurr = {};
  const perCard = {};

  cards.forEach((card) => {
    const cur = normalizeCurrencyCode(card.currency || base);
    const limitTotal = Math.max(0, Number(card.limitTotal) || 0);
    const closingDay = Math.min(31, Math.max(1, Number(card.closingDay) || 15));
    const dueDay = Math.min(31, Math.max(1, Number(card.dueDay) || 10));

    const invoices = {};
    purchases.filter(p => p.cardId === card.id && !p.cancelled).forEach((p) => {
      const cycleYM = p.invoiceYM || computeCardCycleYM(p.date, closingDay);
      if (!invoices[cycleYM]) {
        const [iy, im] = cycleYM.split('-').map(Number);
        const lastD = new Date(iy, im, 0).getDate();
        const closeStr = `${cycleYM}-${String(Math.min(closingDay, lastD)).padStart(2, '0')}`;
        const dueMonth = closingDay >= dueDay ? new Date(iy, im, 1, 12, 0, 0) : new Date(iy, im - 1, 1, 12, 0, 0);
        const dueYM = `${dueMonth.getFullYear()}-${String(dueMonth.getMonth() + 1).padStart(2, '0')}`;
        const dueLast = new Date(dueMonth.getFullYear(), dueMonth.getMonth() + 1, 0).getDate();
        const dueStr = `${dueYM}-${String(Math.min(dueDay, dueLast)).padStart(2, '0')}`;
        invoices[cycleYM] = {
          ym: cycleYM,
          closeDate: closeStr,
          dueDate: dueStr,
          status: todayStr > dueStr ? 'overdue' : (todayStr > closeStr ? 'closed' : 'open'),
          total: 0,
          paidAmount: 0,
          refundsTotal: 0,
          feesTotal: 0,
          items: []
        };
      }
      const amt = Number(p.amount) || 0;
      const extraFee = (Number(p.interestAmount) || 0) + (Number(p.feeAmount) || 0);
      if (p.type === 'refund') {
        invoices[cycleYM].total -= Math.abs(amt);
        invoices[cycleYM].refundsTotal += Math.abs(amt);
      } else {
        invoices[cycleYM].total += amt + extraFee;
        if (p.type === 'fee') invoices[cycleYM].feesTotal += amt;
        else invoices[cycleYM].feesTotal += extraFee;
      }
      invoices[cycleYM].items.push(p);
    });

    paidInvoices.filter(pay => pay.cardId === card.id).forEach((pay) => {
      const inv = invoices[pay.invoiceYM];
      if (inv) {
        inv.paidAmount += (Number(pay.amount) || 0);
      }
    });

    let usedLimit = 0;
    Object.values(invoices).forEach((inv) => {
      inv.total = Math.max(0, inv.total);
      const rem = Math.max(0, inv.total - inv.paidAmount);
      inv.remaining = rem;
      if (rem <= 0.01 && inv.total > 0) inv.status = 'paid';
      else if (inv.paidAmount > 0 && rem > 0.01) inv.status = todayStr > inv.dueDate ? 'overdue' : 'partial';
      else if (inv.total <= 0) inv.status = 'paid';
      if (inv.status !== 'paid') usedLimit += rem;
    });

    perCard[card.id] = {
      card,
      currency: cur,
      limitTotal,
      usedLimit,
      availableLimit: Math.max(0, limitTotal - usedLimit),
      invoices: Object.values(invoices).sort((a, b) => a.ym.localeCompare(b.ym)),
      currentCycleYM: curYM
    };
    if (usedLimit > 0) unpaidByCurr[cur] = (unpaidByCurr[cur] || 0) + usedLimit;
  });

  return { perCard, unpaidByCurr };
}

function computeNetWorthSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const accBalances = computeAccountBalances(fin, base, refDate);
  const endOfMonth = accBalances.endOfMonthStr;
  const accountsByCurr = accBalances.monthEndByCurr;
  const currentAccountsByCurr = accBalances.currentByCurr;

  const investmentsByCurr = {};
  let unpricedMarketInvestments = 0;
  let staleMarketInvestments = 0;
  (fin.investments || []).forEach((inv) => {
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    if (valuation.currentValue === null) {
      if (valuation.valuationMode === 'market') unpricedMarketInvestments++;
      return;
    }
    const cur = normalizeCurrencyCode(inv.currency || base);
    investmentsByCurr[cur] = (investmentsByCurr[cur] || 0) + valuation.currentValue;
    if (valuation.valuationMode === 'market' && valuation.quoteStatus === 'stale') staleMarketInvestments++;
  });

  const otherAssetsByCurr = {};
  (fin.otherAssets || []).forEach((oa) => {
    const cur = normalizeCurrencyCode(oa.currency || base);
    otherAssetsByCurr[cur] = (otherAssetsByCurr[cur] || 0) + (Number(oa.value) || 0);
  });

  const debtsByCurr = {};
  const debtIds = new Set();
  (fin.debts || []).forEach((d) => {
    if (d.id) debtIds.add(d.id);
    const cur = normalizeCurrencyCode(d.currency || base);
    const rem = d.remainingAmount !== undefined ? Number(d.remainingAmount) : Number(d.totalAmount);
    debtsByCurr[cur] = (debtsByCurr[cur] || 0) + Math.max(0, rem || 0);
  });

  const cardsSummary = computeCardsSummary(fin, refDate);
  const cardUnpaidByCurr = cardsSummary.unpaidByCurr;

  // Separate future installments (parcelas a vencer) from general future commitments (compromissos futuros)
  // Never double-subtract transactions linked to a registered debt (t.debtId) or paid card invoices
  const futureInstallmentsByCurr = {};
  const futureCommitmentsByCurr = {};
  (fin.transactions || []).forEach((t) => {
    if ((t.type === 'expense' || t.type === 'financial_fee') && t.date && t.date > endOfMonth) {
      if (t.debtId && debtIds.has(t.debtId)) return; // Already counted in debtsByCurr
      if (t.cardInvoiceId || t.invEventId) return; // Card invoice or legacy investment contribution is not a consumption commitment
      const cur = normalizeCurrencyCode(t.currency || base);
      const amt = Number(t.amount) || 0;
      if (t.isInstallment || (t.installmentsTotal && t.installmentsTotal > 1) || /\(\d+\/\d+\)$/.test(t.desc || '')) {
        futureInstallmentsByCurr[cur] = (futureInstallmentsByCurr[cur] || 0) + amt;
      } else {
        futureCommitmentsByCurr[cur] = (futureCommitmentsByCurr[cur] || 0) + amt;
      }
    }
  });

  const allCurrs = new Set([
    ...Object.keys(currentAccountsByCurr),
    ...Object.keys(accountsByCurr),
    ...Object.keys(investmentsByCurr),
    ...Object.keys(otherAssetsByCurr),
    ...Object.keys(debtsByCurr),
    ...Object.keys(cardUnpaidByCurr),
    ...Object.keys(futureInstallmentsByCurr),
    ...Object.keys(futureCommitmentsByCurr)
  ]);

  // Patrimônio líquido atual: Ativos atuais - Dívidas existentes - Faturas de cartão em aberto
  // (Não subtrai despesas futuras comuns ou parcelas duplicadas de dívidas)
  const netWorthByCurr = {};
  const projectedNetWorthByCurr = {};
  allCurrs.forEach((c) => {
    const assetsNow = (currentAccountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const liabilitiesNow = (debtsByCurr[c] || 0) + (cardUnpaidByCurr[c] || 0);
    netWorthByCurr[c] = assetsNow - liabilitiesNow;

    const assetsEnd = (accountsByCurr[c] || 0) + (investmentsByCurr[c] || 0) + (otherAssetsByCurr[c] || 0);
    const futureObligations = (futureInstallmentsByCurr[c] || 0) + (futureCommitmentsByCurr[c] || 0);
    projectedNetWorthByCurr[c] = assetsEnd - liabilitiesNow - futureObligations;
  });

  const netWorthFx = convertCurrencyMap(netWorthByCurr, base, fxRates, refDate);
  const projectedNetWorthFx = convertCurrencyMap(projectedNetWorthByCurr, base, fxRates, refDate);
  return {
    baseCurrency: base,
    accountsByCurr,
    currentAccountsByCurr,
    perAccount: accBalances.perAccount,
    investmentsByCurr,
    unpricedMarketInvestments,
    staleMarketInvestments,
    otherAssetsByCurr,
    debtsByCurr,
    cardUnpaidByCurr,
    installmentsByCurr: futureInstallmentsByCurr,
    futureInstallmentsByCurr,
    futureCommitmentsByCurr,
    netWorthByCurr,
    netWorthFx,
    projectedNetWorthByCurr,
    projectedNetWorthFx
  };
}

// Investment market-position primitives. These functions are pure and do not mutate state.
function getInvestmentValuationMode(investment) {
  return investment && investment.valuationMode === 'market' ? 'market' : 'manual';
}

function validateMarketInvestmentOperation(operation, investment, currentQuantity = 0) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    return { ok: false, reason: 'Operação inválida.' };
  }
  if (!investment || typeof investment !== 'object' || !investment.id) {
    return { ok: false, reason: 'Ativo não identificado.' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return { ok: false, reason: 'O ativo não está configurado para avaliação de mercado.' };
  }
  if (operation.investmentId !== investment.id) {
    return { ok: false, reason: 'A operação não pertence ao ativo informado.' };
  }
  if (operation.side !== 'buy' && operation.side !== 'sell') {
    return { ok: false, reason: 'Tipo de operação deve ser compra ou venda.' };
  }
  if (operation.status && operation.status !== 'confirmed' && operation.status !== 'settled') {
    return { ok: false, reason: 'Somente operações confirmadas ou liquidadas entram na posição.' };
  }
  const quantity = Number(operation.quantity);
  const unitPrice = Number(operation.unitPrice);
  const fees = operation.fees === undefined ? 0 : Number(operation.fees);
  const taxes = operation.taxes === undefined ? 0 : Number(operation.taxes);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantidade deve ser um número positivo.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { ok: false, reason: 'Preço unitário deve ser um número positivo.' };
  }
  if (!Number.isFinite(fees) || fees < 0 || !Number.isFinite(taxes) || taxes < 0) {
    return { ok: false, reason: 'Tarifas e impostos devem ser números válidos não negativos.' };
  }
  const date = String(operation.tradeDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
      new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: 'Data da operação inválida.' };
  }
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const operationCurrency = normalizeCurrencyCode(operation.currency || expectedCurrency);
  if (operationCurrency !== expectedCurrency) {
    return { ok: false, reason: 'A moeda da operação deve corresponder à moeda de negociação do ativo.' };
  }
  if (operation.side === 'sell' && fees + taxes > quantity * unitPrice + 1e-8) {
    return { ok: false, reason: 'Tarifas e impostos não podem superar o valor bruto da venda.' };
  }
  if (operation.side === 'sell' && quantity > Math.max(0, Number(currentQuantity) || 0) + 1e-8) {
    return { ok: false, reason: 'A venda excede a quantidade disponível.' };
  }
  return { ok: true, quantity, unitPrice, fees, taxes, currency: operationCurrency };
}

function computeMarketInvestmentPosition(investment, operations = [], quote = null) {
  if (!investment || typeof investment !== 'object' || !investment.id) {
    throw new TypeError('Ativo inválido para cálculo de posição.');
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      investmentId: investment.id,
      valuationMode: 'manual',
      quantity: null,
      costBasis: null,
      averageCost: null,
      marketValue: null,
      realizedGain: null,
      unrealizedGain: null,
      profitabilityPct: null,
      invalidOperations: []
    };
  }

  const ordered = (Array.isArray(operations) ? operations : [])
    .filter(op => op && op.investmentId === investment.id && op.status !== 'void')
    .slice()
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => String(a.operation.tradeDate || '').localeCompare(String(b.operation.tradeDate || '')) ||
      (Number(a.operation.sequence) || 0) - (Number(b.operation.sequence) || 0) ||
      a.index - b.index)
    .map(entry => entry.operation);

  let quantity = 0;
  let costBasis = 0;
  let realizedGain = 0;
  let grossAcquisitionCost = 0;
  let netSaleProceeds = 0;
  let buyCount = 0;
  let sellCount = 0;
  const invalidOperations = [];

  ordered.forEach(operation => {
    const validation = validateMarketInvestmentOperation(operation, investment, quantity);
    if (!validation.ok) {
      invalidOperations.push({ operationId: operation.id || null, reason: validation.reason });
      return;
    }
    const { quantity: units, unitPrice, fees, taxes } = validation;
    const gross = units * unitPrice;
    if (operation.side === 'buy') {
      quantity += units;
      costBasis += gross + fees + taxes;
      grossAcquisitionCost += gross + fees + taxes;
      buyCount += 1;
      return;
    }
    const averageCostBeforeSale = quantity > 0 ? costBasis / quantity : 0;
    const allocatedCost = averageCostBeforeSale * units;
    const netProceeds = gross - fees - taxes;
    netSaleProceeds += netProceeds;
    realizedGain += netProceeds - allocatedCost;
    quantity = Math.max(0, quantity - units);
    costBasis = quantity <= 1e-8 ? 0 : Math.max(0, costBasis - allocatedCost);
    sellCount += 1;
  });

  const normalizedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const averageCost = quantity > 0 ? costBasis / quantity : 0;
  const quotePrice = quote && quote.isValid !== false && quote.valid !== false ? Number(quote.price) : NaN;
  const quoteCurrency = normalizeCurrencyCode((quote && quote.currency) || normalizedCurrency);
  const quoteUsable = Number.isFinite(quotePrice) && quotePrice > 0 && quoteCurrency === normalizedCurrency;
  const marketValue = quoteUsable ? quantity * quotePrice : null;
  const costBasisComplete = investment.costBasisComplete === true;
  const unrealizedGain = marketValue !== null && costBasisComplete ? marketValue - costBasis : null;
  const totalGain = unrealizedGain !== null ? realizedGain + unrealizedGain : null;
  const profitabilityPct = totalGain !== null && grossAcquisitionCost > 0
    ? (totalGain / grossAcquisitionCost) * 100
    : null;

  return {
    investmentId: investment.id,
    valuationMode: 'market',
    currency: normalizedCurrency,
    quantity,
    costBasis,
    grossAcquisitionCost,
    netSaleProceeds,
    averageCost: quantity > 0 && costBasisComplete ? averageCost : null,
    costBasisComplete,
    marketValue,
    quotePrice: quoteUsable ? quotePrice : null,
    quoteCurrency: quoteUsable ? quoteCurrency : null,
    quoteSource: quote && quoteUsable ? (quote.source || null) : null,
    quoteObservedAt: quote && quoteUsable ? (quote.observedAt || null) : null,
    quoteFetchedAt: quote && quoteUsable ? (quote.fetchedAt || null) : null,
    quoteStatus: quoteUsable ? (quote.status || 'available') : 'unavailable',
    realizedGain,
    unrealizedGain,
    totalGain,
    profitabilityPct,
    buyCount,
    sellCount,
    invalidOperations
  };
}

function getLatestInvestmentQuote(fin = {}, investment, refDate = new Date()) {
  if (!investment || !investment.id) return null;
  const expectedCurrency = normalizeCurrencyCode(investment.quoteCurrency || investment.currency || 'JPY');
  const quotes = Array.isArray(fin.investmentQuotes) ? fin.investmentQuotes : [];
  const referenceTime = refDate instanceof Date ? refDate.getTime() : new Date(refDate).getTime();
  const candidates = quotes
    .map((quote, index) => ({ quote, index }))
    .filter(({ quote }) => {
      if (!quote || quote.investmentId !== investment.id) return false;
      const price = Number(quote.price);
      if (!Number.isFinite(price) || price <= 0) return false;
      if (normalizeCurrencyCode(quote.currency || expectedCurrency) !== expectedCurrency) return false;
      const status = String(quote.status || 'available').toLowerCase();
      if (['error', 'invalid', 'unavailable', 'rejected', 'void'].includes(status)) return false;
      const fetchedAt = quote.fetchedAt ? Date.parse(quote.fetchedAt) : NaN;
      if (Number.isFinite(referenceTime) && Number.isFinite(fetchedAt) && fetchedAt > referenceTime + 5 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      const aTime = Date.parse(a.quote.fetchedAt || a.quote.observedAt || a.quote.createdAt || '') || 0;
      const bTime = Date.parse(b.quote.fetchedAt || b.quote.observedAt || b.quote.createdAt || '') || 0;
      return bTime - aTime || b.index - a.index;
    });
  if (!candidates.length) return null;
  const selected = candidates[0].quote;
  return {
    ...selected,
    isValid: true,
    currency: expectedCurrency,
    status: String(selected.status || 'available').toLowerCase()
  };
}

function getInvestmentValuationSnapshot(fin = {}, investment, refDate = new Date()) {
  if (!investment || typeof investment !== 'object') {
    return { valuationMode: 'manual', currentValue: 0, currentValueAvailable: true, position: null, quote: null, quoteStatus: 'manual' };
  }
  if (getInvestmentValuationMode(investment) !== 'market') {
    return {
      valuationMode: 'manual',
      currentValue: getInvestmentCurrentValue(investment),
      currentValueAvailable: true,
      position: null,
      quote: null,
      quoteStatus: 'manual'
    };
  }
  const quote = getLatestInvestmentQuote(fin, investment, refDate);
  const operations = Array.isArray(fin.investmentOperations) ? fin.investmentOperations : [];
  const position = computeMarketInvestmentPosition(investment, operations, quote);
  return {
    valuationMode: 'market',
    currentValue: position.marketValue,
    currentValueAvailable: position.marketValue !== null,
    position,
    quote,
    quoteStatus: position.quoteStatus
  };
}

function computeInvestmentPortfolioSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const invs = Array.isArray(fin.investments) ? fin.investments : [];
  const events = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const totalsByCurr = {};
  const assets = invs.map((inv) => {
    const cur = normalizeCurrencyCode(inv.quoteCurrency || inv.currency || base);
    const valuation = getInvestmentValuationSnapshot(fin, inv, refDate);
    const invEvents = events.filter(e => e.investmentId === inv.id);
    const evResgates = invEvents.filter(e => e.kind === 'resgate').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const evYields = invEvents.filter(e => e.kind === 'rendimento' || e.kind === 'rendimento_recebido').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const isMarket = valuation.valuationMode === 'market';
    const position = valuation.position;
    const currentValue = valuation.currentValue;
    const investedCapital = isMarket
      ? (position.grossAcquisitionCost || 0)
      : (inv.investedCapital !== undefined ? Number(inv.investedCapital) : getInvestmentCurrentValue(inv));
    const redeemedCapital = isMarket
      ? (position.netSaleProceeds || 0)
      : (inv.redeemedCapital !== undefined ? Number(inv.redeemedCapital) : evResgates);
    const yieldsReceived = isMarket
      ? 0
      : (inv.yieldsReceived !== undefined ? Number(inv.yieldsReceived) : evYields);
    const yieldsDistributed = isMarket ? 0 : (Number(inv.yieldsDistributed) || 0);
    const yieldsReinvested = isMarket ? 0 : (inv.yieldsReinvested !== undefined
      ? (Number(inv.yieldsReinvested) || 0)
      : (inv.yieldsDistributed === undefined ? yieldsReceived : 0));
    const netInvested = Math.max(0, investedCapital - redeemedCapital);
    const priceVariation = isMarket
      ? (position.totalGain === null ? null : position.totalGain)
      : ((currentValue || 0) - netInvested - yieldsReinvested);
    const totalReturn = isMarket
      ? position.totalGain
      : (((currentValue || 0) + redeemedCapital + yieldsDistributed) - investedCapital);
    const profitabilityPct = isMarket
      ? position.profitabilityPct
      : (investedCapital > 0 ? (totalReturn / investedCapital) * 100 : 0);

    if (!totalsByCurr[cur]) {
      totalsByCurr[cur] = { invested: 0, redeemed: 0, current: 0, yields: 0, priceVariation: 0, unpricedCount: 0, staleQuoteCount: 0 };
    }
    totalsByCurr[cur].invested += investedCapital;
    totalsByCurr[cur].redeemed += redeemedCapital;
    if (currentValue !== null) totalsByCurr[cur].current += currentValue;
    else totalsByCurr[cur].unpricedCount += 1;
    totalsByCurr[cur].yields += yieldsReceived;
    if (priceVariation !== null) totalsByCurr[cur].priceVariation += priceVariation;
    if (isMarket && valuation.quoteStatus === 'stale') totalsByCurr[cur].staleQuoteCount += 1;

    return {
      ...inv,
      currency: cur,
      valuationMode: valuation.valuationMode,
      investedCapital,
      redeemedCapital,
      yieldsReceived,
      yieldsDistributed,
      yieldsReinvested,
      currentValue,
      currentValueAvailable: valuation.currentValueAvailable,
      marketPosition: position,
      quoteStatus: valuation.quoteStatus,
      quoteSource: position ? position.quoteSource : null,
      quoteObservedAt: position ? position.quoteObservedAt : null,
      quoteFetchedAt: position ? position.quoteFetchedAt : null,
      priceVariation,
      totalReturn,
      profitabilityPct,
      lastValuationDate: inv.lastValuationDate || (position && position.quoteObservedAt) || null
    };
  });

  const currentMap = {};
  Object.entries(totalsByCurr).forEach(([c, v]) => { currentMap[c] = v.current; });
  return {
    baseCurrency: base,
    assets,
    totalsByCurr,
    currentFx: convertCurrencyMap(currentMap, base, fxRates, refDate)
  };
}

function computeEmergencyReserveSummary(fin = {}, baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const cfg = fin.emergencyReserve || {};
  const monthlyEssential = Math.max(0, Number(cfg.monthlyEssential) || 0);
  const targetMonths = Math.max(1, Number(cfg.targetMonths) || 6);
  const monthlyContribution = Math.max(0, Number(cfg.monthlyContribution) || 0);
  const targetAmount = monthlyEssential * targetMonths;
  const entries = Array.isArray(cfg.entries) ? cfg.entries : [];

  const reservedByCurr = {};
  entries.forEach((en) => {
    const cur = normalizeCurrencyCode(en.currency || base);
    reservedByCurr[cur] = (reservedByCurr[cur] || 0) + (Number(en.amount) || 0);
  });

  const reservedFx = convertCurrencyMap(reservedByCurr, base, fxRates, refDate);
  const consolidatedReserved = reservedFx.ok ? reservedFx.total : (reservedByCurr[base] || 0);
  const missing = Math.max(0, targetAmount - consolidatedReserved);
  const progressPct = targetAmount > 0 ? Math.min(100, (consolidatedReserved / targetAmount) * 100) : 0;
  const estimatedMonthsToGoal = (missing > 0 && monthlyContribution > 0) ? Math.ceil(missing / monthlyContribution) : (missing <= 0 ? 0 : null);

  return {
    baseCurrency: base,
    monthlyEssential,
    targetMonths,
    monthlyContribution,
    targetAmount,
    reservedByCurr,
    reservedFx,
    consolidatedReserved,
    missing,
    progressPct,
    estimatedMonthsToGoal
  };
}

function computeNetWorthEvolution(fin = {}, baseCurrency = 'JPY', refDate = new Date(), mode = 'monthly') {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const fxRates = Array.isArray(fin.fxRates) ? fin.fxRates : [];
  const snapshots = Array.isArray(fin.netWorthSnapshots) ? fin.netWorthSnapshots : [];
  const invEvents = Array.isArray(fin.investmentEvents) ? fin.investmentEvents : [];

  const points = [];
  if (mode === 'annual') {
    const curYear = refDate.getFullYear();
    for (let offset = 3; offset >= 0; offset--) {
      const y = curYear - offset;
      const dt = offset === 0 ? new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) : new Date(y, 11, 31);
      const ym = `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym) || (offset > 0 ? snapshots.filter(s => s.ym && s.ym.startsWith(`${y}-`)).sort((a, b) => b.ym.localeCompare(a.ym))[0] : null);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: String(y),
        label: String(y),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  } else {
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(refDate.getFullYear(), refDate.getMonth() - offset + 1, 0);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const snap = snapshots.find(s => s.ym === ym);
      const nw = computeNetWorthSummary(fin, base, dt);
      const val = snap && snap.totalBase !== undefined
        ? Number(snap.totalBase)
        : (nw.netWorthFx.ok ? nw.netWorthFx.total : (nw.netWorthByCurr[base] || 0));
      points.push({
        key: ym,
        label: dt.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
        value: val,
        ok: snap ? true : nw.netWorthFx.ok,
        fromSnapshot: Boolean(snap)
      });
    }
  }

  // Separate contributions (aportes), yields (rendimentos), external redemptions, and FX variation
  const aportesByCurr = {};
  const yieldsByCurr = {};
  const externalRedemptionsByCurr = {};
  invEvents.forEach((ev) => {
    const cur = normalizeCurrencyCode(ev.currency || base);
    const amt = Number(ev.amount) || 0;
    if (ev.kind === 'aporte') aportesByCurr[cur] = (aportesByCurr[cur] || 0) + amt;
    else if (ev.kind === 'resgate') {
      aportesByCurr[cur] = (aportesByCurr[cur] || 0) - amt;
      if (ev.destinationType === 'external') {
        externalRedemptionsByCurr[cur] = (externalRedemptionsByCurr[cur] || 0) + amt;
      }
    } else if (ev.kind === 'rendimento' || ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento_reinvestido') {
      yieldsByCurr[cur] = (yieldsByCurr[cur] || 0) + amt;
    }
  });

  const currentNw = computeNetWorthSummary(fin, base, refDate);
  const currentVal = points.length ? points[points.length - 1].value : 0;
  const prevVal = points.length > 1 ? points[points.length - 2].value : currentVal;
  const absDelta = currentVal - prevVal;
  const pctDelta = Math.abs(prevVal) > 0.0001 ? ((absDelta / Math.abs(prevVal)) * 100) : 0;

  // FX variation: compare current FX vs oldest recorded rate for non-base currencies
  let fxVariationBase = 0;
  let hasFxVariation = false;
  Object.entries(currentNw.netWorthByCurr).forEach(([curr, val]) => {
    if (curr === base || Math.abs(val) < 0.0001) return;
    const curFx = findFxRate(curr, base, fxRates, refDate);
    const matching = fxRates.filter(r =>
      (normalizeCurrencyCode(r.from) === curr && normalizeCurrencyCode(r.to) === base) ||
      (normalizeCurrencyCode(r.from) === base && normalizeCurrencyCode(r.to) === curr)
    ).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (curFx && matching.length >= 2) {
      const oldest = matching[0];
      const oldRate = normalizeCurrencyCode(oldest.from) === curr ? Number(oldest.rate) : (1 / Number(oldest.rate));
      if (oldRate > 0) {
        fxVariationBase += val * (curFx.rate - oldRate);
        hasFxVariation = true;
      }
    }
  });

  return {
    baseCurrency: base,
    mode,
    points,
    currentVal,
    prevVal,
    absDelta,
    pctDelta,
    aportesByCurr,
    yieldsByCurr,
    aportesFx: convertCurrencyMap(aportesByCurr, base, fxRates, refDate),
    yieldsFx: convertCurrencyMap(yieldsByCurr, base, fxRates, refDate),
    fxVariationBase,
    hasFxVariation
  };
}

function computePaymentConferenceMetrics(estimatedGross, holeriteBruto, discounts, netReceived) {
  const est = Number(estimatedGross) || 0;
  const hasBruto = holeriteBruto !== '' && holeriteBruto !== null && holeriteBruto !== undefined && !isNaN(Number(holeriteBruto));
  const hasDisc = discounts !== '' && discounts !== null && discounts !== undefined && !isNaN(Number(discounts));
  const hasNet = netReceived !== '' && netReceived !== null && netReceived !== undefined && !isNaN(Number(netReceived));

  const bruto = hasBruto ? Number(holeriteBruto) : null;
  const disc = hasDisc ? Number(discounts) : null;
  const net = hasNet ? Number(netReceived) : null;

  const expectedNet = (bruto !== null && disc !== null) ? (bruto - disc) : null;
  const diffBrutoVsEstimated = bruto !== null ? (bruto - est) : null;
  const diffNetVsExpectedNet = (net !== null && expectedNet !== null) ? (net - expectedNet) : null;
  const diffNetVsEstimated = net !== null ? (net - est) : null;

  return {
    estimatedGross: est,
    holeriteBruto: bruto,
    discounts: disc,
    expectedNet,
    netReceived: net,
    diffBrutoVsEstimated,
    diffNetVsExpectedNet,
    diffNetVsEstimated
  };
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPeriodRange(refDate, closingDay) {
  const y = refDate.getFullYear();
  const m = refDate.getMonth();
  if (!closingDay || closingDay === 'last') {
    const start = new Date(y, m, 1, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59);
    return { start, end };
  }
  const day = Number(closingDay);
  const prevLastDay = new Date(y, m, 0).getDate();
  const start = day >= prevLastDay
    ? new Date(y, m, 1, 0, 0, 0)
    : new Date(y, m - 1, day + 1, 0, 0, 0);
  const curLastDay = new Date(y, m + 1, 0).getDate();
  const end = new Date(y, m, Math.min(day, curLastDay), 23, 59, 59);
  return { start, end };
}

function getCompanyPaymentDate(comp, periodRefDate) {
  if (!comp || !comp.paymentDay) return null;
  const ref = periodRefDate instanceof Date ? periodRefDate : new Date(periodRefDate || Date.now());
  const offset = comp.paymentMonthOffset !== undefined && comp.paymentMonthOffset !== '' ? Number(comp.paymentMonthOffset) : 1;
  const targetMonthStart = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
  const y = targetMonthStart.getFullYear();
  const m = targetMonthStart.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const day = comp.paymentDay === 'last' ? lastDay : Math.min(lastDay, Math.max(1, Number(comp.paymentDay) || 1));
  const dt = new Date(y, m, day, 12, 0, 0);

  const rule = comp.paymentWeekendRule || 'prev_friday';
  const dow = dt.getDay();
  if (rule === 'prev_friday') {
    if (dow === 6) dt.setDate(dt.getDate() - 1);
    else if (dow === 0) dt.setDate(dt.getDate() - 2);
  } else if (rule === 'next_monday') {
    if (dow === 6) dt.setDate(dt.getDate() + 2);
    else if (dow === 0) dt.setDate(dt.getDate() + 1);
  }
  return dt;
}

function getCompanyRecordsForPeriod(companyId, refDate) {
  const comp = state.companies.find(c => c.id === companyId);
  if (!comp) return [];
  const { start, end } = getPeriodRange(refDate, comp.closingDay);
  return state.records
    .filter(r => r.companyId === companyId)
    .filter(r => {
      const d = new Date(r.start);
      return d >= start && d <= end;
    })
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

function buildRateSnapshot(comp) {
  if (!comp) return null;
  return {
    currency: comp.currency || '¥',
    hourlyRate: Number(comp.hourlyRate) || 0,
    bonusPerHour: Number(comp.bonusPerHour) || 0,
    overtimePct: Number(comp.overtimePct) || 0,
    nightPct: Number(comp.nightPct) || 0,
    satPct: Number(comp.satPct) || 0,
    sunPct: Number(comp.sunPct) || 0,
    normalHours: comp.normalHours !== undefined ? Number(comp.normalHours) : 8,
    normalMins: comp.normalMins !== undefined ? Number(comp.normalMins) : 0,
    nightStart: comp.nightStart || '22:00',
    nightEnd: comp.nightEnd || '05:00',
    stackRule: comp.stackRule || 'highest',
    weekendRule: comp.weekendRule || 'minute',
    breakNightInsideMin: (comp.breakNightInsideMin !== undefined && comp.breakNightInsideMin !== null && comp.breakNightInsideMin !== '') ? Number(comp.breakNightInsideMin) : null
  };
}


function computeInvestmentEventAmounts({ kind, amount, fxRate = 1, feeAmount = 0, isCrossCurr = false, sourceCurrency = '' }) {
  const grossInv = Math.max(0, Number(amount) || 0);
  const rate = isCrossCurr ? (Number(fxRate) || 0) : 1;
  const fee = Math.max(0, Number(feeAmount) || 0);
  const srcCurr = sourceCurrency ? normalizeCurrencyCode(sourceCurrency) : '';
  const decimals = (srcCurr === 'JPY') ? 0 : 2;
  const roundAmt = (v) => Number(Number(v).toFixed(decimals));
  if (isCrossCurr && !(rate > 0)) {
    throw new Error('Taxa de câmbio inválida.');
  }
  const grossAccount = isCrossCurr ? roundAmt(grossInv / rate) : roundAmt(grossInv);
  if (kind === 'aporte') {
    const netAccount = roundAmt(grossAccount + fee);
    return { grossInv, grossAccount, fee, netAccount, invDelta: grossInv, accountTxType: 'expense', feeMode: 'additional' };
  }
  if (kind === 'resgate') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: -grossInv, accountTxType: 'income', feeMode: 'deducted' };
  }
  if (kind === 'rendimento_recebido') {
    const netAccount = Math.max(0, roundAmt(grossAccount - fee));
    return { grossInv, grossAccount, fee, netAccount, invDelta: 0, accountTxType: 'income', feeMode: 'deducted' };
  }
  // rendimento_reinvestido (ou legado 'rendimento' sem conta)
  return { grossInv, grossAccount: 0, fee: 0, netAccount: 0, invDelta: grossInv, accountTxType: null, feeMode: 'none' };
}


// Divide um total em parcelas monetárias sem perder unidades mínimas por arredondamento.
// Usada em novos lançamentos não-transferência e lançamentos de cartão; não altera registros históricos.
function splitMoneyIntoInstallments(total, count, currency = 'JPY') {
  const amount = Number(total);
  const n = Number(count);
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('O valor total deve ser finito e positivo.');
  if (!Number.isInteger(n) || n < 1 || n > 48) throw new RangeError('A quantidade de parcelas deve ser um inteiro entre 1 e 48.');
  const code = normalizeCurrencyCode(currency);
  const decimals = (CURRENCY_META[code] && CURRENCY_META[code].decimals) || 0;
  const factor = 10 ** decimals;
  // Convert the decimal representation to minor units without binary-float rounding drift.
  const raw = String(amount).toLowerCase();
  const parts = raw.split('e');
  const coefficient = parts[0];
  const exponent = parts.length > 1 ? Number(parts[1]) : 0;
  const dot = coefficient.indexOf('.');
  const whole = dot >= 0 ? coefficient.slice(0, dot) : coefficient;
  const fraction = dot >= 0 ? coefficient.slice(dot + 1) : '';
  const digits = (whole + fraction).replace(/^0+(?=\d)/, '');
  if (!/^\d+$/.test(digits) || !Number.isInteger(exponent)) throw new RangeError('O valor não pôde ser convertido com segurança.');
  const shift = decimals - fraction.length + exponent;
  let unitsText;
  if (shift >= 0) {
    if (shift > 20) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
    unitsText = digits + '0'.repeat(shift);
  } else {
    const cut = digits.length + shift;
    let retained = cut > 0 ? digits.slice(0, cut) : '0';
    const discarded = cut >= 0 ? digits.slice(cut) : '0'.repeat(-cut) + digits;
    if (discarded[0] >= '5') {
      const chars = retained.split('');
      let carry = 1;
      for (let i = chars.length - 1; i >= 0 && carry; i--) {
        const next = Number(chars[i]) + carry;
        chars[i] = String(next % 10);
        carry = next >= 10 ? 1 : 0;
      }
      if (carry) chars.unshift('1');
      retained = chars.join('');
    }
    unitsText = retained;
  }
  const totalUnits = Number(unitsText);
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) throw new RangeError('O valor não é representável com precisão segura para a moeda.');
  if (n > totalUnits) throw new RangeError('A quantidade de parcelas não pode gerar parcelas sem valor.');
  const baseUnits = Math.floor(totalUnits / n);
  const remainder = totalUnits % n;
  return Array.from({ length: n }, (_, index) => (baseUnits + (index < remainder ? 1 : 0)) / factor);
}

function classifyFinancialTransaction(t, invEventsById = null) {
  if (!t || typeof t !== 'object') return 'other';
  if (t.type === 'investment_contribution') return 'investment_contribution';
  if (t.type === 'investment_redemption') return 'investment_redemption';
  if (t.type === 'investment_yield') return 'investment_yield';
  if (t.type === 'financial_fee') return 'financial_fee';
  if (t.type === 'transfer') return 'transfer';
  if (t.cardInvoiceId) return 'card_invoice_payment';
  if (t.invEventId) {
    const ev = invEventsById && invEventsById[t.invEventId];
    if (ev) {
      if (ev.kind === 'aporte') return 'investment_contribution';
      if (ev.kind === 'resgate') return 'investment_redemption';
      if (ev.kind === 'rendimento_recebido' || ev.kind === 'rendimento') return 'investment_yield';
    }
    const desc = String(t.desc || '').toLowerCase();
    if (desc.startsWith('tarifa')) return 'financial_fee';
    if (desc.startsWith('resgate')) return 'investment_redemption';
    if (desc.startsWith('rendimento')) return 'investment_yield';
    if (t.type === 'expense') return 'investment_contribution';
    if (t.type === 'income') return 'investment_yield';
  }
  if (t.type === 'income') return 'income';
  if (t.type === 'expense') return 'expense';
  return 'other';
}

function computeFinancialResultSummary(fin = {}, stateExpenses = [], payments = [], companies = [], baseCurrency = 'JPY', refDate = new Date()) {
  const base = normalizeCurrencyCode(fin.baseCurrency || baseCurrency || 'JPY');
  const y = refDate.getFullYear();
  const m = String(refDate.getMonth() + 1).padStart(2, '0');
  const ymPrefix = `${y}-${m}`;
  const todayStr = toLocalDateStr(new Date());

  const invEventsById = {};
  (fin.investmentEvents || []).forEach((ev) => {
    if (ev && ev.id) invEventsById[ev.id] = ev;
  });

  const effectiveIncomeByCurr = {};
  const receivedIncomeByCurr = {};
  const consumptionExpenseByCurr = {};
  const financialFeesByCurr = {};
  const totalExpensesByCurr = {};
  const yieldsReceivedByCurr = {};
  const contributionsByCurr = {};
  const redemptionsByCurr = {};
  const realizedExpenseByCurr = {};
  const pendingExpenseByCurr = {};
  const fixedExpenseByCurr = {};
  const variableExpenseByCurr = {};
  const expenseByCategory = {};

  const addMap = (map, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    map[code] = (map[code] || 0) + (Number(val) || 0);
  };
  const addCat = (cat, cur, val) => {
    const code = normalizeCurrencyCode(cur || base);
    if (!expenseByCategory[cat]) expenseByCategory[cat] = {};
    expenseByCategory[cat][code] = (expenseByCategory[cat][code] || 0) + (Number(val) || 0);
  };

  (payments || []).filter(p => p.date && p.date.startsWith(ymPrefix)).forEach((p) => {
    const comp = (companies || []).find(x => x.id === p.companyId);
    const cur = normalizeCurrencyCode(comp ? comp.currency : base);
    addMap(receivedIncomeByCurr, cur, p.amount);
  });

  const seenRedemptionEvIds = new Set();
  const seenFeeEvIds = new Set();
  const externalRedemptionsByCurr = {};

  (fin.transactions || []).filter(t => t.date && t.date.startsWith(ymPrefix)).forEach((t) => {
    const cur = normalizeCurrencyCode(t.currency || base);
    const amt = Number(t.amount) || 0;
    const role = classifyFinancialTransaction(t, invEventsById);
    if (role === 'income') {
      if (!t.linkedPaymentId) {
        addMap(effectiveIncomeByCurr, cur, amt);
        if (t.date <= todayStr) addMap(receivedIncomeByCurr, cur, amt);
      }
    } else if (role === 'expense') {
      addMap(consumptionExpenseByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Outros', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'financial_fee') {
      if (t.invEventId) seenFeeEvIds.add(t.invEventId);
      addMap(financialFeesByCurr, cur, amt);
      addMap(totalExpensesByCurr, cur, amt);
      addMap(variableExpenseByCurr, cur, amt);
      addCat(t.category || 'Tarifas Financeiras', cur, amt);
      if (t.date <= todayStr) addMap(realizedExpenseByCurr, cur, amt);
      else addMap(pendingExpenseByCurr, cur, amt);
    } else if (role === 'investment_yield') {
      addMap(yieldsReceivedByCurr, cur, amt);
    } else if (role === 'investment_contribution') {
      addMap(contributionsByCurr, cur, amt);
    } else if (role === 'investment_redemption') {
      if (t.invEventId) seenRedemptionEvIds.add(t.invEventId);
      addMap(redemptionsByCurr, cur, amt);
      if (t.destinationType === 'external') {
        addMap(externalRedemptionsByCurr, cur, amt);
      }
    }
  });

  // Compatibilidade com retiradas externas antigas sem transação correspondente
  (fin.investmentEvents || []).filter(ev => ev && ev.date && ev.date.startsWith(ymPrefix)).forEach((ev) => {
    if (ev.kind === 'resgate' && ev.destinationType === 'external') {
      const cur = normalizeCurrencyCode(ev.sourceCurrency || ev.currency || base);
      const gross = Number(ev.grossAmount !== undefined ? ev.grossAmount : ev.amount) || 0;
      const fee = Number(ev.feeAmount) || 0;
      if (!seenRedemptionEvIds.has(ev.id) && gross > 0) {
        addMap(redemptionsByCurr, cur, gross);
        addMap(externalRedemptionsByCurr, cur, gross);
      }
      if (!seenFeeEvIds.has(ev.id) && fee > 0) {
        addMap(financialFeesByCurr, cur, fee);
        addMap(totalExpensesByCurr, cur, fee);
        addMap(variableExpenseByCurr, cur, fee);
        addCat('Tarifas Financeiras', cur, fee);
        if (ev.date <= todayStr) addMap(realizedExpenseByCurr, cur, fee);
        else addMap(pendingExpenseByCurr, cur, fee);
      }
    }
  });

  (stateExpenses || []).forEach((x) => {
    const cur = normalizeCurrencyCode(x.currency || base);
    const amt = Number(x.amount) || 0;
    addMap(consumptionExpenseByCurr, cur, amt);
    addMap(totalExpensesByCurr, cur, amt);
    addMap(fixedExpenseByCurr, cur, amt);
    addMap(pendingExpenseByCurr, cur, amt);
    addCat(x.category || 'Outros', cur, amt);
  });

  return {
    ymPrefix,
    baseCurrency: base,
    effectiveIncomeByCurr,
    receivedIncomeByCurr,
    consumptionExpenseByCurr,
    financialFeesByCurr,
    totalExpensesByCurr,
    yieldsReceivedByCurr,
    contributionsByCurr,
    redemptionsByCurr,
    externalRedemptionsByCurr,
    realizedExpenseByCurr,
    pendingExpenseByCurr,
    fixedExpenseByCurr,
    variableExpenseByCurr,
    expenseByCategory
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CURRENCY_META,
    normalizeCurrencyCode,
    getCurrencySymbol,
    getNormalLimitMinutes,
    parseTimeToMin,
    isMinuteInNightWindow,
    calculateRecordMetrics,
    getMonthlyBonuses,
    formatHours,
    formatCurrency,
    summarizeByCurrency,
    formatMultiCurrency,
    isFxRateStale,
    findFxRate,
    convertCurrencyMap,
    toLocalDateStr,
    addMonthsToLocalDateStr,
    computeCardCycleYM,
    computeCardsSummary,
    computeAccountBalances,
    computeNetWorthSummary,
    getInvestmentCurrentValue,
    getInvestmentValuationMode,
    validateMarketInvestmentOperation,
    computeMarketInvestmentPosition,
    getLatestInvestmentQuote,
    getInvestmentValuationSnapshot,
    computeInvestmentPortfolioSummary,
  computeInvestmentEventAmounts,
    splitMoneyIntoInstallments,
    classifyFinancialTransaction,
    computeFinancialResultSummary,
    computeEmergencyReserveSummary,
    computeNetWorthEvolution,
    computePaymentConferenceMetrics,
    toLocalInputValue,
    getPeriodRange,
    getCompanyPaymentDate,
    buildRateSnapshot
  };
}
