const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getInvestmentValuationMode,
  validateMarketInvestmentOperation,
  computeMarketInvestmentPosition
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

test('cotação de moeda diferente não gera valor de mercado', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10)
  ], { price: 12, currency: 'JPY', source: 'fixture' });
  assert.equal(result.marketValue, null);
  assert.equal(result.quoteStatus, 'unavailable');
});

test('operação anulada e operação de outro ativo não alteram a posição', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10),
    { ...operation('void-1', 'buy', 100, 10), status: 'void' },
    { ...operation('other-asset', 'buy', 100, 10), investmentId: 'asset-2' }
  ]);
  assert.equal(result.quantity, 2);
});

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

test('cotação de moeda diferente não gera valor de mercado', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10)
  ], { price: 12, currency: 'JPY', source: 'fixture' });
  assert.equal(result.marketValue, null);
  assert.equal(result.quoteStatus, 'unavailable');
});

test('operação anulada e operação de outro ativo não alteram a posição', () => {
  const result = computeMarketInvestmentPosition(asset, [
    operation('buy-1', 'buy', 2, 10),
    { ...operation('void-1', 'buy', 100, 10), status: 'void' },
    { ...operation('other-asset', 'buy', 100, 10), investmentId: 'asset-2' }
  ]);
  assert.equal(result.quantity, 2);
});
