'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const storageCode = fs.readFileSync(path.join(__dirname, 'storage.js'), 'utf8');
const docsCode = fs.readFileSync(path.join(__dirname, 'documentos.js'), 'utf8');
const financeCode = fs.readFileSync(path.join(__dirname, 'financas.js'), 'utf8');

const sandbox = vm.createContext({ String, console, module: { exports: {} } });
vm.runInContext(storageCode, sandbox);
const escaped = vm.runInContext('esc(String.fromCharCode(34, 62, 60) + "img src=x onerror=alert(1)" + String.fromCharCode(62, 38, 39))', sandbox);
assert.strictEqual(escaped, '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&amp;&#39;', 'esc() must encode HTML-sensitive characters');

// Regression guards for dynamic HTML sinks fixed in this security pass.
assert.match(docsCode, /data-open-doc="\\$\\{esc\\(r\\.id\\)\\}"/);
assert.match(docsCode, /data-doc-restore="\\$\\{esc\\(r\\.id\\)\\}"/);
assert.match(docsCode, /data-doc-purge="\\$\\{esc\\(r\\.id\\)\\}"/);
assert.match(docsCode, /data-doc-fav="\\$\\{esc\\(r\\.id\\)\\}"/);
assert.match(docsCode, /<option value="\\$\\{esc\\(c\\.id\\)\\}">\\$\\{esc\\(c\\.name\\)\\}<\\/option>/);
assert.match(financeCode, /data-edit-goal="\\$\\{esc\\(g\\.id\\)\\}"/);
assert.match(financeCode, /data-del-goal="\\$\\{esc\\(g\\.id\\)\\}"/);
assert.match(financeCode, /<option value="\\$\\{esc\\(a\\.id\\)\\}">\\$\\{esc\\(a\\.name\\)\\}<\\/option>/);

console.log('PASS: HTML escaping helper and dynamic-attribute regression guards.');
