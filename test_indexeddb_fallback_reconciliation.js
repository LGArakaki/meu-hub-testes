'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('storage.js', 'utf8');
const start = source.indexOf('function mergePayslipRecordsWithFallback(');
assert.notStrictEqual(start, -1, 'merge helper must exist');
const open = source.indexOf('{', start);
let depth = 0, end = -1;
for (let i = open; i < source.length; i++) {
  if (source[i] === '{') depth++;
  if (source[i] === '}' && --depth === 0) { end = i + 1; break; }
}
assert.ok(end > open, 'merge helper must have a complete body');

const context = {
  memoryPayslipsFallback: [
    { id: 'temporary-1', companyId: 'A', name: 'Temporary copy' },
    { id: 'shared', companyId: 'A', name: 'Latest temporary edit' }
  ]
};
vm.runInNewContext(source.slice(start, end) + '\nthis.merge = mergePayslipRecordsWithFallback;', context);

const merged = context.merge([
  { id: 'persisted-1', companyId: 'A', name: 'Persisted' },
  { id: 'shared', companyId: 'A', name: 'Older persisted value' },
  { id: 'other-company', companyId: 'B', name: 'Other' }
]);

assert.strictEqual(merged.length, 4, 'persisted and temporary records should be combined by ID');
assert.strictEqual(merged.find(x => x.id === 'shared').name, 'Latest temporary edit', 'temporary value should win for duplicate IDs');
assert.strictEqual(merged.find(x => x.id === 'temporary-1').name, 'Temporary copy');
assert.strictEqual(merged.find(x => x.id === 'persisted-1').name, 'Persisted');
assert.strictEqual(merged.find(x => x.id === 'other-company').companyId, 'B');

console.log('Payslip IndexedDB fallback reconciliation tests completed.');
