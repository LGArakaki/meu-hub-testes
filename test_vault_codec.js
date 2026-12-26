// Testes do codec binário isolado. Não acessam dados do aplicativo.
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
const codec = context.MeuHubVaultCodec;
const vault = context.MeuHubVault;

function bytes(buffer) {
  return Array.from(new Uint8Array(buffer));
}

async function run() {
  const blob = new Blob([new Uint8Array([0, 1, 2, 127, 128, 254, 255])], { type: 'application/pdf' });
  const file = new File(['conteúdo japonês 日本語'], 'comprovante.txt', {
    type: 'text/plain', lastModified: 1700000000000
  });
  const source = {
    id: 'documento-ficticio',
    title: 'Relatório de férias — 東京',
    createdAt: new Date('2026-12-26T00:00:00.000Z'),
    pages: [blob, new Blob([], { type: 'image/png' })],
    file,
    raw: new Uint8Array([3, 5, 8, 13]),
    view: new DataView(new Uint8Array([21, 34, 55]).buffer),
    buffer: new Uint8Array([89, 144, 233]).buffer,
    numbers: new Uint16Array([1, 256, 4096]),
    empty: new ArrayBuffer(0),
    nullable: null
  };

  const encoded = await codec.encode(source);
  assert.strictEqual(encoded.format, 'MHBC');
  assert.strictEqual(encoded.version, 1);
  assert.strictEqual(encoded.binaryBytes, 7 + 0 + Buffer.byteLength('conteúdo japonês 日本語') + 4 + 3 + 3 + 6);
  const restored = await codec.decode(encoded);

  assert.strictEqual(restored.id, source.id);
  assert.strictEqual(restored.title, source.title);
  assert.strictEqual(restored.createdAt.toISOString(), source.createdAt.toISOString());
  assert.strictEqual(restored.pages[0].type, 'application/pdf');
  assert.deepStrictEqual(bytes(await restored.pages[0].arrayBuffer()), bytes(await blob.arrayBuffer()));
  assert.strictEqual(restored.pages[1].size, 0);
  assert.strictEqual(restored.pages[1].type, 'image/png');
  assert(restored.file instanceof File);
  assert.strictEqual(restored.file.name, file.name);
  assert.strictEqual(restored.file.type, file.type);
  assert.strictEqual(restored.file.lastModified, file.lastModified);
  assert.deepStrictEqual(bytes(await restored.file.arrayBuffer()), bytes(await file.arrayBuffer()));
  assert(restored.raw instanceof Uint8Array);
  assert.deepStrictEqual(Array.from(restored.raw), Array.from(source.raw));
  assert(restored.view instanceof DataView);
  assert.deepStrictEqual(bytes(restored.view.buffer), bytes(source.view.buffer));
  assert(restored.buffer instanceof ArrayBuffer);
  assert.deepStrictEqual(bytes(restored.buffer), bytes(source.buffer));
  assert(restored.numbers instanceof Uint16Array);
  assert.deepStrictEqual(Array.from(restored.numbers), Array.from(source.numbers));
  assert.strictEqual(restored.empty.byteLength, 0);
  assert.strictEqual(restored.nullable, null);
  console.log('PASS: Blob, File, ArrayBuffer, DataView e TypedArray preservam bytes e metadados.');

  const passphrase = 'frase-senha binária longa e exclusiva';
  const encrypted = await vault.sealStructured(source, passphrase, '3.8');
  const decrypted = await vault.openStructured(encrypted, passphrase);
  assert.strictEqual(decrypted.schema, '3.8');
  assert(decrypted.value.pages[0] instanceof Blob);
  assert(decrypted.value.file instanceof File);
  assert.deepStrictEqual(bytes(await decrypted.value.pages[0].arrayBuffer()), bytes(await blob.arrayBuffer()));
  assert.deepStrictEqual(bytes(await decrypted.value.file.arrayBuffer()), bytes(await file.arrayBuffer()));
  await assert.rejects(() => vault.openStructured(encrypted, 'frase-senha errada e suficientemente longa'), /autenticar o cofre/);
  console.log('PASS: payload binário completo é autenticado e cifrado no envelope AES-GCM.');

  const empty = await codec.decode(await codec.encode({ value: '', list: [], object: {} }));
  assert.strictEqual(empty.value, '');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(empty.list)), []);
  console.log('PASS: estruturas vazias e texto Unicode são preservados.');

  await assert.rejects(() => codec.encode(new Map()), /protótipo não suportado/);
  const circular = {}; circular.self = circular;
  await assert.rejects(() => codec.encode(circular), /Referências circulares/);
  await assert.rejects(() => codec.encode({ value: undefined }), /não suportado/);
  await assert.rejects(() => codec.encode({ value: NaN }), /não finitos/);
  console.log('PASS: tipos não suportados, ciclos e números inválidos são rejeitados.');

  await assert.rejects(() => codec.decode({ ...encoded, binaryBytes: encoded.binaryBytes + 1 }), /não confere/);
  await assert.rejects(() => codec.decode({ ...encoded, version: 99 }), /incompatível ou inválido/);
  const malformed = JSON.parse(JSON.stringify(encoded));
  const pagesEntry = malformed.node[2].find(entry => entry[0] === 'pages');
  pagesEntry[1] = ['array', [['blob', 'application/pdf', -1, '']]];
  await assert.rejects(() => codec.decode(malformed), /inválido/);
  console.log('PASS: pacote adulterado, versão desconhecida e comprimentos inválidos são rejeitados.');
  console.log('TOTAL: codec binário isolado validado; ainda não integrado ao cofre nem ao armazenamento.');
}

run().catch(error => { console.error(error); process.exit(1); });
