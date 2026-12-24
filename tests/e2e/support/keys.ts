/** Key pairs made outside the extension, as a user would make them with openssl. */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { formatFingerprint } from '../../../src/shared/fingerprint';

export interface TestKey {
  privatePem: string;
  publicPem: string;
  /** 64 lowercase hex characters. */
  fingerprint: string;
  /** The fingerprint as the extension shows it. */
  shown: string;
}

export function makeKey(): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const fingerprint = createHash('sha256').update(der).digest('hex');
  return {
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    fingerprint,
    shown: formatFingerprint(fingerprint),
  };
}

/** The same PEM with its BEGIN and END lines written twice, as some tools and copies produce it. */
export function doubled(pem: string): string {
  return pem.replace(/^-----(?:BEGIN|END) .*-----$/gm, '$&\n$&');
}
