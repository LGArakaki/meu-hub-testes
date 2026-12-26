// Testes do envelope autenticado de revisão; sem IndexedDB ou dados do app.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');

const context = vm.createContext({
  crypto: webcrypto,
  btoa: value => Buffer.from(value, 'binary').toString('base64'),
  atob: value => Buffer.from(value, 'base64').toString('binary'),
  TextEncoder, TextDecoder, Uint8Array, String, Number, JSON, Object, Array,
  Error, RegExp, Math
});
context.window = context;
vm.runInContext(fs.readFileSync(path.join(__dirname, 'vault.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'revision_integrity.js'), 'utf8'), context);
const revision = context.MeuHubRevisionIntegrity;

async function run() {
  const passphrase = 'frase-senha exclusiva para revisão autenticada';
  const envelope = await revision.seal(0, passphrase);
  assert.strictEqual(await revision.open(envelope, passphrase), 0);
  console.log('PASS: revisão zero é autenticada e recuperada.');

  const next = await revision.seal(17, passphrase);
  assert.strictEqual(await revision.open(next, passphrase), 17);
  assert(revision.equal(envelope, envelope));
  assert(!revision.equal(envelope, next));
  assert(!revision.equal(envelope, { ...envelope, ciphertext: next.ciphertext }));
  console.log('PASS: comparação estrita distingue envelopes e ciphertexts.');

  const changedCiphertext = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(() => revision.open(changedCiphertext, passphrase));
  await assert.rejects(() => revision.open(envelope, 'outra frase-senha longa e incorreta'));
  console.log('PASS: adulteração criptográfica e frase-senha incorreta são rejeitadas.');

  const changedContext = {
    ...envelope,
    context: { store: 'records', id: 'revision', revision: 1 }
  };
  await assert.rejects(() => revision.open(changedContext, passphrase), /Metadados/);
  await assert.rejects(() => revision.open({ ...envelope, unexpected: true }, passphrase), /Estrutura/);
  assert.strictEqual(revision.equal(envelope, changedContext), false);
  console.log('PASS: contexto incorreto e campos extras são rejeitados.');

  for (const invalid of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, '1', null]) {
    await assert.rejects(() => revision.seal(invalid, passphrase), /Revisão lógica inválida/);
  }
  console.log('PASS: revisões inválidas não são cifradas.');
  console.log('TOTAL: helper de envelope autenticado validado isoladamente; integração IndexedDB pendente.');
}

run().catch(error => { console.error(error); process.exit(1); });
