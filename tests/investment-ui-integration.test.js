const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const financeSource = fs.readFileSync(path.join(__dirname, '..', 'financas.js'), 'utf8');
const start = financeSource.indexOf('function renderFinInvestments()');
const end = financeSource.indexOf("document.getElementById('btn-open-add-investment')", start);
assert.notEqual(start, -1, 'investment renderer not found');
assert.notEqual(end, -1, 'investment renderer boundary not found');
const renderer = financeSource.slice(start, end);

test('investment renderer consumes calculated portfolio positions, not legacy currentValue helpers', () => {
  assert.match(renderer, /computeInvestmentPortfolioSummary\(fin, baseCurr, new Date\(\)\)/);
  assert.match(renderer, /const displayInvs = port\.assets/);
  assert.equal(renderer.includes('getInvestmentCurrentValue('), false);
});

test('market assets display ticker, quantity, average cost and quote provenance', () => {
  for (const snippet of ['inv.ticker', 'inv.exchange', 'marketPosition.quantity', 'marketPosition.averageCost', 'marketPosition.quotePrice', 'quoteObservedAt']) {
    assert.ok(renderer.includes(snippet), 'Missing market display field: ' + snippet);
  }
});

test('unpriced market assets are visibly marked and not shown with a fabricated zero quote', () => {
  assert.match(renderer, /inv\.currentValue === null \? '—'/);
  assert.match(renderer, /sem cotação válida ou com cotação desatualizada/);
});

test('manual investments retain manual deposits and valuation actions only in manual mode', () => {
  assert.match(renderer, /inv\.archived \|\| inv\.valuationMode === 'market' \? ''/);
  assert.match(renderer, /inv\.valuationMode === 'market' \? '' : .*data-open-inv-val/);
});
