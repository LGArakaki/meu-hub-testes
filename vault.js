(function (root) {
  'use strict';

  const FORMAT = 'MHBV';
  const VERSION = 1;
  const ALGORITHM = 'AES-256-GCM';
  const KDF = 'PBKDF2-SHA-256';
  const DEFAULT_ITERATIONS = 310000;
  const MIN_ITERATIONS = 310000;
  const MAX_ITERATIONS = 2000000;
  const MAX_CIPHERTEXT_BYTES = 64 * 1024 * 1024;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });

  function cryptoApi() {
    if (!root.crypto || !root.crypto.subtle || typeof root.crypto.getRandomValues !== 'function') {
      throw new Error('Web Crypto API indisponível neste ambiente.');
    }
    return root.crypto;
  }

  function toBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return root.btoa(binary);
  }

  function fromBase64(value, expectedLength, maxLength) {
    if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new Error('Envelope criptográfico inválido.');
    }
    if (maxLength !== undefined && value.length > Math.ceil(maxLength / 3) * 4) {
      throw new Error('Conteúdo criptografado fora dos limites permitidos.');
    }
    let binary;
    try { binary = root.atob(value); } catch (error) { throw new Error('Envelope criptográfico inválido.'); }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (expectedLength !== undefined && bytes.length !== expectedLength) {
      throw new Error('Envelope criptográfico inválido.');
    }
    return bytes;
  }

  function associatedData(meta) {
    return encoder.encode(JSON.stringify([
      meta.format, meta.version, meta.algorithm, meta.kdf,
      meta.iterations, meta.schema
    ]));
  }

  function normalizeRecordContext(context) {
    if (!context || typeof context !== 'object' || Array.isArray(context) ||
        typeof context.store !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(context.store) ||
        (typeof context.id !== 'string' && !Number.isSafeInteger(context.id)) ||
        (typeof context.id === 'string' && (!context.id.length || context.id.length > 256)) ||
        !Number.isSafeInteger(context.revision) || context.revision < 1) {
      throw new Error('Contexto autenticado do registro inválido.');
    }
    return { store: context.store, id: context.id, revision: context.revision };
  }

  function recordAssociatedData(meta, context) {
    return encoder.encode(JSON.stringify([
      meta.format, meta.version, meta.algorithm, meta.kdf,
      meta.iterations, meta.schema,
      context.store, context.id, context.revision
    ]));
  }

  async function sealWithContext(value, passphrase, schema, iterations, context) {
    const selectedSchema = schema === undefined ? '1' : schema;
    const selectedIterations = iterations === undefined ? DEFAULT_ITERATIONS : iterations;
    if (!(Number.isSafeInteger(selectedSchema) && selectedSchema >= 1) &&
        !(typeof selectedSchema === 'string' && /^[0-9]+(?:\.[0-9]+)?$/.test(selectedSchema)) ||
        !Number.isSafeInteger(selectedIterations) ||
        selectedIterations < MIN_ITERATIONS || selectedIterations > MAX_ITERATIONS) {
      throw new Error('Parâmetros do cofre inválidos.');
    }
    const boundContext = normalizeRecordContext(context);
    let serialized;
    try { serialized = JSON.stringify(value); } catch (error) {
      throw new Error('Os dados não puderam ser serializados para o cofre.');
    }
    if (typeof serialized !== 'string') throw new Error('Os dados fornecidos não são serializáveis.');
    const plaintext = encoder.encode(serialized);
    if (plaintext.length > MAX_CIPHERTEXT_BYTES - 16) throw new Error('Dados excedem o limite do cofre.');
    const crypto = cryptoApi();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const meta = {
      format: FORMAT, version: VERSION, algorithm: ALGORITHM, kdf: KDF,
      iterations: selectedIterations, schema: selectedSchema
    };
    const key = await deriveKey(passphrase, salt, selectedIterations);
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: recordAssociatedData(meta, boundContext), tagLength: 128 },
      key,
      plaintext
    );
    return {
      format: meta.format,
      version: meta.version,
      algorithm: meta.algorithm,
      kdf: meta.kdf,
      iterations: meta.iterations,
      schema: meta.schema,
      context: boundContext,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(encrypted))
    };
  }

  async function sealStructuredWithContext(value, passphrase, schema, context, iterations) {
    const boundContext = normalizeRecordContext(context);
    if (!root.MeuHubVaultCodec || typeof root.MeuHubVaultCodec.encode !== 'function') {
      throw new Error('Codec binário do cofre indisponível.');
    }
    const encoded = await root.MeuHubVaultCodec.encode(value);
    return sealWithContext(encoded, passphrase, schema, iterations, boundContext);
  }

  async function openStructuredWithContext(envelope, passphrase, expectedContext) {
    if (!root.MeuHubVaultCodec || typeof root.MeuHubVaultCodec.decode !== 'function') {
      throw new Error('Codec binário do cofre indisponível.');
    }
    const opened = await openWithContext(envelope, passphrase, expectedContext);
    const value = await root.MeuHubVaultCodec.decode(opened.value);
    return { schema: opened.schema, context: opened.context, value };
  }

  async function openWithContext(envelope, passphrase, expectedContext) {
    const parts = validateEnvelope(envelope);
    const expected = normalizeRecordContext(expectedContext);
    if (!envelope.context || envelope.context.store !== expected.store ||
        envelope.context.id !== expected.id || envelope.context.revision !== expected.revision) {
      throw new Error('O registro criptografado não pertence ao contexto esperado.');
    }
    const meta = {
      format: envelope.format, version: envelope.version,
      algorithm: envelope.algorithm, kdf: envelope.kdf,
      iterations: envelope.iterations, schema: envelope.schema
    };
    const key = await deriveKey(passphrase, parts.salt, envelope.iterations);
    let plaintext;
    try {
      plaintext = await cryptoApi().subtle.decrypt(
        { name: 'AES-GCM', iv: parts.iv, additionalData: recordAssociatedData(meta, expected), tagLength: 128 },
        key,
        parts.ciphertext
      );
    } catch (error) {
      throw new Error('Não foi possível autenticar o registro. Verifique a frase-senha e a integridade dos dados.');
    }
    let parsed;
    try { parsed = JSON.parse(decoder.decode(plaintext)); } catch (error) {
      throw new Error('Conteúdo autenticado do registro não é um JSON válido.');
    }
    return { schema: envelope.schema, context: expected, value: parsed };
  }

  function validateEnvelope(envelope) {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
        envelope.format !== FORMAT || envelope.version !== VERSION ||
        envelope.algorithm !== ALGORITHM || envelope.kdf !== KDF ||
        !Number.isSafeInteger(envelope.iterations) ||
        envelope.iterations < MIN_ITERATIONS || envelope.iterations > MAX_ITERATIONS ||
        !(Number.isSafeInteger(envelope.schema) && envelope.schema >= 1) &&
        !(typeof envelope.schema === 'string' && /^[0-9]+(?:\.[0-9]+)?$/.test(envelope.schema)) ||
        typeof envelope.ciphertext !== 'string') {
      throw new Error('Formato do cofre incompatível ou inválido.');
    }
    const salt = fromBase64(envelope.salt, 16);
    const iv = fromBase64(envelope.iv, 12);
    const ciphertext = fromBase64(envelope.ciphertext, undefined, MAX_CIPHERTEXT_BYTES);
    if (ciphertext.length < 16 || ciphertext.length > MAX_CIPHERTEXT_BYTES) {
      throw new Error('Conteúdo criptografado fora dos limites permitidos.');
    }
    return { salt, iv, ciphertext };
  }

  async function deriveKey(passphrase, salt, iterations) {
    if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 1024) {
      throw new Error('A frase-senha deve ter entre 12 e 1024 caracteres.');
    }
    const normalizedPassphrase = passphrase.normalize('NFKC');
    const crypto = cryptoApi();
    const material = await crypto.subtle.importKey(
      'raw', encoder.encode(normalizedPassphrase), 'PBKDF2', false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function seal(value, passphrase, schema, iterations) {
    const selectedSchema = schema === undefined ? '1' : schema;
    const selectedIterations = iterations === undefined ? DEFAULT_ITERATIONS : iterations;
    if (!(Number.isSafeInteger(selectedSchema) && selectedSchema >= 1) &&
        !(typeof selectedSchema === 'string' && /^[0-9]+(?:\.[0-9]+)?$/.test(selectedSchema)) ||
        !Number.isSafeInteger(selectedIterations) ||
        selectedIterations < MIN_ITERATIONS || selectedIterations > MAX_ITERATIONS) {
      throw new Error('Parâmetros do cofre inválidos.');
    }
    let serialized;
    try { serialized = JSON.stringify(value); } catch (error) {
      throw new Error('Os dados não puderam ser serializados para o cofre.');
    }
    if (typeof serialized !== 'string') throw new Error('Os dados fornecidos não são serializáveis.');
    const plaintext = encoder.encode(serialized);
    if (plaintext.length > MAX_CIPHERTEXT_BYTES - 16) throw new Error('Dados excedem o limite do cofre.');
    const crypto = cryptoApi();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const meta = {
      format: FORMAT, version: VERSION, algorithm: ALGORITHM, kdf: KDF,
      iterations: selectedIterations, schema: selectedSchema
    };
    const key = await deriveKey(passphrase, salt, selectedIterations);
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: associatedData(meta), tagLength: 128 },
      key,
      plaintext
    );
    return {
      format: meta.format,
      version: meta.version,
      algorithm: meta.algorithm,
      kdf: meta.kdf,
      iterations: meta.iterations,
      schema: meta.schema,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(encrypted))
    };
  }

  async function open(envelope, passphrase) {
    const parts = validateEnvelope(envelope);
    const meta = {
      format: envelope.format, version: envelope.version,
      algorithm: envelope.algorithm, kdf: envelope.kdf,
      iterations: envelope.iterations, schema: envelope.schema
    };
    const key = await deriveKey(passphrase, parts.salt, envelope.iterations);
    let plaintext;
    try {
      plaintext = await cryptoApi().subtle.decrypt(
        { name: 'AES-GCM', iv: parts.iv, additionalData: associatedData(meta), tagLength: 128 },
        key,
        parts.ciphertext
      );
    } catch (error) {
      throw new Error('Não foi possível autenticar o cofre. Verifique a frase-senha e a integridade dos dados.');
    }
    let parsed;
    try { parsed = JSON.parse(decoder.decode(plaintext)); } catch (error) {
      throw new Error('Conteúdo autenticado do cofre não é um JSON válido.');
    }
    return { schema: envelope.schema, value: parsed };
  }

  async function sealStructured(value, passphrase, schema, iterations) {
    if (!root.MeuHubVaultCodec || typeof root.MeuHubVaultCodec.encode !== 'function') {
      throw new Error('Codec binário do cofre indisponível.');
    }
    const encoded = await root.MeuHubVaultCodec.encode(value);
    return seal(encoded, passphrase, schema, iterations);
  }

  async function openStructured(envelope, passphrase) {
    if (!root.MeuHubVaultCodec || typeof root.MeuHubVaultCodec.decode !== 'function') {
      throw new Error('Codec binário do cofre indisponível.');
    }
    const opened = await open(envelope, passphrase);
    const value = await root.MeuHubVaultCodec.decode(opened.value);
    return { schema: opened.schema, value };
  }

  root.MeuHubVault = Object.freeze({
    seal,
    open,
    sealStructured,
    openStructured,
    sealRecord: sealWithContext,
    openRecord: openWithContext,
    sealStructuredRecord: sealStructuredWithContext,
    openStructuredRecord: openStructuredWithContext,
    constants: Object.freeze({
      format: FORMAT,
      version: VERSION,
      algorithm: ALGORITHM,
      kdf: KDF,
      defaultIterations: DEFAULT_ITERATIONS,
      minIterations: MIN_ITERATIONS,
      maxIterations: MAX_ITERATIONS
    })
  });
})(typeof window !== 'undefined' ? window : globalThis);
