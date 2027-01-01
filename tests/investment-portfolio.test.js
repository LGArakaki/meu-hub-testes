const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getInvestmentValuationMode,
  validateMarketInvestmentOperation,
  computeMarketInvestmentPosition,
  getLatestInvestmentQuote,
  isSupportedCurrencyCode,
  getInvestmentValuationSnapshot,
  computeInvestmentPortfolioSummary,
  computeNetWorthSummary,
  validateInvestmentCorporateAction,
  previewInvestmentCorporateAction,
  replayMarketInvestmentHistory
} = require('../calculations.js');

const asset = {
  id: 'asset-1',
  valuationMode: 'market',
  currency: 'BRL',
  quoteCurrency: 'BRL',
  costBasisComplete: true
};

function operation(id, side, quantity, unitPrice, extra = {}) {
  return {
    id,
    investmentId: asset.id,
    side,
    tradeDate: '2026-01-15',
    quantity,
    unitPrice,
    fees: 0,
    taxes: 0,
    currency: 'BRL',
    ...extra
  };
}

test('ativos legados permanecem no modo manual por padrão', () => {
  assert.equal(getInvestmentValuationMode({ id: 'legacy', currentValue: 1200 }), 'manual');
  assert.equal(getInvestmentValuationMode({ id: 'market', valuationMode: 'market' }), 'market');
});

test('valida compra e rejeita moeda incompatível, data impossível e custo negativo', () => {
  assert.equal(validateMarketInvestmentOperation(operation('b1', 'buy', 2, 10), asset).ok, true);
  assert.equal(validateMarketInvestmentOperation(operation('b2', 'buy', 2, 10, { currency: 'JPY' }), asset).ok, false);
  assert.equal(validateMarketInvestmentOperation(operation('b3', 'buy', 2, 10, { tradeDate: '2026-02-30' }), asset).ok, false);
  assert.equal(validateMarketInvestmentOperation(operation('b4', 'buy', 2, 10, { fees: -1 }), asset).ok, false);
});

test('rejeita operação pendente e venda com custos acima do bruto', () => {
  assert.equal(validateMarketInvestmentOperation(operation('pending', 'buy', 2, 10, { status: 'pending' }), asset).ok, false);
  assert.equal(validateMarketInvestmentOperation(operation('fees', 'sell', 2, 10, { fees: 25 }), asset, 2).ok, false);
});

test('calcula custo médio ponderado e resultado realizado sem perder tarifas', () => {
  const ops = [
    operation('buy-1', 'buy', 10, 10, { fees: 1 }),
    operation('buy-2', 'buy', 5, 20, { fees: 1, tradeDate: '2026-01-16' }),
    operation('sell-1', 'sell', 5, 18, { fees: 2, tradeDate: '2026-01-17' })
  ];
  const result = computeMarketInvestmentPosition(asset, ops, {
    price: 19,
    currency: 'BRL',
    source: 'fixture',
    observedAt: '2026-01-17T15:00:00Z',
    fetchedAt: '2026-01-17T15:01:00Z',
    status: 'available'
  });

  assert.equal(result.quantity, 10);
  assert.ok(Math.abs(result.costBasis - (202 * 10 / 15)) < 1e-8);
  assert.ok(Math.abs(result.averageCost - (202 / 15)) < 1e-8);
  assert.ok(Math.abs(result.realizedGain - (88 - (202 / 15) * 5)) < 1e-8);
  assert.equal(result.marketValue, 190);
  assert.equal(result.invalidOperations.length, 0);
  assert.equal(result.quoteSource, 'fixture');
});

test('venda acima da posição é rejeitada e não reduz a quantidade abaixo de zero', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 3, 10),
    operation('sell-1', 'sell', 4, 12, { tradeDate: '2026-01-16' })
  ]);
  assert.equal(result.quantity, 3);
  assert.equal(result.invalidOperations.length, 1);
  assert.match(result.invalidOperations[0].reason, /excede a quantidade/);
});

test('histórico com operação inválida não gera posição ou rentabilidade confiável', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 3, 10),
    operation('sell-invalid', 'sell', 4, 12, { tradeDate: '2026-01-16' })
  ], { price: 15, currency: 'BRL', source: 'fixture' });

  assert.equal(result.positionIntegrity, false);
  assert.equal(result.costBasisComplete, false);
  assert.equal(result.marketValue, null);
  assert.equal(result.quotePrice, null);
  assert.equal(result.averageCost, null);
  assert.equal(result.unrealizedGain, null);
  assert.equal(result.totalGain, null);
  assert.equal(result.profitabilityPct, null);
  assert.equal(result.invalidOperations.length, 1);
});

test('cotação de moeda diferente não gera valor de mercado', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10)
  ], { price: 12, currency: 'JPY', source: 'fixture' });
  assert.equal(result.marketValue, null);
  assert.equal(result.quoteStatus, 'unavailable');
});


test('seleciona a cotação válida mais recente e ignora moeda errada e dados futuros', () => {
  const quotes = [
    { id: 'old', investmentId: asset.id, price: 10, currency: 'BRL', fetchedAt: '2026-01-01T10:00:00Z', source: 'old' },
    { id: 'new', investmentId: asset.id, price: 12, currency: 'BRL', fetchedAt: '2026-01-02T10:00:00Z', source: 'new' },
    { id: 'wrong-currency', investmentId: asset.id, price: 99, currency: 'JPY', fetchedAt: '2026-01-03T10:00:00Z' },
    { id: 'future', investmentId: asset.id, price: 88, currency: 'BRL', fetchedAt: '2026-01-05T10:00:00Z' },
    { id: 'failed', investmentId: asset.id, price: 77, currency: 'BRL', status: 'error', fetchedAt: '2026-01-04T10:00:00Z' },
    { id: 'invalid-flag', investmentId: asset.id, price: 66, currency: 'BRL', isValid: false, fetchedAt: '2026-01-03T12:00:00Z' },
    { id: 'pending', investmentId: asset.id, price: 55, currency: 'BRL', status: 'pending', fetchedAt: '2026-01-03T11:00:00Z' }
  ];
  const selected = getLatestInvestmentQuote({ investmentQuotes: quotes }, asset, new Date('2026-01-04T00:00:00Z'));
  assert.equal(selected.id, 'new');
  assert.equal(selected.price, 12);
});


test('marca cotação como stale quando ultrapassa o prazo informado pela fonte', () => {
  const quote = {
    id: 'expired-quote',
    investmentId: asset.id,
    price: 15,
    currency: 'BRL',
    source: 'fixture',
    observedAt: '2026-01-01T10:00:00Z',
    maxAgeMinutes: 60
  };
  const selected = getLatestInvestmentQuote(
    { investmentQuotes: [quote] },
    asset,
    new Date('2026-01-01T12:00:00Z')
  );
  assert.equal(selected.status, 'stale');

  const position = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10)
  ], selected);
  assert.equal(position.quoteStatus, 'stale');
  assert.equal(position.marketValue, 30);
});

test('marca cotação com prazo de validade inválido como stale', () => {
  const selected = getLatestInvestmentQuote({
    investmentQuotes: [{
      id: 'bad-expiry',
      investmentId: asset.id,
      price: 15,
      currency: 'BRL',
      observedAt: '2026-01-01T10:00:00Z',
      staleAfter: 'data-invalida'
    }]
  }, asset, new Date('2026-01-01T12:00:00Z'));
  assert.equal(selected.status, 'stale');
});

test('marca cotação como stale quando metadados de idade não podem ser validados', () => {
  const invalidAge = getLatestInvestmentQuote({
    investmentQuotes: [{
      id: 'invalid-age',
      investmentId: asset.id,
      price: 15,
      currency: 'BRL',
      observedAt: '2026-01-01T10:00:00Z',
      maxAgeMinutes: -5
    }]
  }, asset, new Date('2026-01-01T10:30:00Z'));
  assert.equal(invalidAge.status, 'stale');

  const missingObservation = getLatestInvestmentQuote({
    investmentQuotes: [{
      id: 'missing-observation',
      investmentId: asset.id,
      price: 15,
      currency: 'BRL',
      maxAgeMs: 60000
    }]
  }, asset, new Date('2026-01-01T10:30:00Z'));
  assert.equal(missingObservation.status, 'stale');
});

test('rejects unsupported currencies instead of silently converting them to JPY', () => {
  const jpyAsset = { id: 'jpy-asset', valuationMode: 'market', currency: 'JPY', quoteCurrency: 'JPY' };
  const unsupportedOperation = {
    ...operation('gbp-buy', 'buy', 1, 10),
    investmentId: jpyAsset.id,
    currency: 'GBP'
  };
  assert.equal(isSupportedCurrencyCode('GBP'), false);
  assert.equal(validateMarketInvestmentOperation(unsupportedOperation, jpyAsset).ok, false);
  assert.equal(getLatestInvestmentQuote({
    investmentQuotes: [{ id: 'gbp-quote', investmentId: jpyAsset.id, price: 10, currency: 'GBP' }]
  }, jpyAsset), null);
});

test('market valuation uses operations and quote, never the legacy manual currentValue', () => {
  const marketAsset = { ...asset, currentValue: 999999 };
  const finance = {
    investments: [marketAsset],
    investmentOperations: [operation('buy-1', 'buy', 10, 10)],
    investmentQuotes: [{ id: 'q1', investmentId: marketAsset.id, price: 12, currency: 'BRL', source: 'fixture', status: 'available', fetchedAt: '2026-01-15T10:00:00Z' }]
  };
  const valuation = getInvestmentValuationSnapshot(finance, marketAsset, new Date('2026-01-16T00:00:00Z'));
  assert.equal(valuation.currentValue, 120);
  assert.equal(valuation.position.quantity, 10);
  assert.equal(valuation.position.quoteSource, 'fixture');
  const summary = computeInvestmentPortfolioSummary(finance, 'BRL', new Date('2026-01-16T00:00:00Z'));
  assert.equal(summary.assets[0].currentValue, 120);
  assert.equal(summary.assets[0].valuationMode, 'market');
});

test('market net worth groups valuation by quote currency, not legacy currency', () => {
  const usdAsset = { ...asset, id: 'usd-asset', currency: 'JPY', quoteCurrency: 'USD' };
  const finance = {
    baseCurrency: 'JPY', fxRates: [], accounts: [], transactions: [], cards: [], cardPurchases: [], cardInvoicePayments: [],
    investments: [usdAsset],
    investmentOperations: [operation('usd-buy', 'buy', 2, 10, { investmentId: usdAsset.id, currency: 'USD' })],
    investmentQuotes: [{ id: 'usd-quote', investmentId: usdAsset.id, price: 12, currency: 'USD', source: 'fixture', status: 'available', fetchedAt: '2026-01-15T10:00:00Z' }]
  };
  const summary = computeNetWorthSummary(finance, 'JPY', new Date('2026-01-16T00:00:00Z'));
  assert.equal(summary.investmentsByCurr.USD, 24);
  assert.equal(summary.investmentsByCurr.JPY, undefined);
});

test('valida e simula desdobramento sem alterar custo total', () => {
  const position = computeMarketInvestmentPosition(asset, [operation('split-buy', 'buy', 10, 20)]);
  const action = { id: 'split-2x', investmentId: asset.id, type: 'split', effectiveDate: '2026-02-01', factor: 2, status: 'pending' };
  const result = previewInvestmentCorporateAction(action, asset, position);
  assert.equal(validateInvestmentCorporateAction(action, asset).ok, true);
  assert.equal(result.ok, true);
  assert.equal(result.previewOnly, true);
  assert.equal(result.requiresConfirmation, true);
  assert.equal(result.beforeQuantity, 10);
  assert.equal(result.afterQuantity, 20);
  assert.equal(result.costBasisBefore, 200);
  assert.equal(result.costBasisAfter, 200);
  assert.equal(result.averageCostAfter, 10);
  assert.equal(computeMarketInvestmentPosition(asset, [operation('split-buy', 'buy', 10, 20)]).quantity, 10);
});

test('simulação de grupamento preserva custo e expõe fração sem arredondar', () => {
  const position = computeMarketInvestmentPosition(asset, [operation('reverse-buy', 'buy', 15, 10)]);
  const result = previewInvestmentCorporateAction({
    id: 'reverse-2-for-3', investmentId: asset.id, type: 'reverse_split',
    effectiveDate: '2026-02-01', factor: 1 / 3, status: 'pending'
  }, asset, position);
  assert.equal(result.ok, true);
  assert.equal(result.afterQuantity, 5);
  assert.equal(result.costBasisAfter, 150);
  assert.equal(result.averageCostAfter, 30);
  assert.equal(result.fractionalQuantity, 0);
});

test('evento corporativo inválido ou posição inconsistente não pode ser simulado', () => {
  const position = computeMarketInvestmentPosition(asset, [operation('bad-sell', 'sell', 1, 10)]);
  const badDate = previewInvestmentCorporateAction({
    investmentId: asset.id, type: 'split', effectiveDate: '2026-02-30', factor: 2
  }, asset, position);
  const badPosition = previewInvestmentCorporateAction({
    investmentId: asset.id, type: 'split', effectiveDate: '2026-02-01', factor: 2
  }, asset, position);
  assert.equal(badDate.ok, false);
  assert.equal(badPosition.ok, false);
});


test('replay cronológico aplica split confirmado às operações anteriores e preserva custo', () => {
  const result = replayMarketInvestmentHistory(asset, [
    operation('buy-before', 'buy', 10, 20, { tradeDate: '2026-01-10' }),
    operation('buy-after', 'buy', 5, 12, { tradeDate: '2026-02-10' })
  ], [{
    id: 'split-confirmed', investmentId: asset.id, type: 'split',
    effectiveDate: '2026-02-01', factor: 2, status: 'confirmed'
  }]);
  assert.equal(result.ok, true);
  assert.equal(result.position.quantity, 25);
  assert.equal(result.position.costBasis, 260);
  assert.equal(result.position.averageCost, 10.4);
  assert.deepEqual(result.appliedActionIds, ['split-confirmed']);
});


test('replay usa sequence para ordenar operação e split na mesma data', () => {
  const result = replayMarketInvestmentHistory(asset, [
    operation('buy-same-day', 'buy', 10, 20, { tradeDate: '2026-02-01', sequence: 1 }),
    operation('sell-after-split', 'sell', 5, 12, { tradeDate: '2026-02-01', sequence: 3 })
  ], [{
    id: 'split-same-day', investmentId: asset.id, type: 'split',
    effectiveDate: '2026-02-01', sequence: 2, factor: 2, status: 'confirmed'
  }]);
  assert.equal(result.ok, true);
  assert.equal(result.position.quantity, 15);
  assert.equal(result.position.costBasis, 150);
  assert.equal(result.position.realizedGain, 10);
});

test('replay ignora eventos pendentes e anulados sem alterar posição', () => {
  const result = replayMarketInvestmentHistory(asset, [
    operation('buy-before', 'buy', 10, 20, { tradeDate: '2026-01-10' })
  ], [
    { id: 'split-pending', investmentId: asset.id, type: 'split', effectiveDate: '2026-02-01', factor: 2, status: 'pending' },
    { id: 'split-void', investmentId: asset.id, type: 'split', effectiveDate: '2026-03-01', factor: 3, status: 'void' }
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.position.quantity, 10);
  assert.deepEqual(result.appliedActionIds, []);
  assert.deepEqual(result.ignoredPendingActionIds, ['split-pending']);
  assert.deepEqual(result.ignoredVoidedActionIds, ['split-void']);
});

test('replay bloqueia evento inválido e ambiguidade de sequência na mesma data', () => {
  const invalid = replayMarketInvestmentHistory(asset, [
    operation('buy-before', 'buy', 10, 20)
  ], [{ id: 'bad', investmentId: asset.id, type: 'split', effectiveDate: '2026-02-01', factor: 0, status: 'confirmed' }]);
  assert.equal(invalid.ok, false);
  const ambiguous = replayMarketInvestmentHistory(asset, [
    operation('buy-same-day', 'buy', 10, 20, { tradeDate: '2026-02-01' })
  ], [{ id: 'split-same-day', investmentId: asset.id, type: 'split', effectiveDate: '2026-02-01', factor: 2, status: 'confirmed' }]);
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.reason, /mesma data/);
});

test('market asset without valid quote is not counted in net worth using its legacy manual value', () => {
  const marketAsset = { ...asset, currentValue: 999999 };
  const finance = {
    baseCurrency: 'BRL',
    fxRates: [],
    accounts: [],
    transactions: [],
    cards: [],
    cardPurchases: [],
    cardInvoicePayments: [],
    investments: [marketAsset],
    investmentOperations: [operation('buy-1', 'buy', 10, 10)],
    investmentQuotes: []
  };
  const summary = computeNetWorthSummary(finance, 'BRL', new Date('2026-01-16T00:00:00Z'));
  assert.equal(summary.unpricedMarketInvestments, 1);
  assert.equal(summary.investmentsByCurr.BRL, undefined);
});

test('operação anulada e operação de outro ativo não alteram a posição', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10),
    { ...operation('void-1', 'buy', 100, 10), status: 'void' },
    { ...operation('other-asset', 'buy', 100, 10), investmentId: 'asset-2' }
  ]);
  assert.equal(result.quantity, 2);
});
