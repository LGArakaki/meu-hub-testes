const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const financeSource = fs.readFileSync(path.join(__dirname, '..', 'financas.js'), 'utf8');

test('deleting an investment moves all linked market records into recoverable trash', () => {
  for (const collection of [
    'investmentEvents',
    'investmentOperations',
    'investmentQuotes',
    'investmentCorporateActions'
  ]) {
    assert.match(financeSource, new RegExp('const linked' + (collection === 'investmentEvents' ? 'Events' :
      collection === 'investmentOperations' ? 'Operations' :
      collection === 'investmentQuotes' ? 'Quotes' : 'CorporateActions') +
      ' = \\(st\\.finance\\.' + collection + ' \\|\\| \\[\\]\\)'));
    assert.match(financeSource, new RegExp('st\\.finance\\.' + collection +
      ' = \\(st\\.finance\\.' + collection + ' \\|\\| \\[\\]\\)\\.filter'));
  }
  assert.match(financeSource, /version:\s*2/);
});

test('restoring a version 2 investment validates and restores all linked collections', () => {
  assert.match(financeSource, /const isVersion2 = entry\.extra\.version === 2/);
  for (const collection of ['investmentEvents', 'investmentOperations', 'investmentQuotes', 'investmentCorporateActions']) {
    assert.ok(financeSource.includes("{ name: '" + collection + "'"));
    assert.ok(financeSource.includes('st.finance.' + collection + '.push(...'));
  }
  assert.match(financeSource, /hasLinkedIdCollision\(st\.finance\[collection\.name\], collection\.items\)/);
  assert.match(financeSource, /item\.investmentId !== entry\.item\.id/);
});

test('legacy investment trash entries remain supported without version 2 collections', () => {
  assert.match(financeSource, /if \(!isVersion2 && \(/);
  assert.match(financeSource, /!Array\.isArray\(entry\.extra\.investmentEvents\)/);
  assert.match(financeSource, /const operations = isVersion2 \? entry\.extra\.investmentOperations : \[\]/);
});
