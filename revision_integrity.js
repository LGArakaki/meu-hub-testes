(function (root) {
  'use strict';

  const FORMAT_VERSION = 1;
  const CONTEXT = Object.freeze({ store: 'meta', id: 'revision', revision: 1 });
  const ENVELOPE_FIELDS = Object.freeze([
    'format', 'version', 'algorithm', 'kdf', 'iterations', 'schema',
    'salt', 'iv', 'ciphertext'
  ]);

  function validRevision(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }

  function snapshotEnvelope(envelope) {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      throw new Error('Envelope de revisão inválido.');
    }
    const keys = Object.keys(envelope).sort();
    const expected = ENVELOPE_FIELDS.concat('context').sort();
    if (keys.length !== expected.length ||
        keys.some((key, index) => key !== expected[index])) {
      throw new Error('Estrutura do envelope de revisão inválida.');
    }
    const context = envelope.context;
    if (!context || typeof context !== 'object' || Array.isArray(context) ||
        context.store !== CONTEXT.store || context.id !== CONTEXT.id ||
        context.revision !== CONTEXT.revision ||
        Object.keys(context).length !== 3 ||
        ENVELOPE_FIELDS.some(key => typeof envelope[key] !== 'string' &&
          !(['version', 'iterations'].includes(key) && Number.isSafeInteger(envelope[key])) &&
          !(key === 'schema' && (typeof envelope[key] === 'string' || Number.isSafeInteger(envelope[key]))))) {
      throw new Error('Metadados do envelope de revisão inválidos.');
    }
    if (envelope.version !== 1 || !Number.isSafeInteger(envelope.iterations) ||
        envelope.iterations < 310000 || envelope.iterations > 2000000 ||
        typeof envelope.schema !== 'string' && !Number.isSafeInteger(envelope.schema)) {
      throw new Error('Parâmetros do envelope de revisão inválidos.');
    }
    return {
      format: envelope.format,
      version: envelope.version,
      algorithm: envelope.algorithm,
      kdf: envelope.kdf,
      iterations: envelope.iterations,
      schema: envelope.schema,
      context: { store: context.store, id: context.id, revision: context.revision },
      salt: envelope.salt,
      iv: envelope.iv,
      ciphertext: envelope.ciphertext
    };
  }

  async function seal(revision, passphrase) {
    if (!validRevision(revision)) throw new Error('Revisão lógica inválida.');
    if (!root.MeuHubVault || typeof root.MeuHubVault.sealRecord !== 'function') {
      throw new Error('Primitives criptográficos do cofre indisponíveis.');
    }
    return root.MeuHubVault.sealRecord(
      { format: 'MHREV', version: FORMAT_VERSION, revision },
      passphrase,
      '1',
      undefined,
      CONTEXT
    );
  }

  async function open(envelope, passphrase) {
    const snapshot = snapshotEnvelope(envelope);
    if (!root.MeuHubVault || typeof root.MeuHubVault.openRecord !== 'function') {
      throw new Error('Primitives criptográficos do cofre indisponíveis.');
    }
    const result = await root.MeuHubVault.openRecord(snapshot, passphrase, CONTEXT);
    const value = result && result.value;
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        value.format !== 'MHREV' || value.version !== FORMAT_VERSION ||
        !validRevision(value.revision) ||
        Object.keys(value).length !== 3) {
      throw new Error('Payload autenticado de revisão inválido.');
    }
    return value.revision;
  }

  function equal(left, right) {
    let a, b;
    try {
      a = snapshotEnvelope(left);
      b = snapshotEnvelope(right);
    } catch (_) {
      return false;
    }
    return ENVELOPE_FIELDS.every(key => a[key] === b[key]) &&
      a.context.store === b.context.store &&
      a.context.id === b.context.id &&
      a.context.revision === b.context.revision;
  }

  root.MeuHubRevisionIntegrity = Object.freeze({
    seal,
    open,
    equal,
    snapshot: snapshotEnvelope,
    constants: Object.freeze({ format: 'MHREV', version: FORMAT_VERSION })
  });
})(typeof window !== 'undefined' ? window : globalThis);
