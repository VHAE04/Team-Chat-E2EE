import { AppError, type ErrorCode } from '../shared/errors';
import { decryptWire, encryptText } from './cipher';
import type { CryptoApi } from './contract';
import { generateKeyPair, readKeyPair, readPublicKeys } from './keys';
import { toPem } from './pem';

/** Keeps the promise of CryptoApi: errors of the platform could say something about their input. */
async function guarded<T>(fallback: ErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof AppError ? error : new AppError(fallback);
  }
}

export const cryptoApi: CryptoApi = {
  readPublicKeys: (text) => guarded('BAD_PEM', () => readPublicKeys(text)),
  readKeyPair: (privateText, publicText) => guarded('BAD_PEM', () => readKeyPair(privateText, publicText)),
  generateKeyPair: (bits) => guarded('INTERNAL', () => generateKeyPair(bits)),
  encryptText: (text, recipients) => guarded('INTERNAL', () => encryptText(text, recipients)),
  decryptWire: (wire, keys) => guarded('CORRUPT', () => decryptWire(wire, keys)),
  publicKeyToPem: (key) => toPem('PUBLIC KEY', key.spki),
  privateKeyToPem: (key) => toPem('PRIVATE KEY', key.pkcs8),
};
