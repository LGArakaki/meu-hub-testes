const assert = require('assert');
const calc = require('./calculations.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

const baseComp = {
  id: 'c1',
  name: 'Fábrica Teste',
  currency: '¥',
  hourlyRate: 1200,
  bonusPerHour: 0,
  overtimePct: 25,
  nightPct: 25,
  satPct: 20,
  sunPct: 35,
  normalHours: 8,
  normalMins: 0,
  nightStart: '22:00',
  nightEnd: '05:00',
  stackRule: 'highest',
  breakNightInsideMin: null
};

test('1. Turno diurno normal 8h (08:00-17:00, 60m intervalo)', () => {
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T08:00', // segunda
    end: '2026-12-07T17:00',
    breakNormalMin: 60,
    breakExtraMin: 0
  }, baseComp);
  assert.strictEqual(r.netMin, 480);
  assert.strictEqual(r.normalMin, 480);
  assert.strictEqual(r.overtimeMin, 0);
  assert.strictEqual(r.nightMin, 0);
  assert.strictEqual(Math.round(r.gross), 9600);
});

test('2. Turno noturno 22:00-07:00 com 60m intervalo noturno exato', () => {
  const compNight = { ...baseComp, breakNightInsideMin: 60 };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T22:00', // segunda -> terça
    end: '2026-12-08T07:00',
    breakNormalMin: 60,
    breakExtraMin: 0
  }, compNight);
  assert.strictEqual(r.netMin, 480);
  // 22:00-05:00 = 420 raw night min - 60 breakNightInside = 360 nightMin (6h)
  assert.strictEqual(r.nightMin, 360);
  assert.strictEqual(Math.round(r.nightExtraPay), 1800); // 6h * 1200 * 0.25
  assert.strictEqual(Math.round(r.gross), 9600 + 1800);
});

test('3. Jornada noturna com hora extra (21:00-08:00, 70m normal + 30m extra, breakNightInside=60)', () => {
  const compExact = { ...baseComp, normalHours: 7, normalMins: 50, breakNightInsideMin: 60 };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T21:00',
    end: '2026-12-08T08:00',
    breakNormalMin: 70,
    breakExtraMin: 30
  }, compExact);
  // Total = 660m. Normal span = 470 + 70 = 540m (normalMin=470). Extra raw = 120m - 30m = 90m.
  assert.strictEqual(r.normalMin, 470);
  assert.strictEqual(r.overtimeMin, 90);
  assert.strictEqual(r.netMin, 560);
  // Night raw 22:00-05:00 = 420m, - 60m = 360m (6h)
  assert.strictEqual(r.nightMin, 360);
  // Base: (560/60)*1200 = 11200; Night: 6*300 = 1800; OT: 1.5*300 = 450 => 13450
  assert.strictEqual(Math.round(r.gross), 13450);
});

test('4. Jornada que atravessa Sexta -> Sábado (classificação minuto a minuto)', () => {
  const compSat = { ...baseComp, nightPct: 25, satPct: 20, sunPct: 35, stackRule: 'highest' };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-11T22:00', // Sexta 22:00
    end: '2026-12-12T07:00',   // Sábado 07:00
    breakNormalMin: 60,
    breakExtraMin: 0
  }, compSat);
  assert.strictEqual(r.netMin, 480);
  // 22:00-24:00 (120m) é sexta; 00:00-07:00 (420m) é sábado -> proporcional 420 * (480/540) = 373.33 -> 373m
  assert.ok(r.satMin > 360 && r.satMin <= 380, `Esperado satMin ~373, obtido ${r.satMin}`);
  assert.strictEqual(r.sunMin, 0);
});

test('5. Jornada que atravessa Sábado -> Domingo (classificação minuto a minuto)', () => {
  const compWk = { ...baseComp, satPct: 20, sunPct: 35, nightPct: 25, stackRule: 'highest' };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-12T22:00', // Sábado 22:00
    end: '2026-12-13T07:00',   // Domingo 07:00
    breakNormalMin: 60,
    breakExtraMin: 0
  }, compWk);
  assert.ok(r.satMin > 90 && r.satMin < 120, `Esperado satMin ~107, obtido ${r.satMin}`);
  assert.ok(r.sunMin > 360 && r.sunMin < 390, `Esperado sunMin ~373, obtido ${r.sunMin}`);
  // No domingo, 35% > 25% noturno, então deve aplicar 35% (weekendExtraPay > 0)
  assert.ok(r.weekendExtraPay > 0);
});

test('6. Regra de acúmulo sum vs highest em hora extra noturna', () => {
  const rHigh = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T14:00',
    end: '2026-12-08T01:00', // 11h brutas, 1h intervalo => 8h normal + 2h extra (23:00-01:00 é extra E noturno)
    breakNormalMin: 60,
    breakExtraMin: 0
  }, { ...baseComp, stackRule: 'highest' });

  const rSum = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T14:00',
    end: '2026-12-08T01:00',
    breakNormalMin: 60,
    breakExtraMin: 0
  }, { ...baseComp, stackRule: 'sum' });

  assert.ok(rSum.gross > rHigh.gross, 'Modo sum deve acumular adicional noturno + hora extra');
});

test('7. Adicional noturno decimal (28.5%)', () => {
  const compDec = { ...baseComp, hourlyRate: 1000, nightPct: 28.5, breakNightInsideMin: 0 };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-07T22:00',
    end: '2026-12-08T02:00', // 4h inteiras na janela noturna, sem intervalo
    breakNormalMin: 0,
    breakExtraMin: 0
  }, compDec);
  assert.strictEqual(Math.round(r.nightExtraPay), 1140); // 4 * 1000 * 0.285
  assert.strictEqual(Math.round(r.gross), 5140);
});

test('8. Preservação histórica via rateSnapshot (incluindo breakNightInsideMin)', () => {
  const compOld = { ...baseComp, hourlyRate: 1000, breakNightInsideMin: 60 };
  const snap = calc.buildRateSnapshot(compOld);
  assert.strictEqual(snap.breakNightInsideMin, 60);
  const compEditedLater = { ...compOld, hourlyRate: 2000, breakNightInsideMin: 0 };
  const recWithSnap = {
    dayType: 'worked',
    start: '2026-12-07T22:00',
    end: '2026-12-08T07:00',
    breakNormalMin: 60,
    breakExtraMin: 0,
    rateSnapshot: snap
  };
  const r = calc.calculateRecordMetrics(recWithSnap, compEditedLater);
  assert.strictEqual(r.nightMin, 360);
  assert.strictEqual(Math.round(r.gross), 8000 + 1500); // calculado com ¥1000/h e breakNightInside=60
});

test('9. Fechamento dia 30/31 em março (não pode vazar fevereiro)', () => {
  const range = calc.getPeriodRange(new Date(2026, 2, 15), 30); // Março 2026, fechamento dia 30
  assert.strictEqual(range.start.getMonth(), 2); // Março (0-indexed = 2), dia 1
  assert.strictEqual(range.start.getDate(), 1);
  assert.strictEqual(range.end.getMonth(), 2);
  assert.strictEqual(range.end.getDate(), 30);
});

test('10. Bônus diário de combustível e bônus de assiduidade com falta', () => {
  const compB = { ...baseComp, bonusFuelDaily: 500, bonusAttendance: 10000 };
  assert.strictEqual(calc.getMonthlyBonuses(compB, 20, false), 20000);
  assert.strictEqual(calc.getMonthlyBonuses(compB, 20, true), 10000);
  assert.strictEqual(calc.getMonthlyBonuses(compB, 0, false), 0);
});

test('11. Sistema multi-moeda e conversão apenas com cotação explícita', () => {
  const map = { JPY: 100000, BRL: 1000 };
  const withoutFx = calc.convertCurrencyMap(map, 'JPY', []);
  assert.strictEqual(withoutFx.ok, false);
  assert.deepStrictEqual(withoutFx.missing, ['BRL']);

  const withFx = calc.convertCurrencyMap(map, 'JPY', [{ from: 'BRL', to: 'JPY', rate: 30, date: '2026-12-10', source: 'Manual' }]);
  assert.strictEqual(withFx.ok, true);
  assert.strictEqual(withFx.total, 130000);
});

console.log(`\nTotal: ${passed} testes executados com sucesso.`);

test('12. Jornada Domingo -> Segunda-feira (classificação minuto a minuto)', () => {
  const compWk = { ...baseComp, satPct: 20, sunPct: 35, nightPct: 25, stackRule: 'highest' };
  const r = calc.calculateRecordMetrics({
    dayType: 'worked',
    start: '2026-12-13T22:00', // Domingo 22:00
    end: '2026-12-14T07:00',   // Segunda 07:00
    breakNormalMin: 60,
    breakExtraMin: 0
  }, compWk);
  assert.ok(r.sunMin > 90 && r.sunMin < 120, `Esperado sunMin ~107, obtido ${r.sunMin}`);
  assert.strictEqual(r.satMin, 0);
  // Domingo 22-24h usa 35% (weekendExtraPay > 0), Segunda 00-05h usa 25% noturno (nightExtraPay > 0)
  assert.ok(r.weekendExtraPay > 0 && r.nightExtraPay > 0);
});

test('13. Seleção da cotação mais recente, detecção de cotação desatualizada e triangulação', () => {
  const ref = new Date('2026-12-11T12:00:00');
  const rates = [
    { from: 'BRL', to: 'USD', rate: 0.18, date: '2026-10-01', source: 'Antiga' },
    { from: 'BRL', to: 'USD', rate: 0.20, date: '2026-12-09', source: 'Wise' },
    { from: 'USD', to: 'JPY', rate: 150, date: '2026-12-10', source: 'Banco' }
  ];
  const tri = calc.findFxRate('BRL', 'JPY', rates, ref);
  assert.ok(tri !== null);
  assert.strictEqual(tri.via, 'USD');
  assert.ok(Math.abs(tri.rate - 30) < 0.001, `Esperado 30 via USD, obtido ${tri.rate}`);
  assert.strictEqual(tri.stale, false);

  const staleRate = calc.findFxRate('BRL', 'USD', [{ from: 'BRL', to: 'USD', rate: 0.18, date: '2026-10-01', source: 'Antiga' }], ref);
  assert.strictEqual(staleRate.stale, true);
});

test('14. Patrimônio líquido com transferências multi-moeda, outros ativos, dívidas e parcelamentos', () => {
  const ref = new Date('2026-12-11T12:00:00');
  const fin = {
    baseCurrency: 'JPY',
    fxRates: [{ from: 'BRL', to: 'JPY', rate: 30, date: '2026-12-10', source: 'Wise' }],
    accounts: [
      { id: 'a1', name: 'JP', currency: 'JPY', balance: 100000 },
      { id: 'a2', name: 'BR', currency: 'BRL', balance: 1000 }
    ],
    transactions: [
      // Transferência de 30.000 JPY -> 1.000 BRL
      { id: 't1', type: 'transfer', date: '2026-12-10', amount: 30000, currency: 'JPY', toAmount: 1000, toCurrency: 'BRL', accountId: 'a1', toAccountId: 'a2' },
      // Parcela futura (janeiro/2027) de 10.000 JPY
      { id: 't2', type: 'expense', date: '2027-01-10', amount: 10000, currency: 'JPY', accountId: 'a1' }
    ],
    investments: [{ id: 'i1', currency: 'JPY', amount: 50000 }],
    otherAssets: [{ id: 'o1', currency: 'JPY', value: 20000 }],
    debts: [{ id: 'd1', currency: 'JPY', remainingAmount: 15000 }]
  };
  const nw = calc.computeNetWorthSummary(fin, 'JPY', ref);
  // a1: 100k - 30k = 70k JPY; a2: 1k + 1k = 2k BRL
  assert.strictEqual(nw.accountsByCurr.JPY, 70000);
  assert.strictEqual(nw.accountsByCurr.BRL, 2000);
  // Atual JPY = 70k + 50k + 20k - 15k = 125k; Projetado JPY = 125k - 10k = 115k
  assert.strictEqual(nw.netWorthByCurr.JPY, 125000);
  assert.strictEqual(nw.projectedNetWorthByCurr.JPY, 115000);
  assert.strictEqual(nw.netWorthByCurr.BRL, 2000);
  assert.strictEqual(nw.netWorthFx.ok, true);
  assert.strictEqual(nw.netWorthFx.total, 185000);
  assert.strictEqual(nw.projectedNetWorthFx.total, 175000);
});

// ==================== TESTES v3.2 ====================
// 15. Saldos temporais consistentes (atual hoje vs fechamento mensal)
(() => {
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Banco', currency: 'JPY', balance: 100000 }],
    transactions: [
      { id: 't1', type: 'expense', date: '2026-12-05', amount: 10000, currency: 'JPY', accountId: 'a1' },
      { id: 't2', type: 'expense', date: '2026-12-25', amount: 15000, currency: 'JPY', accountId: 'a1' },
      { id: 't3', type: 'expense', date: '2027-01-15', amount: 20000, currency: 'JPY', accountId: 'a1' }
    ]
  };
  const ref = new Date('2026-12-11T12:00:00');
  const bals = calc.computeAccountBalances(fin, 'JPY', ref);
  assert.strictEqual(bals.currentByCurr.JPY, 90000, 'Saldo atual até hoje deve descontar apenas t1');
  assert.strictEqual(bals.monthEndByCurr.JPY, 75000, 'Saldo fechamento do mês deve descontar t1 e t2');
  console.log('PASS: 15. Saldos temporais consistentes (atual hoje vs fechamento mensal)');
})();

// 16. Evolução patrimonial: aportes separados de rendimentos e variação cambial
(() => {
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', currency: 'JPY', balance: 200000 }],
    investments: [{ id: 'i1', currency: 'USD', amount: 1000 }],
    fxRates: [
      { from: 'USD', to: 'JPY', rate: 140, date: '2026-10-01' },
      { from: 'USD', to: 'JPY', rate: 150, date: '2026-12-10' }
    ],
    netWorthSnapshots: [
      { ym: '2026-11', totalBase: 320000, baseCurrency: 'JPY' }
    ],
    investmentEvents: [
      { id: 'e1', investmentId: 'i1', kind: 'aporte', amount: 500, currency: 'USD', date: '2026-11-10' },
      { id: 'e2', investmentId: 'i1', kind: 'rendimento', amount: 50, currency: 'USD', date: '2026-12-01' }
    ]
  };
  const ref = new Date('2026-12-11T12:00:00');
  const evo = calc.computeNetWorthEvolution(fin, 'JPY', ref, 'monthly');
  assert.strictEqual(evo.currentVal, 350000);
  assert.strictEqual(evo.prevVal, 320000);
  assert.strictEqual(evo.absDelta, 30000);
  assert.strictEqual(evo.aportesByCurr.USD, 500);
  assert.strictEqual(evo.yieldsByCurr.USD, 50);
  assert.strictEqual(evo.hasFxVariation, true);
  assert.strictEqual(evo.fxVariationBase, 10000);
  const evoAnnual = calc.computeNetWorthEvolution(fin, 'JPY', ref, 'annual');
  assert.strictEqual(evoAnnual.points.length, 4);
  console.log('PASS: 16. Evolução patrimonial (aportes, rendimentos, variação cambial, mensal e anual)');
})();

// 17. Conferência de pagamento (sem presumir líquido sem descontos)
(() => {
  const m1 = calc.computePaymentConferenceMetrics(220000, 225000, '', 190000);
  assert.strictEqual(m1.expectedNet, null, 'Não deve presumir líquido esperado sem descontos');
  assert.strictEqual(m1.diffBrutoVsEstimated, 5000);
  const m2 = calc.computePaymentConferenceMetrics(220000, 225000, 35000, 190000);
  assert.strictEqual(m2.expectedNet, 190000);
  assert.strictEqual(m2.diffNetVsExpectedNet, 0);
  console.log('PASS: 17. Conferência de pagamento sem presunção de líquido sem descontos');
})();

// 18. Regra de virada de sábado/domingo por dia de entrada vs minuto a minuto
(() => {
  const compEntry = {
    hourlyRate: 1200,
    bonusPerHour: 0,
    overtimePct: 25,
    nightPct: 25,
    satPct: 20,
    sunPct: 35,
    normalHours: 8,
    normalMins: 0,
    nightStart: '22:00',
    nightEnd: '05:00',
    stackRule: 'highest',
    weekendRule: 'entry'
  };
  // Sexta 2026-12-11 22:00 -> Sábado 2026-12-12 07:00 (60m intervalo)
  const rec = { start: '2026-12-11T22:00:00', end: '2026-12-12T07:00:00', breakNormalMin: 60, breakExtraMin: 0 };
  const rEntry = calc.calculateRecordMetrics(rec, compEntry);
  assert.strictEqual(rEntry.satMin, 0, 'weekendRule=entry em sexta noturno não deve contar sábado');
  assert.strictEqual(rEntry.weekendExtraPay, 0);

  const compMin = { ...compEntry, weekendRule: 'minute' };
  const rMin = calc.calculateRecordMetrics(rec, compMin);
  assert.ok(rMin.satMin > 0, 'weekendRule=minute deve contar minutos de sábado após 00:00');
  console.log('PASS: 18. Regra de virada de sábado (entry vs minute) verificada');
})();

// 19. Data de pagamento no mês seguinte com ajuste de fim de semana (sexta / segunda / exata)
(() => {
  // Período de junho/2026 -> pagamento 25 de julho/2026 (25/07/2026 é sábado!)
  const ref = new Date('2026-06-15T12:00:00');
  const dtFri = calc.getCompanyPaymentDate({ paymentDay: 25, paymentMonthOffset: 1, paymentWeekendRule: 'prev_friday' }, ref);
  assert.strictEqual(dtFri.getFullYear(), 2026);
  assert.strictEqual(dtFri.getMonth(), 6);
  assert.strictEqual(dtFri.getDate(), 24, 'Sábado 25/07/2026 deve antecipar para sexta 24/07/2026');

  const dtMon = calc.getCompanyPaymentDate({ paymentDay: 25, paymentMonthOffset: 1, paymentWeekendRule: 'next_monday' }, ref);
  assert.strictEqual(dtMon.getDate(), 27, 'Sábado 25/07/2026 deve adiar para segunda 27/07/2026');

  const dtExact = calc.getCompanyPaymentDate({ paymentDay: 25, paymentMonthOffset: 1, paymentWeekendRule: 'exact' }, ref);
  assert.strictEqual(dtExact.getDate(), 25, 'Regra exata mantém dia 25');
  console.log('PASS: 19. Data de pagamento no mês seguinte com ajuste de fim de semana verificada');
})();


// ==================== TESTES v3.3 ====================
test('20. Datas locais e parcelas em meses de 28/29/30/31 dias e virada de ano (Asia/Tokyo)', () => {
  const tokyoMidnight = new Date('2026-12-31T15:30:00Z'); // 2027-01-01 00:30 JST
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Tokyo') {
    assert.strictEqual(calc.toLocalDateStr(tokyoMidnight), '2027-01-01');
  }
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-01-31', 1), '2026-02-28');
  assert.strictEqual(calc.addMonthsToLocalDateStr('2024-01-31', 1), '2024-02-29'); // ano bissexto
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-01-31', 3), '2026-04-30');
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-12-31', 1), '2027-01-31'); // virada de ano
});

test('21. Patrimônio líquido sem dupla contagem de dívida vinculada e separação de compromissos futuros', () => {
  const ref = new Date('2026-12-10T12:00:00');
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', currency: 'JPY', balance: 100000 }],
    debts: [{ id: 'debt_1', currency: 'JPY', remainingAmount: 30000 }],
    transactions: [
      { id: 't_debt', type: 'expense', date: '2027-01-10', amount: 10000, currency: 'JPY', accountId: 'a1', debtId: 'debt_1', isInstallment: true },
      { id: 't_inst', type: 'expense', date: '2027-01-15', amount: 5000, currency: 'JPY', accountId: 'a1', isInstallment: true },
      { id: 't_rec', type: 'expense', date: '2027-01-20', amount: 8000, currency: 'JPY', accountId: 'a1' }
    ]
  };
  const nw = calc.computeNetWorthSummary(fin, 'JPY', ref);
  assert.strictEqual(nw.debtsByCurr.JPY, 30000);
  assert.strictEqual(nw.futureInstallmentsByCurr.JPY, 5000); // não duplicou debt_1
  assert.strictEqual(nw.futureCommitmentsByCurr.JPY, 8000);
  assert.strictEqual(nw.netWorthByCurr.JPY, 70000); // 100k - 30k
  assert.strictEqual(nw.projectedNetWorthByCurr.JPY, 57000); // 100k - 30k - 5k - 8k
});

test('22. Controle de cartões, faturas e limite disponível', () => {
  const ref = new Date('2026-12-20T12:00:00');
  const fin = {
    baseCurrency: 'JPY',
    cards: [{ id: 'c1', name: 'Card', currency: 'JPY', limitTotal: 100000, closingDay: 15, dueDay: 10 }],
    cardPurchases: [
      { id: 'p1', cardId: 'c1', date: '2026-12-10', invoiceYM: '2026-12', amount: 20000 },
      { id: 'p2', cardId: 'c1', date: '2026-12-18', invoiceYM: '2027-01', amount: 15000 }
    ],
    cardInvoicePayments: [{ id: 'pay1', cardId: 'c1', invoiceYM: '2026-12', amount: 20000 }]
  };
  const sum = calc.computeCardsSummary(fin, ref);
  assert.strictEqual(sum.perCard.c1.usedLimit, 15000);
  assert.strictEqual(sum.perCard.c1.availableLimit, 85000);
  assert.strictEqual(sum.perCard.c1.invoices[0].status, 'paid');
  assert.strictEqual(sum.perCard.c1.invoices[1].status, 'open');
});

test('23. Investimentos com separação de aporte, resgate, rendimento e rentabilidade (sem dupla contagem)', () => {
  const fin = {
    baseCurrency: 'JPY',
    investments: [{ id: 'i1', name: 'NISA', currency: 'JPY', currentValue: 130000, amount: 130000, investedCapital: 100000, redeemedCapital: 0, yieldsReceived: 10000 }],
    investmentEvents: []
  };
  const port = calc.computeInvestmentPortfolioSummary(fin, 'JPY', new Date());
  assert.strictEqual(port.assets[0].priceVariation, 20000); // 130k - 100k - 10k
  assert.strictEqual(port.assets[0].profitabilityPct, 30); // (130k + 0 - 100k) / 100k
});

test('24. Reserva de emergência com múltiplas moedas e projeção de meses', () => {
  const fin = {
    baseCurrency: 'JPY',
    fxRates: [{ from: 'BRL', to: 'JPY', rate: 30, date: '2026-12-10' }],
    emergencyReserve: {
      monthlyEssential: 150000,
      targetMonths: 6,
      monthlyContribution: 50000,
      entries: [
        { id: 'e1', currency: 'JPY', amount: 600000 },
        { id: 'e2', currency: 'BRL', amount: 5000 } // 150.000 JPY
      ]
    }
  };
  const er = calc.computeEmergencyReserveSummary(fin, 'JPY', new Date('2026-12-11T12:00:00'));
  assert.strictEqual(er.targetAmount, 900000);
  assert.strictEqual(er.consolidatedReserved, 750000);
  assert.strictEqual(er.missing, 150000);
  assert.strictEqual(er.estimatedMonthsToGoal, 3);
});

test('25. Fonte única de valor de investimento (currentValue vs amount) e sincronia com patrimônio líquido', () => {
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Banco', currency: 'JPY', balance: 50000 }],
    investments: [
      { id: 'i_new', name: 'ETF', currency: 'JPY', currentValue: 120000, amount: 100000, investedCapital: 100000 },
      { id: 'i_legacy', name: 'Legado', currency: 'JPY', amount: 80000 }
    ],
    transactions: [],
    debts: [],
    otherAssets: []
  };
  assert.strictEqual(calc.getInvestmentCurrentValue(fin.investments[0]), 120000);
  assert.strictEqual(calc.getInvestmentCurrentValue(fin.investments[1]), 80000);
  const port = calc.computeInvestmentPortfolioSummary(fin, 'JPY', new Date('2026-12-11T12:00:00'));
  const nw = calc.computeNetWorthSummary(fin, 'JPY', new Date('2026-12-11T12:00:00'));
  assert.strictEqual(port.totalsByCurr.JPY.current, 200000);
  assert.strictEqual(nw.investmentsByCurr.JPY, 200000);
  assert.strictEqual(nw.netWorthByCurr.JPY, 250000);
});

test('26. Cartão de crédito: estorno, cancelamento, juros/tarifa, pagamento parcial, antecipado e atrasado', () => {
  const ref = new Date('2026-12-20T12:00:00');
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Conta', currency: 'JPY', balance: 200000 }],
    cards: [{ id: 'c1', name: 'Visa', currency: 'JPY', limitTotal: 100000, closingDay: 15, dueDay: 10 }],
    cardPurchases: [
      { id: 'p_old', cardId: 'c1', date: '2026-11-10', invoiceYM: '2026-11', amount: 15000 },
      { id: 'p_cur', cardId: 'c1', date: '2026-12-05', invoiceYM: '2026-12', amount: 30000, interestAmount: 2000 },
      { id: 'p_ref', cardId: 'c1', date: '2026-12-08', invoiceYM: '2026-12', type: 'refund', amount: 5000 },
      { id: 'p_can', cardId: 'c1', date: '2026-12-09', invoiceYM: '2026-12', amount: 9999, cancelled: true },
      { id: 'p_adv', cardId: 'c1', date: '2026-12-18', invoiceYM: '2027-01', amount: 12000 }
    ],
    cardInvoicePayments: [
      { id: 'pay_old', cardId: 'c1', invoiceYM: '2026-11', amount: 5000 },
      { id: 'pay_cur', cardId: 'c1', invoiceYM: '2026-12', amount: 7000 },
      { id: 'pay_adv', cardId: 'c1', invoiceYM: '2027-01', amount: 12000 }
    ],
    transactions: [
      { id: 'tx_pay_cur', type: 'expense', date: '2026-12-19', amount: 7000, currency: 'JPY', accountId: 'a1', cardInvoiceId: 'c1:2026-12' }
    ]
  };
  const sum = calc.computeCardsSummary(fin, ref);
  const invs = sum.perCard.c1.invoices;
  assert.strictEqual(invs[0].ym, '2026-11');
  assert.strictEqual(invs[0].status, 'overdue');
  assert.strictEqual(invs[0].remaining, 10000);
  assert.strictEqual(invs[1].ym, '2026-12');
  assert.strictEqual(invs[1].total, 27000);
  assert.strictEqual(invs[1].status, 'partial');
  assert.strictEqual(invs[1].remaining, 20000);
  assert.strictEqual(invs[2].ym, '2027-01');
  assert.strictEqual(invs[2].status, 'paid');
  assert.strictEqual(sum.perCard.c1.usedLimit, 30000);
  assert.strictEqual(sum.perCard.c1.availableLimit, 70000);

  const nw = calc.computeNetWorthSummary(fin, 'JPY', ref);
  assert.strictEqual(nw.netWorthByCurr.JPY, 163000);
});

test('27. Datas locais na virada de mês/ano e meses de 28/29/30/31 dias em Asia/Tokyo', () => {
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-01-31', 1), '2026-02-28');
  assert.strictEqual(calc.addMonthsToLocalDateStr('2024-01-31', 1), '2024-02-29');
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-12-31', 1), '2027-01-31');
  assert.strictEqual(calc.addMonthsToLocalDateStr('2026-03-31', 1), '2026-04-30');
});

test('28. Meu Ponto: jornada incompleta, feriado/domingo e alteração salarial preservando rateSnapshot', () => {
  const compA = { ...baseComp, id: 'cA', hourlyRate: 1500, sunPct: 35 };
  // Jornada incompleta (sem end) retorna 0 sem quebrar
  const inc = calc.calculateRecordMetrics({ dayType: 'worked', start: '2026-12-01T08:00', end: '' }, compA);
  assert.strictEqual(inc.gross, 0);
  assert.strictEqual(inc.netMin, 0);

  // Registro antigo com rateSnapshot de ¥1200 deve manter ¥1200 mesmo após aumento da empresa para ¥1500
  const oldRec = {
    dayType: 'worked', start: '2026-11-10T08:00', end: '2026-11-10T17:00', breakNormalMin: 60, breakExtraMin: 0,
    rateSnapshot: { ...calc.buildRateSnapshot(compA), hourlyRate: 1200 }
  };
  const oldPay = calc.calculateRecordMetrics(oldRec, compA);
  assert.strictEqual(Math.round(oldPay.gross), 9600);

  // Registro em domingo usa sunPct (35%) sobre o valor atual ¥1500
  const sunRec = { dayType: 'worked', start: '2026-12-06T08:00', end: '2026-12-06T17:00', breakNormalMin: 60, breakExtraMin: 0 };
  const sunPay = calc.calculateRecordMetrics(sunRec, compA);
  assert.strictEqual(Math.round(sunPay.gross), Math.round(8 * 1500 * 1.35));
});

test('29. Investimentos: aporte/resgate/avaliação não são rendimento e moedas não somam sem câmbio', () => {
  const fin = {
    baseCurrency: 'JPY',
    fxRates: [],
    investments: [
      { id: 'i1', name: 'NISA JPY', currency: 'JPY', investedCapital: 100000, currentValue: 115000, redeemedCapital: 0, yieldsReceived: 0 },
      { id: 'i2', name: 'ETF USD', currency: 'USD', investedCapital: 1000, currentValue: 1100, redeemedCapital: 0, yieldsReceived: 0 }
    ]
  };
  const port = calc.computeInvestmentPortfolioSummary(fin, 'JPY', new Date('2026-12-12T10:00:00'));
  assert.strictEqual(port.assets[0].yieldsReceived, 0);
  assert.strictEqual(port.assets[0].priceVariation, 15000);
  assert.strictEqual(port.totalsByCurr.JPY.current, 115000);
  assert.strictEqual(port.totalsByCurr.USD.current, 1100);
  // Sem FX explícita, currentFx.ok deve ser false (moedas diferentes não são somadas)
  assert.strictEqual(port.currentFx.ok, false);
});

test('30. Integração financeira: patrimônio atual vs projetado, sem duplicação de fatura paga ou dívida', () => {
  const ref = new Date('2026-12-12T10:00:00');
  const fin = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Banco', currency: 'JPY', balance: 300000 }],
    investments: [{ id: 'i1', name: 'Reserva', currency: 'JPY', currentValue: 100000, investedCapital: 100000 }],
    debts: [{ id: 'd1', name: 'Empréstimo', currency: 'JPY', remainingAmount: 80000 }],
    cards: [{ id: 'c1', name: 'Cartão', currency: 'JPY', limitTotal: 150000, closingDay: 15, dueDay: 10 }],
    cardPurchases: [
      { id: 'cp1', cardId: 'c1', date: '2026-12-05', invoiceYM: '2026-12', amount: 20000 },
      { id: 'cp2', cardId: 'c1', date: '2026-12-10', invoiceYM: '2026-12', amount: 10000 }
    ],
    cardInvoicePayments: [{ id: 'pay1', cardId: 'c1', invoiceYM: '2026-12', amount: 30000 }],
    transactions: [
      { id: 't_pay', type: 'expense', date: '2026-12-11', amount: 30000, currency: 'JPY', accountId: 'a1', cardInvoiceId: 'c1:2026-12' },
      { id: 't_debt_fut', type: 'expense', date: '2027-01-15', amount: 20000, currency: 'JPY', accountId: 'a1', debtId: 'd1' },
      { id: 't_fut', type: 'expense', date: '2027-01-20', amount: 15000, currency: 'JPY', accountId: 'a1' }
    ]
  };
  const nw = calc.computeNetWorthSummary(fin, 'JPY', ref);
  // Conta atual: 300k - 30k = 270k; Investimento: 100k; Dívida: 80k; Cartão pago (0 em aberto)
  // Patrimônio atual = 270k + 100k - 80k = 290k
  assert.strictEqual(nw.netWorthByCurr.JPY, 290000);
  // Compromisso futuro: apenas t_fut (15k), pois t_debt_fut já está em debts (80k)
  assert.strictEqual(nw.futureCommitmentsByCurr.JPY, 15000);
  assert.strictEqual(nw.projectedNetWorthByCurr.JPY, 275000);
});

test('31. Cenário obrigatório (Seção 8): aporte ¥20.000 de conta ¥100.000 para investimento ¥50.000 mantém patrimônio ¥150.000', () => {
  const ref = new Date('2026-12-12T10:00:00');
  const finBefore = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Banco', currency: 'JPY', balance: 100000 }],
    investments: [{ id: 'i1', name: 'NISA', currency: 'JPY', currentValue: 50000, amount: 50000, investedCapital: 50000 }],
    transactions: []
  };
  const nwBefore = calc.computeNetWorthSummary(finBefore, 'JPY', ref);
  assert.strictEqual(nwBefore.netWorthByCurr.JPY, 150000);

  // Após aporte de ¥20.000: conta debitada em ¥20.000 e investimento creditado em ¥20.000
  const finAfter = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Banco', currency: 'JPY', balance: 100000 }],
    investments: [{ id: 'i1', name: 'NISA', currency: 'JPY', currentValue: 70000, amount: 70000, investedCapital: 70000 }],
    transactions: [{ id: 't_ap', type: 'expense', date: '2026-12-12', desc: 'Aporte: NISA', amount: 20000, category: 'Investimentos', currency: 'JPY', accountId: 'a1', invEventId: 'iev_1' }]
  };
  const nwAfter = calc.computeNetWorthSummary(finAfter, 'JPY', ref);
  assert.strictEqual(nwAfter.currentAccountsByCurr.JPY, 80000);
  assert.strictEqual(nwAfter.investmentsByCurr.JPY, 70000);
  assert.strictEqual(nwAfter.netWorthByCurr.JPY, 150000);
});

test('32. Investimento arquivado preserva histórico, eventos e rentabilidade sem dupla contagem de rendimento reinvestido', () => {
  const fin = {
    baseCurrency: 'JPY',
    investments: [{
      id: 'i_arch', name: 'CDB Antigo', currency: 'JPY', archived: true,
      investedCapital: 100000, currentValue: 112000, amount: 112000, redeemedCapital: 0, yieldsReceived: 12000
    }],
    investmentEvents: [{ id: 'ev1', investmentId: 'i_arch', kind: 'rendimento', amount: 12000, date: '2026-12-01' }]
  };
  const port = calc.computeInvestmentPortfolioSummary(fin, 'JPY', new Date('2026-12-12T10:00:00'));
  assert.strictEqual(port.assets[0].archived, true);
  assert.strictEqual(port.assets[0].yieldsReceived, 12000);
  assert.strictEqual(port.assets[0].priceVariation, 0); // 112k - 100k - 12k = 0
  assert.strictEqual(Math.round(port.assets[0].profitabilityPct), 12); // não 24%
});

test('33. Rendimento recebido vs Rendimento reinvestido (sem dupla contagem patrimonial)', () => {
  const ref = new Date('2026-12-12T10:00:00');
  // Cenário A: Rendimento recebido em conta (¥100k inv + ¥5k rendimento na conta = ¥105k)
  const finRec = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Conta', currency: 'JPY', balance: 0 }],
    investments: [{
      id: 'i1', name: 'FII', currency: 'JPY',
      currentValue: 100000, amount: 100000, investedCapital: 100000,
      yieldsReceived: 5000, yieldsDistributed: 5000, yieldsReinvested: 0
    }],
    investmentEvents: [{ id: 'ev1', investmentId: 'i1', kind: 'rendimento_recebido', amount: 5000, date: '2026-12-12' }],
    transactions: [{ id: 'tx1', type: 'income', date: '2026-12-12', desc: 'Rendimento recebido: FII', amount: 5000, currency: 'JPY', accountId: 'a1', invEventId: 'ev1' }]
  };
  const portRec = calc.computeInvestmentPortfolioSummary(finRec, 'JPY', ref);
  const nwRec = calc.computeNetWorthSummary(finRec, 'JPY', ref);
  assert.strictEqual(portRec.assets[0].currentValue, 100000);
  assert.strictEqual(portRec.assets[0].yieldsDistributed, 5000);
  assert.strictEqual(portRec.assets[0].yieldsReinvested, 0);
  assert.strictEqual(portRec.assets[0].priceVariation, 0);
  assert.strictEqual(portRec.assets[0].totalReturn, 5000);
  assert.strictEqual(nwRec.currentAccountsByCurr.JPY, 5000);
  assert.strictEqual(nwRec.investmentsByCurr.JPY, 100000);
  assert.strictEqual(nwRec.netWorthByCurr.JPY, 105000);

  // Cenário B: Rendimento reinvestido no ativo (inv sobe para ¥105k, conta = 0, patrimônio = ¥105k)
  const finReinv = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Conta', currency: 'JPY', balance: 0 }],
    investments: [{
      id: 'i1', name: 'CDB', currency: 'JPY',
      currentValue: 105000, amount: 105000, investedCapital: 100000,
      yieldsReceived: 5000, yieldsDistributed: 0, yieldsReinvested: 5000
    }],
    investmentEvents: [{ id: 'ev2', investmentId: 'i1', kind: 'rendimento_reinvestido', amount: 5000, date: '2026-12-12' }],
    transactions: []
  };
  const portReinv = calc.computeInvestmentPortfolioSummary(finReinv, 'JPY', ref);
  const nwReinv = calc.computeNetWorthSummary(finReinv, 'JPY', ref);
  assert.strictEqual(portReinv.assets[0].currentValue, 105000);
  assert.strictEqual(portReinv.assets[0].yieldsReinvested, 5000);
  assert.strictEqual(portReinv.assets[0].priceVariation, 0);
  assert.strictEqual(portReinv.assets[0].totalReturn, 5000);
  assert.strictEqual(nwReinv.currentAccountsByCurr.JPY, 0);
  assert.strictEqual(nwReinv.investmentsByCurr.JPY, 105000);
  assert.strictEqual(nwReinv.netWorthByCurr.JPY, 105000);
});

test('34. computeInvestmentEventAmounts: Aporte + tarifa, Resgate - tarifa e Rendimento recebido - tarifa', () => {
  // Aporte ¥10.000 + tarifa ¥300 (mesma moeda)
  const ap = calc.computeInvestmentEventAmounts({ kind: 'aporte', amount: 10000, fxRate: 1, feeAmount: 300, isCrossCurr: false, sourceCurrency: 'JPY' });
  assert.strictEqual(ap.invDelta, 10000);
  assert.strictEqual(ap.grossAccount, 10000);
  assert.strictEqual(ap.fee, 300);
  assert.strictEqual(ap.netAccount, 10300);

  // Resgate bruto ¥10.000 - tarifa ¥300 (mesma moeda) -> conta recebe ¥9.700, investimento reduz ¥10.000
  const res = calc.computeInvestmentEventAmounts({ kind: 'resgate', amount: 10000, fxRate: 1, feeAmount: 300, isCrossCurr: false, sourceCurrency: 'JPY' });
  assert.strictEqual(res.invDelta, -10000);
  assert.strictEqual(res.grossAccount, 10000);
  assert.strictEqual(res.fee, 300);
  assert.strictEqual(res.netAccount, 9700);

  // Rendimento recebido ¥5.000 - tarifa ¥150 -> conta recebe ¥4.850, investimento não muda
  const rend = calc.computeInvestmentEventAmounts({ kind: 'rendimento_recebido', amount: 5000, fxRate: 1, feeAmount: 150, isCrossCurr: false, sourceCurrency: 'JPY' });
  assert.strictEqual(rend.invDelta, 0);
  assert.strictEqual(rend.netAccount, 4850);
});

test('35. Câmbio JPY/BRL com arredondamento por moeda, taxa > 0 obrigatória e líquido correto', () => {
  // 1 JPY = 0.035 BRL -> Resgate de 350 BRL = 10.000 JPY bruto - 250 JPY tarifa = 9.750 JPY líquido
  const fxRes = calc.computeInvestmentEventAmounts({
    kind: 'resgate', amount: 350, fxRate: 0.035, feeAmount: 250, isCrossCurr: true, sourceCurrency: 'JPY'
  });
  assert.strictEqual(fxRes.grossAccount, 10000);
  assert.strictEqual(fxRes.netAccount, 9750);

  // Aporte de 350.50 BRL com 1 JPY = 0.035 BRL -> 10014 JPY + 200 JPY tarifa = 10214 JPY
  const fxAp = calc.computeInvestmentEventAmounts({
    kind: 'aporte', amount: 350.5, fxRate: 0.035, feeAmount: 200, isCrossCurr: true, sourceCurrency: 'JPY'
  });
  assert.strictEqual(fxAp.grossAccount, 10014);
  assert.strictEqual(fxAp.netAccount, 10214);

  // Taxa <= 0 entre moedas distintas deve lançar erro
  assert.throws(() => calc.computeInvestmentEventAmounts({
    kind: 'aporte', amount: 100, fxRate: 0, feeAmount: 0, isCrossCurr: true, sourceCurrency: 'JPY'
  }));
});

test('36. Compatibilidade com investimentos legados (sem yieldsDistributed/yieldsReinvested)', () => {
  const finLegacy = {
    baseCurrency: 'JPY',
    investments: [{ id: 'i_old', name: 'Legado 3.2', currency: 'JPY', amount: 120000, investedCapital: 100000, yieldsReceived: 5000 }],
    investmentEvents: [{ id: 'ev_old', investmentId: 'i_old', kind: 'rendimento', amount: 5000, date: '2026-06-01' }]
  };
  const port = calc.computeInvestmentPortfolioSummary(finLegacy, 'JPY', new Date('2026-12-12T10:00:00'));
  assert.strictEqual(port.assets[0].currentValue, 120000);
  assert.strictEqual(port.assets[0].yieldsReinvested, 5000);
  assert.strictEqual(port.assets[0].priceVariation, 15000);
  assert.strictEqual(port.assets[0].totalReturn, 20000);
});

test('37. Separação de receitas efetivas, despesas de consumo, tarifas financeiras e rendimentos (JPY e BRL)', () => {
  const ref = new Date('2026-12-12T10:00:00');
  const fin = {
    baseCurrency: 'JPY',
    accounts: [
      { id: 'a_jpy', name: 'Banco JPY', currency: 'JPY', balance: 100000 },
      { id: 'a_brl', name: 'Banco BRL', currency: 'BRL', balance: 5000 }
    ],
    investments: [
      { id: 'i_jpy', name: 'NISA', currency: 'JPY', currentValue: 50000, investedCapital: 50000 },
      { id: 'i_brl', name: 'Tesouro', currency: 'BRL', currentValue: 2000, investedCapital: 2000 }
    ],
    investmentEvents: [
      { id: 'ev_ap_jpy', investmentId: 'i_jpy', kind: 'aporte', amount: 20000, date: '2026-12-12' },
      { id: 'ev_res_brl', investmentId: 'i_brl', kind: 'resgate', amount: 1000, date: '2026-12-12' },
      { id: 'ev_rend_jpy', investmentId: 'i_jpy', kind: 'rendimento_recebido', amount: 3000, date: '2026-12-12' }
    ],
    transactions: [
      { id: 't_sal', type: 'income', date: '2026-12-05', desc: 'Bônus', amount: 40000, currency: 'JPY', accountId: 'a_jpy' },
      { id: 't_cons', type: 'expense', date: '2026-12-06', desc: 'Mercado', amount: 8000, currency: 'JPY', accountId: 'a_jpy', category: 'Alimentação' },
      { id: 't_ap', type: 'investment_contribution', date: '2026-12-12', desc: 'Aporte: NISA', amount: 20000, currency: 'JPY', accountId: 'a_jpy', invEventId: 'ev_ap_jpy' },
      { id: 't_fee_jpy', type: 'financial_fee', date: '2026-12-12', desc: 'Tarifa aporte', amount: 300, currency: 'JPY', accountId: 'a_jpy', category: 'Tarifas Financeiras', invEventId: 'ev_ap_jpy' },
      { id: 't_res_brl', type: 'investment_redemption', date: '2026-12-12', desc: 'Resgate: Tesouro', amount: 1000, currency: 'BRL', accountId: 'a_brl', invEventId: 'ev_res_brl' },
      { id: 't_fee_brl', type: 'financial_fee', date: '2026-12-12', desc: 'Tarifa resgate', amount: 25, currency: 'BRL', accountId: 'a_brl', category: 'Tarifas Financeiras', invEventId: 'ev_res_brl' },
      { id: 't_rend', type: 'investment_yield', date: '2026-12-12', desc: 'Rendimento recebido: NISA', amount: 3000, currency: 'JPY', accountId: 'a_jpy', invEventId: 'ev_rend_jpy' }
    ]
  };

  const res = calc.computeFinancialResultSummary(fin, [], [], [], 'JPY', ref);
  // 1. Aporte não entra como despesa de consumo
  assert.strictEqual(res.consumptionExpenseByCurr.JPY, 8000);
  // 2. Resgate de capital não entra como receita efetiva
  assert.strictEqual(res.effectiveIncomeByCurr.JPY, 40000);
  assert.strictEqual(res.effectiveIncomeByCurr.BRL || 0, 0);
  // 3. Rendimento recebido aparece separado
  assert.strictEqual(res.yieldsReceivedByCurr.JPY, 3000);
  // 4. Tarifas financeiras entram como despesas financeiras (JPY e BRL separados)
  assert.strictEqual(res.financialFeesByCurr.JPY, 300);
  assert.strictEqual(res.financialFeesByCurr.BRL, 25);
  assert.strictEqual(res.totalExpensesByCurr.JPY, 8300);
  assert.strictEqual(res.totalExpensesByCurr.BRL, 25);

  // 5 & 6. Saldo das contas atualizado corretamente e patrimônio sem duplicação
  const bals = calc.computeAccountBalances(fin, 'JPY', ref);
  assert.strictEqual(bals.perAccount.a_jpy.current, 100000 + 40000 - 8000 - 20000 - 300 + 3000); // 114700
  assert.strictEqual(bals.perAccount.a_brl.current, 5000 + 1000 - 25); // 5975
  const nw = calc.computeNetWorthSummary(fin, 'JPY', ref);
  assert.strictEqual(nw.netWorthByCurr.JPY, 114700 + 50000); // 164700
  assert.strictEqual(nw.netWorthByCurr.BRL, 5975 + 2000); // 7975
});

test('38. Compatibilidade com relatórios antigos (transações legadas com invEventId)', () => {
  const ref = new Date('2026-12-12T10:00:00');
  const finLegacy = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Conta', currency: 'JPY', balance: 100000 }],
    investments: [{ id: 'i1', name: 'CDB', currency: 'JPY', currentValue: 50000, investedCapital: 50000 }],
    investmentEvents: [
      { id: 'ev_old_ap', investmentId: 'i1', kind: 'aporte', amount: 15000, date: '2026-12-02' },
      { id: 'ev_old_res', investmentId: 'i1', kind: 'resgate', amount: 5000, date: '2026-12-03' },
      { id: 'ev_old_rend', investmentId: 'i1', kind: 'rendimento_recebido', amount: 1200, date: '2026-12-04' }
    ],
    transactions: [
      { id: 'tx_old_ap', type: 'expense', date: '2026-12-02', desc: 'Aporte: CDB', amount: 15000, currency: 'JPY', accountId: 'a1', invEventId: 'ev_old_ap' },
      { id: 'tx_old_res', type: 'income', date: '2026-12-03', desc: 'Resgate: CDB', amount: 5000, currency: 'JPY', accountId: 'a1', invEventId: 'ev_old_res' },
      { id: 'tx_old_rend', type: 'income', date: '2026-12-04', desc: 'Rendimento recebido: CDB', amount: 1200, currency: 'JPY', accountId: 'a1', invEventId: 'ev_old_rend' },
      { id: 'tx_real_exp', type: 'expense', date: '2026-12-05', desc: 'Aluguel', amount: 50000, currency: 'JPY', accountId: 'a1', category: 'Moradia' }
    ]
  };
  const res = calc.computeFinancialResultSummary(finLegacy, [], [], [], 'JPY', ref);
  assert.strictEqual(res.consumptionExpenseByCurr.JPY, 50000);
  assert.strictEqual(res.effectiveIncomeByCurr.JPY || 0, 0);
  assert.strictEqual(res.contributionsByCurr.JPY, 15000);
  assert.strictEqual(res.redemptionsByCurr.JPY, 5000);
  assert.strictEqual(res.yieldsReceivedByCurr.JPY, 1200);
});

test('39. Retirada externa (¥10.000 bruto, ¥300 tarifa, ¥9.700 líquido): relatórios, tarifas e patrimônio sem dupla contagem', () => {
  const ref = new Date('2026-12-12T10:00:00');
  // Caso A: Com transações externas (accountId: null) + invEventId comum
  const finExtTx = {
    baseCurrency: 'JPY',
    accounts: [{ id: 'a1', name: 'Conta Banco', currency: 'JPY', balance: 50000 }],
    investments: [{ id: 'i1', name: 'Fundo', currency: 'JPY', currentValue: 30000, investedCapital: 40000, redeemedCapital: 10000 }],
    investmentEvents: [{
      id: 'ev_ext_1', investmentId: 'i1', kind: 'resgate', destinationType: 'external', externalDestination: 'Corretora fora',
      amount: 10000, grossAmount: 10000, feeAmount: 300, netAmount: 9700, sourceAmount: 9700, targetAmount: 10000,
      currency: 'JPY', sourceCurrency: 'JPY', targetCurrency: 'JPY', fxRate: 1, date: '2026-12-12'
    }],
    transactions: [
      { id: 'tx_ext_r', type: 'investment_redemption', destinationType: 'external', date: '2026-12-12', desc: 'Retirada externa: Fundo', amount: 10000, grossAmount: 10000, feeAmount: 300, netAmount: 9700, currency: 'JPY', accountId: null, invEventId: 'ev_ext_1' },
      { id: 'tx_ext_f', type: 'financial_fee', destinationType: 'external', date: '2026-12-12', desc: 'Tarifa (Retirada externa): Fundo', amount: 300, category: 'Tarifas Financeiras', currency: 'JPY', accountId: null, invEventId: 'ev_ext_1' }
    ]
  };
  const resTx = calc.computeFinancialResultSummary(finExtTx, [], [], [], 'JPY', ref);
  assert.strictEqual(resTx.effectiveIncomeByCurr.JPY || 0, 0);
  assert.strictEqual(resTx.redemptionsByCurr.JPY, 10000);
  assert.strictEqual(resTx.externalRedemptionsByCurr.JPY, 10000);
  assert.strictEqual(resTx.financialFeesByCurr.JPY, 300);
  assert.strictEqual(resTx.totalExpensesByCurr.JPY, 300);

  const bals = calc.computeAccountBalances(finExtTx, 'JPY', ref);
  assert.strictEqual(bals.perAccount.a1.current, 50000); // Nenhuma conta alterada

  const nw = calc.computeNetWorthSummary(finExtTx, 'JPY', ref);
  assert.strictEqual(nw.netWorthByCurr.JPY, 80000); // 50k + 30k = 80k (redução exata de 10k, sem descontar 300 duas vezes)

  // Caso B: Evento externo legado sem transação correspondente não duplica e aparece nos relatórios
  const finExtLegacy = { ...finExtTx, transactions: [] };
  const resLeg = calc.computeFinancialResultSummary(finExtLegacy, [], [], [], 'JPY', ref);
  assert.strictEqual(resLeg.redemptionsByCurr.JPY, 10000);
  assert.strictEqual(resLeg.externalRedemptionsByCurr.JPY, 10000);
  assert.strictEqual(resLeg.financialFeesByCurr.JPY, 300);
  assert.strictEqual(resLeg.totalExpensesByCurr.JPY, 300);
});


test('40. Parcelamento monetário distribui resíduos e preserva o total na menor unidade da moeda', () => {
  const brl = calc.splitMoneyIntoInstallments(100, 3, 'BRL');
  assert.deepStrictEqual(brl, [33.34, 33.33, 33.33]);
  assert.strictEqual(Number(brl.reduce((sum, value) => sum + value, 0).toFixed(2)), 100);

  const usd = calc.splitMoneyIntoInstallments(10, 6, 'USD');
  assert.deepStrictEqual(usd, [1.67, 1.67, 1.67, 1.67, 1.66, 1.66]);
  assert.strictEqual(Number(usd.reduce((sum, value) => sum + value, 0).toFixed(2)), 10);

  const jpy = calc.splitMoneyIntoInstallments(10000, 3, 'JPY');
  assert.deepStrictEqual(jpy, [3334, 3333, 3333]);
  assert.strictEqual(jpy.reduce((sum, value) => sum + value, 0), 10000);
});

test('41. Parcelamento monetário rejeita entradas não finitas, não positivas ou fora do limite', () => {
  for (const value of [0, -1, NaN, Infinity, -Infinity]) {
    assert.throws(() => calc.splitMoneyIntoInstallments(value, 2, 'BRL'), RangeError);
  }
  for (const count of [0, -1, 1.5, 49, NaN, Infinity]) {
    assert.throws(() => calc.splitMoneyIntoInstallments(10, count, 'BRL'), RangeError);
  }
});


test('42. Parcelamento monetário não cria parcelas de valor zero', () => {
  assert.throws(() => calc.splitMoneyIntoInstallments(0.01, 2, 'BRL'), RangeError);
  assert.throws(() => calc.splitMoneyIntoInstallments(1, 2, 'JPY'), RangeError);
  assert.deepStrictEqual(calc.splitMoneyIntoInstallments(0.02, 2, 'BRL'), [0.01, 0.01]);
});


test('43. Conversão para unidades mínimas evita deriva binária em arredondamentos decimais', () => {
  assert.deepStrictEqual(calc.splitMoneyIntoInstallments(1.005, 1, 'BRL'), [1.01]);
  assert.deepStrictEqual(calc.splitMoneyIntoInstallments(2.675, 1, 'BRL'), [2.68]);
  assert.deepStrictEqual(calc.splitMoneyIntoInstallments(100.005, 1, 'BRL'), [100.01]);
  assert.deepStrictEqual(calc.splitMoneyIntoInstallments(1.5, 1, 'JPY'), [2]);
});
