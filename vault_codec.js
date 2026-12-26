(function (root) {
  'use strict';

  const FORMAT = 'MHBC';
  const VERSION = 1;
  const MAX_BINARY_BYTES = 48 * 1024 * 1024;
  const MAX_NODES = 250000;
  const MAX_DEPTH = 128;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const typedArrays = Object.freeze({
    Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
    Int32Array, Uint32Array, Float32Array, Float64Array,
    ...(typeof BigInt64Array !== 'undefined' ? { BigInt64Array } : {}),
    ...(typeof BigUint64Array !== 'undefined' ? { BigUint64Array } : {})
  });

  function toBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return root.btoa(binary);
  }

  function fromBase64(value, expectedLength) {
    if (typeof value !== 'string' ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new Error('Dados binários do cofre inválidos.');
    }
    if (value.length > Math.ceil(MAX_BINARY_BYTES / 3) * 4) {
      throw new Error('Anexo excede o limite permitido.');
    }
    let binary;
    try { binary = root.atob(value); } catch (error) {
      throw new Error('Dados binários do cofre inválidos.');
    }
    if (binary.length !== expectedLength || binary.length > MAX_BINARY_BYTES) {
      throw new Error('Tamanho de anexo inválido.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToBase64(bytes, state) {
    if (bytes.byteLength > MAX_BINARY_BYTES - state.binaryBytes) {
      throw new Error('O conjunto de anexos excede o limite permitido.');
    }
    state.binaryBytes += bytes.byteLength;
    return toBase64(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }

  function bytesFromBase64(encoded, length, state) {
    if (!Number.isSafeInteger(length) || length < 0 ||
        length > MAX_BINARY_BYTES - state.binaryBytes) {
      throw new Error('Tamanho total dos anexos inválido.');
    }
    const bytes = fromBase64(encoded, length);
    state.binaryBytes += bytes.byteLength;
    return bytes;
  }

  function isPlainObject(value) {
    const proto = Object.getPrototypeOf(value);
    if (proto === null) return true;
    return Object.prototype.toString.call(value) === '[object Object]' &&
      Object.getPrototypeOf(proto) === null;
  }

  async function encodeNode(value, state, depth) {
    if (depth > MAX_DEPTH) throw new Error('Estrutura excede a profundidade permitida.');
    state.nodes += 1;
    if (state.nodes > MAX_NODES) throw new Error('Estrutura excede o número de itens permitido.');

    if (value === null) return ['null'];
    if (typeof value === 'string') return ['string', value];
    if (typeof value === 'boolean') return ['boolean', value];
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('Números não finitos não são suportados pelo cofre.');
      return ['number', value];
    }
    if (typeof value !== 'object') {
      throw new Error('Tipo de dado não suportado pelo cofre: ' + typeof value);
    }
    if (state.seen.has(value)) throw new Error('Referências circulares ou compartilhadas não são suportadas.');
    state.seen.add(value);

    try {
      if (Array.isArray(value)) {
        const items = [];
        for (const item of value) items.push(await encodeNode(item, state, depth + 1));
        return ['array', items];
      }

      if (Object.prototype.toString.call(value) === '[object Date]') {
        const time = value.getTime();
        if (!Number.isFinite(time)) throw new Error('Data inválida não pode ser armazenada.');
        return ['date', value.toISOString()];
      }

      if (typeof root.File === 'function' && value instanceof root.File) {
        if (value.size > MAX_BINARY_BYTES) throw new Error('Arquivo excede o limite permitido.');
        const bytes = await value.arrayBuffer();
        return ['file', value.name, value.type, value.lastModified, value.size,
          bytesToBase64(new Uint8Array(bytes), state)];
      }

      if (typeof root.Blob === 'function' && value instanceof root.Blob) {
        if (value.size > MAX_BINARY_BYTES) throw new Error('Anexo excede o limite permitido.');
        const bytes = await value.arrayBuffer();
        return ['blob', value.type, value.size, bytesToBase64(new Uint8Array(bytes), state)];
      }

      if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') {
        return ['arraybuffer', value.byteLength,
          bytesToBase64(new Uint8Array(value), state)];
      }

      if (ArrayBuffer.isView(value)) {
        if (Object.prototype.toString.call(value) === '[object DataView]') {
          return ['dataview', value.byteLength,
            bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), state)];
        }
        const name = value.constructor && value.constructor.name;
        if (!Object.prototype.hasOwnProperty.call(typedArrays, name) ||
            Object.prototype.toString.call(value) !== '[object ' + name + ']') {
          throw new Error('Tipo de TypedArray não suportado.');
        }
        return ['typedarray', name, value.length, value.byteLength,
          bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), state)];
      }

      if (!isPlainObject(value)) {
        throw new Error('Objeto com protótipo não suportado pelo cofre.');
      }
      const entries = [];
      for (const key of Object.keys(value)) {
        entries.push([key, await encodeNode(value[key], state, depth + 1)]);
      }
      return ['object', Object.getPrototypeOf(value) === null, entries];
    } finally {
      state.seen.delete(value);
    }
  }

  async function decodeNode(node, state, depth) {
    if (depth > MAX_DEPTH || !Array.isArray(node) || typeof node[0] !== 'string') {
      throw new Error('Estrutura binária do cofre inválida.');
    }
    state.nodes += 1;
    if (state.nodes > MAX_NODES) throw new Error('Estrutura excede o número de itens permitido.');

    switch (node[0]) {
      case 'null':
        if (node.length !== 1) break;
        return null;
      case 'string':
        if (node.length === 2 && typeof node[1] === 'string') return node[1];
        break;
      case 'boolean':
        if (node.length === 2 && typeof node[1] === 'boolean') return node[1];
        break;
      case 'number':
        if (node.length === 2 && typeof node[1] === 'number' && Number.isFinite(node[1])) return node[1];
        break;
      case 'array': {
        if (node.length !== 2 || !Array.isArray(node[1])) break;
        const result = [];
        for (const item of node[1]) result.push(await decodeNode(item, state, depth + 1));
        return result;
      }
      case 'object': {
        if (node.length !== 3 || typeof node[1] !== 'boolean' || !Array.isArray(node[2])) break;
        const result = node[1] ? Object.create(null) : {};
        const keys = new Set();
        for (const entry of node[2]) {
          if (!Array.isArray(entry) || entry.length !== 2 ||
              typeof entry[0] !== 'string' || keys.has(entry[0])) {
            throw new Error('Campo de objeto inválido ou duplicado.');
          }
          keys.add(entry[0]);
          Object.defineProperty(result, entry[0], {
            value: await decodeNode(entry[1], state, depth + 1),
            enumerable: true, configurable: true, writable: true
          });
        }
        return result;
      }
      case 'date': {
        if (node.length !== 2 || typeof node[1] !== 'string') break;
        const date = new Date(node[1]);
        if (!Number.isFinite(date.getTime()) || date.toISOString() !== node[1]) break;
        return date;
      }
      case 'blob': {
        if (node.length !== 4 || typeof node[1] !== 'string' ||
            !Number.isSafeInteger(node[2]) || node[2] < 0 || typeof root.Blob !== 'function') break;
        const bytes = bytesFromBase64(node[3], node[2], state);
        return new root.Blob([bytes], { type: node[1] });
      }
      case 'file': {
        if (node.length !== 6 || typeof node[1] !== 'string' || typeof node[2] !== 'string' ||
            !Number.isSafeInteger(node[3]) || node[3] < 0 ||
            !Number.isSafeInteger(node[4]) || node[4] < 0 ||
            typeof root.File !== 'function') break;
        const bytes = bytesFromBase64(node[5], node[4], state);
        return new root.File([bytes], node[1], { type: node[2], lastModified: node[3] });
      }
      case 'arraybuffer': {
        if (node.length !== 3 || !Number.isSafeInteger(node[1]) || node[1] < 0) break;
        const bytes = bytesFromBase64(node[2], node[1], state);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      }
      case 'dataview': {
        if (node.length !== 3 || !Number.isSafeInteger(node[1]) || node[1] < 0) break;
        const bytes = bytesFromBase64(node[2], node[1], state);
        return new DataView(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      }
      case 'typedarray': {
        if (node.length !== 5 || typeof node[1] !== 'string' ||
            !Object.prototype.hasOwnProperty.call(typedArrays, node[1]) ||
            !Number.isSafeInteger(node[2]) || node[2] < 0 ||
            !Number.isSafeInteger(node[3]) || node[3] < 0) break;
        const Type = typedArrays[node[1]];
        if (node[2] * Type.BYTES_PER_ELEMENT !== node[3]) break;
        const bytes = bytesFromBase64(node[4], node[3], state);
        const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        return new Type(copy);
      }
      default:
        break;
    }
    throw new Error('Nó ou tipo de dado inválido no cofre.');
  }

  async function encode(value) {
    const state = { seen: new WeakSet(), nodes: 0, binaryBytes: 0 };
    const node = await encodeNode(value, state, 0);
    return { format: FORMAT, version: VERSION, binaryBytes: state.binaryBytes, node };
  }

  async function decode(packageValue) {
    if (!packageValue || typeof packageValue !== 'object' ||
        packageValue.format !== FORMAT || packageValue.version !== VERSION ||
        !Number.isSafeInteger(packageValue.binaryBytes) || packageValue.binaryBytes < 0 ||
        packageValue.binaryBytes > MAX_BINARY_BYTES) {
      throw new Error('Pacote binário incompatível ou inválido.');
    }
    const state = { nodes: 0, binaryBytes: 0 };
    const value = await decodeNode(packageValue.node, state, 0);
    if (state.binaryBytes !== packageValue.binaryBytes) {
      throw new Error('Contagem de bytes do pacote não confere.');
    }
    return value;
  }

  root.MeuHubVaultCodec = Object.freeze({
    encode,
    decode,
    constants: Object.freeze({ format: FORMAT, version: VERSION, maxBinaryBytes: MAX_BINARY_BYTES })
  });
})(typeof window !== 'undefined' ? window : globalThis);
