// Testes de vínculo criptográfico entre ciphertext e identidade/revisão do registro.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { File } = require('buffer');
const { webcrypto } = require('crypto');

const context = vm.createContext({
  Blob, File, crypto: webcrypto, ArrayBuffer, DataView,
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
  Int32Array, Uint32Array, Float32Array, Float64Array,
  ...(typeof BigInt64Array !== 'undefined' ? { BigInt64Array } : {}),
  ...(typeof BigUint64Array !== 'undefined' ? { BigUint64Array } : {}),
  TextEncoder, TextDecoder, WeakSet, Set, Object, Array, Number, String,
  RegExp, Error, Math, JSON,
  btoa: value => Buffer.from(value, 'binary').toString('base64'),
  atob: value => Buffer.from(value, 'base64').toString('binary')
});
context.window = context;
vm.runInContext(fs.readFileSync(path.join(__dirname, 'vault_codec.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'vault.js'), 'utf8'), context);
const vault = context.MeuHubVault;

async function run() {
  const passphrase = 'frase-senha exclusiva para teste de registros';
  const record = {
    id: 'doc-001',
    title: 'Documento fictício',
    pages: [new Blob([new Uint8Array([0, 7, 19, 255])], { type: 'image/png' })]
  };
  const bound = { store: 'docs', id: 'doc-001', revision: 4 };
  const envelope = await vault.sealStructuredRecord(record, passphrase, '3.8', bound);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(envelope.context)), bound);

  const opened = await vault.openStructuredRecord(envelope, passphrase, bound);
  assert.strictEqual(opened.value.id, record.id);
  assert.strictEqual(opened.value.pages[0].type, 'image/png');
  assert.deepStrictEqual(
    Array.from(new Uint8Array(await opened.value.pages[0].arrayBuffer())),
    [0, 7, 19, 255]
  );
  console.log('PASS: registro e Blob são autenticados com store, ID e revisão.');

  await assert.rejects(
    () => vault.openStructuredRecord(envelope, passphrase, { store: 'payslips', id: 'doc-001', revision: 4 }),
    /não pertence ao contexto esperado/
  );
  await assert.rejects(
    () => vault.openStructuredRecord(envelope, passphrase, { store: 'docs', id: 'doc-002', revision: 4 }),
    /não pertence ao contexto esperado/
  );
  await assert.rejects(
    () => vault.openStructuredRecord(envelope, passphrase, { store: 'docs', id: 'doc-001', revision: 5 }),
    /não pertence ao contexto esperado/
  );
  console.log('PASS: troca de store, ID ou revisão é rejeitada.');

  const altered = { ...envelope, context: { ...envelope.context, revision: 5 } };
  await assert.rejects(
    () => vault.openStructuredRecord(altered, passphrase, bound),
    /não pertence ao contexto esperado/
  );
  await assert.rejects(
    () => vault.openStructuredRecord(envelope, 'frase-senha errada e longa o bastante', bound),
    /autenticar o registro/
  );
  console.log('PASS: contexto adulterado e frase-senha incorreta são rejeitados.');

  for (const invalid of [
    null,
    {},
    { store: 'Docs', id: 'x', revision: 1 },
    { store: 'docs', id: '', revision: 1 },
    { store: 'docs', id: 'x', revision: 0 },
    { store: 'docs', id: 'x', revision: 1.5 },
    { store: 'docs', id: 'x'.repeat(257), revision: 1 }
  ]) {
    await assert.rejects(() => vault.sealStructuredRecord({}, passphrase, '3.8', invalid), /Contexto autenticado/);
  }
  console.log('PASS: contextos malformados são rejeitados antes da gravação.');
  console.log('TOTAL: vínculo criptográfico de registro validado; IndexedDB ainda não integrado.');
}

run().catch(error => { console.error(error); process.exit(1); });
