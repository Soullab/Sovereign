import {
  createHash,
  generateKeyPairSync,
  sign,
} from 'node:crypto';

const DEFAULT_NOW = new Date('2030-01-01T00:00:30Z');
const DEFAULT_ISSUED = new Date('2030-01-01T00:00:00Z');
const DEFAULT_EXPIRES = new Date('2030-01-01T00:01:00Z');
const DEFAULT_RETAIN = new Date('2040-01-01T00:00:00Z');

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function publicKeyPem(publicKey) {
  return publicKey.export({ type: 'spki', format: 'pem' }).toString();
}

function publicKeySha256(publicKey) {
  return sha256(publicKey.export({ type: 'spki', format: 'der' }));
}

function signCanonical(api, privateKey, record, algorithm = null) {
  return sign(
    algorithm,
    Buffer.from(api.canonicalCabinR20Head(record), 'utf8'),
    privateKey,
  ).toString('base64');
}

function sourceFor(domain) {
  return {
    commit: sha256(`h1r2:${domain}:commit`).slice(0, 40),
    tree: sha256(`h1r2:${domain}:tree`).slice(0, 40),
    releaseArtifactSha256: sha256(`h1r2:${domain}:artifact`),
    configurationSha256: sha256(`h1r2:${domain}:configuration`),
  };
}

function domainKeySet() {
  const head = generateKeyPairSync('ed25519');
  const pin = generateKeyPairSync('ed25519');
  return {
    head,
    pin,
    headPem: publicKeyPem(head.publicKey),
    pinPem: publicKeyPem(pin.publicKey),
    headSha256: publicKeySha256(head.publicKey),
    pinSha256: publicKeySha256(pin.publicKey),
  };
}

export function createR20H1R2FixtureScratch(api, options = {}) {
  const rootKeys = generateKeyPairSync('ed25519');
  const localKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const domains = options.domains || [
    api.CABIN_R20_OFFLINE_DOMAIN,
    'soullab.connected.v1',
    'writer.connected.v1',
  ];
  const domainKeys = Object.fromEntries(
    domains.map(domain => [domain, domainKeySet()]),
  );

  if (options.mutateKeys) options.mutateKeys({ domainKeys, rootKeys, localKeys });
  const rootPem = publicKeyPem(rootKeys.publicKey);
  const rootSha256 = publicKeySha256(rootKeys.publicKey);
  const localPem = publicKeyPem(localKeys.publicKey);
  const localSha256 = publicKeySha256(localKeys.publicKey);

  function buildTrustRecord(overrides = {}) {
    const record = {
      protocol: api.CABIN_R20_TRUST_CONFIGURATION_PROTOCOL,
      configurationId: 'soullab-r20-h1r2-fictional-config-v1',
      local: {
        witnessId: 'soullab-r20-local-witness-h1r2',
        signingKeyId: 'soullab-r20-local-p256-h1r2',
        signatureAlgorithm: 'ecdsa-p256-sha256',
        nvIndexNameDigest: sha256('h1r2-local-nv-name'),
        provisioningProfileDigest: sha256('h1r2-local-profile'),
        cabinIdDigest: sha256('h1r2-cabin-device'),
        publicKeyPem: localPem,
        publicKeySha256: localSha256,
        maxAttestationAgeMs: 90_000,
      },
      completionDomains: [...domains],
      domains: domains.map((domain, index) => ({
        domain,
        headPublicKeyPem: domainKeys[domain].headPem,
        headPublicKeySha256: domainKeys[domain].headSha256,
        pinPublicKeyPem: domainKeys[domain].pinPem,
        pinPublicKeySha256: domainKeys[domain].pinSha256,
        expectedGeneration: 4,
        expectedPreviousGeneration: 3,
        expectedPreviousAcceptedEnvelopeSha256: sha256(
          `h1r2:${domain}:previous-accepted-envelope`,
        ),
        retentionHorizonSeconds: 30 * 24 * 60 * 60,
        maxReceiptAgeMs: 120_000,
        source: sourceFor(domain),
        order: index,
      })).map(({ order: _order, ...domain }) => domain),
      issuedAt: '2029-12-31T00:00:00.000Z',
      expiresAt: '2031-01-01T00:00:00.000Z',
      ...overrides,
    };
    return record;
  }

  function signTrustRecord(record) {
    return {
      record,
      signature: {
        algorithm: 'ed25519',
        publicKeySha256: rootSha256,
        valueBase64: signCanonical(api, rootKeys.privateKey, record),
      },
    };
  }

  function admitTrust(record = buildTrustRecord(), now = DEFAULT_NOW) {
    return api.admitCabinR20TrustConfiguration(
      signTrustRecord(record),
      rootPem,
      rootSha256,
      now,
    );
  }

  const trustRecord = buildTrustRecord(options.trustOverrides || {});
  const trustEnvelope = signTrustRecord(trustRecord);
  const trust = api.admitCabinR20TrustConfiguration(
    trustEnvelope,
    rootPem,
    rootSha256,
    DEFAULT_NOW,
  );

  function buildLocalForState(state, {
    challengeNonce = 'h1r2_local_challenge_000000000001',
    issuedAt = DEFAULT_ISSUED,
    now = DEFAULT_NOW,
  } = {}) {
    const localUnsigned = {
      protocol: api.CABIN_R20_PROTOCOL,
      decision: 'current',
      witnessId: trustRecord.local.witnessId,
      signingKeyId: trustRecord.local.signingKeyId,
      signatureAlgorithm: trustRecord.local.signatureAlgorithm,
      nvIndexNameDigest: trustRecord.local.nvIndexNameDigest,
      provisioningProfileDigest: trustRecord.local.provisioningProfileDigest,
      cabinIdDigest: trustRecord.local.cabinIdDigest,
      memberRefDigest: state.memberRefDigest,
      challengeNonce,
      tpmCounter: String(state.epoch || 1),
      ledgerCounter: String(state.epoch || 1),
      memberEpoch: state.epoch,
      headDigest: state.headDigest,
      ledgerDigest: sha256(`h1r2:ledger:${state.epoch}:${state.headDigest}`),
      issuedAt: issuedAt.toISOString(),
    };
    const localAttestation = {
      ...localUnsigned,
      signatureBase64: sign(
        'sha256',
        Buffer.from(api.cabinR20AttestationPayload(localUnsigned), 'utf8'),
        localKeys.privateKey,
      ).toString('base64'),
    };
    const evidence = {
      protocol: api.CABIN_R20_LOCAL_RECALL_PROTOCOL,
      localAttestation,
    };
    const expected = {
      memberRefDigest: state.memberRefDigest,
      memberEpoch: state.epoch,
      headDigest: state.headDigest,
      challengeNonce,
      now,
    };
    return { evidence, expected, localAttestation, challengeNonce };
  }

  function admitLocalForState(state, options = {}) {
    const built = buildLocalForState(state, options);
    return {
      ...built,
      admission: api.admitCabinR20LocalRecall(
        built.evidence,
        trust,
        built.expected,
      ),
    };
  }

  function signHead(domain, record) {
    return {
      record,
      signature: {
        algorithm: 'ed25519',
        publicKeySha256: domainKeys[domain].headSha256,
        valueBase64: signCanonical(
          api,
          domainKeys[domain].head.privateKey,
          record,
        ),
      },
    };
  }

  function signPin(domain, record) {
    return {
      record,
      signature: {
        algorithm: 'ed25519',
        publicKeySha256: domainKeys[domain].pinSha256,
        valueBase64: signCanonical(
          api,
          domainKeys[domain].pin.privateKey,
          record,
        ),
      },
    };
  }

  function buildCompletionForState(state, {
    challengeNonce = 'h1r2_completion_challenge_00000001',
    issuedAt = DEFAULT_ISSUED,
    expiresAt = DEFAULT_EXPIRES,
    now = DEFAULT_NOW,
    retainUntil = DEFAULT_RETAIN,
    eventDigest = sha256('h1r2-deletion-event'),
    scopeRefDigest = sha256('h1r2-deletion-scope'),
    activeObligations = 0,
    unknownCopyObligations = 0,
    legalRetentionException = false,
    receiptDomains = domains,
  } = {}) {
    const local = buildLocalForState(state, {
      challengeNonce,
      issuedAt,
      now,
    });
    const localAttestationSha256 = api.digestCabinR20Head(
      local.localAttestation,
    );
    const receipts = receiptDomains.map(domain => {
      const configured = trustRecord.domains.find(item => item.domain === domain);
      if (!configured) throw new Error(`unknown fixture domain ${domain}`);
      const headRecord = {
        protocol: api.CABIN_R20_DOMAIN_HEAD_PROTOCOL,
        purpose: 'erasure-completion',
        domain,
        eventDigest,
        scopeRefDigest,
        generation: configured.expectedGeneration,
        previousGeneration: configured.expectedPreviousGeneration,
        previousAcceptedEnvelopeSha256:
          configured.expectedPreviousAcceptedEnvelopeSha256,
        memberRefDigest: state.memberRefDigest,
        memberEpoch: state.epoch,
        stateHeadDigest: state.headDigest,
        ledgerDigest: local.localAttestation.ledgerDigest,
        localAttestationSha256,
        obligationsDigest: sha256(
          `h1r2:${domain}:obligations:${activeObligations}:` +
          `${unknownCopyObligations}:${legalRetentionException}`,
        ),
        activeObligations,
        unknownCopyObligations,
        legalRetentionException,
        source: configured.source,
        admittedAt: issuedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      };
      const head = signHead(domain, headRecord);
      const headEnvelopeSha256 = api.digestCabinR20Head(head);
      const providerObjectLock = {
        provider: 'aws-s3-object-lock',
        bucketNameSha256: sha256(`h1r2:${domain}:bucket`),
        objectKeySha256: sha256(`h1r2:${domain}:object-key`),
        versionIdSha256: sha256(`h1r2:${domain}:version-id`),
        bodySha256: headEnvelopeSha256,
        mode: 'COMPLIANCE',
        retainUntil: retainUntil.toISOString(),
      };
      if (options.providerMutate) options.providerMutate(providerObjectLock, domain);
      const pinRecord = {
        protocol: api.CABIN_R20_DOMAIN_PIN_PROTOCOL,
        purpose: 'erasure-completion',
        domain,
        eventDigest,
        scopeRefDigest,
        generation: configured.expectedGeneration,
        headEnvelopeSha256,
        providerEvidenceSha256: api.digestCabinR20Head(providerObjectLock),
        providerObjectLock,
        configurationSha256: configured.source.configurationSha256,
        sourceArtifactSha256: configured.source.releaseArtifactSha256,
        pinnedAt: issuedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      };
      return { head, pin: signPin(domain, pinRecord) };
    });
    const evidence = {
      protocol: api.CABIN_R20_FEDERATED_COMPLETION_PROTOCOL,
      localAttestation: local.localAttestation,
      receipts,
    };
    const expected = {
      eventDigest,
      scopeRefDigest,
      memberRefDigest: state.memberRefDigest,
      memberEpoch: state.epoch,
      headDigest: state.headDigest,
      challengeNonce,
      now,
    };
    return { evidence, expected, challengeNonce };
  }

  function admitCompletionForState(state, options = {}) {
    const built = buildCompletionForState(state, options);
    return {
      ...built,
      admission: api.admitCabinR20FederatedCompletion(
        built.evidence,
        trust,
        built.expected,
      ),
    };
  }

  return {
    rootPem,
    rootSha256,
    trustRecord,
    trustEnvelope,
    trust,
    buildTrustRecord,
    signTrustRecord,
    admitTrust,
    buildLocalForState,
    admitLocalForState,
    buildCompletionForState,
    admitCompletionForState,
    resignHead(receipt) {
      receipt.head = signHead(receipt.head.record.domain, receipt.head.record);
      return receipt;
    },
    resignPin(receipt) {
      receipt.pin = signPin(receipt.pin.record.domain, receipt.pin.record);
      return receipt;
    },
    publicIdentity: {
      installationRoot: rootSha256,
      local: localSha256,
      domains: Object.fromEntries(
        domains.map(domain => [domain, {
          head: domainKeys[domain].headSha256,
          pin: domainKeys[domain].pinSha256,
        }]),
      ),
    },
  };
}
