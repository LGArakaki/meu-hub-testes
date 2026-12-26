// Testes isolados dos primitives do cofre local. Não acessam armazenamento real.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { webcrypto } = require('crypto');

const context = vm.createContext({
  crypto: webcrypto,
  btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
  atob: (value) => Buffer.from(value, 'base64').toString('binary'),
  TextEncoder,
  TextDecoder,
  Uint8Array,
  String,
  Number,
  JSON,
  Object,
  Array,
  Error,
  RegExp,
  Math,
  globalThis: {}
});
context.window = context;
vm.runInContext(fs.readFileSync(require('path').join(__dirname, 'vault.js'), 'utf8'), context);
const vault = context.MeuHubVault;

async function run() {
  const phrase = 'uma frase-senha longa e exclusiva';
  const sample = {
    companies: [{ id: 'company-test', name: 'Empresa fictícia' }],
    records: [{ id: 'record-test', hours: 8 }],
    documents: [{ id: 'doc-test', mime: 'image/png', bytes: [1, 2, 3, 4] }]
  };
  const envelope = await vault.seal(sample, phrase, '3.8');
  assert.strictEqual(envelope.format, 'MHBV');
  assert.strictEqual(envelope.version, 1);
  assert.strictEqual(envelope.algorithm, 'AES-256-GCM');
  assert.strictEqual(envelope.kdf, 'PBKDF2-SHA-256');
  assert.strictEqual(envelope.iterations, 310000);
  const opened = await vault.open(envelope, phrase);
  assert.strictEqual(opened.schema, '3.8');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(opened.value)), sample);
  console.log('PASS: V1 round-trip mantém estrutura e schema.');

  const second = await vault.seal(sample, phrase, '3.8');
  assert.notStrictEqual(envelope.salt, second.salt, 'salt deve ser novo por cofre');
  assert.notStrictEqual(envelope.iv, second.iv, 'IV deve ser novo por operação');
  assert.notStrictEqual(envelope.ciphertext, second.ciphertext, 'ciphertext deve variar com salt/IV');
  console.log('PASS: salt e IV aleatórios são renovados.');

  await assert.rejects(() => vault.open(envelope, 'frase-senha incorreta e longa'), /autenticar o cofre/);
  console.log('PASS: frase-senha incorreta é rejeitada.');

  const unicodeEnvelope = await vault.seal(sample, 'frase Café muito longa e única', '3.8');
  const unicodeOpened = await vault.open(unicodeEnvelope, 'frase Cafe\u0301 muito longa e única');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(unicodeOpened.value)), sample);
  console.log('PASS: normalização Unicode da frase-senha é consistente.');

  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(() => vault.open(tampered, phrase), /autenticar o cofre/);
  const alteredHeader = { ...envelope, schema: 39 };
  await assert.rejects(() => vault.open(alteredHeader, phrase), /autenticar o cofre/);
  console.log('PASS: adulteração de ciphertext e metadados autenticados é rejeitada.');

  await assert.rejects(() => vault.open({ ...envelope, iterations: 1 }, phrase), /incompatível ou inválido/);
  await assert.rejects(() => vault.open({ ...envelope, iv: 'AA==' }, phrase), /Envelope criptográfico inválido/);
  await assert.rejects(() => vault.seal(sample, 'curta', 38), /entre 12 e 1024/);
  console.log('PASS: parâmetros, envelope e frase-senha inválidos são rejeitados.');
  console.log('TOTAL: primitives do cofre validados; integração/migração permanecem desativadas.');
}

run().catch((error) => { console.error(error); process.exit(1); });
