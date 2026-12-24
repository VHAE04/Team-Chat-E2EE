import type { KeyPairMaterial, PublicKeyInfo } from '../shared/types';
import type { RsaBits } from '../shared/constants';

/** What src/crypto/index.ts exports. Every function rejects with an AppError, never with anything else. */
export interface CryptoApi {
  /** Reads one or more public keys: PEM (also with doubled BEGIN/END lines), bare base64, or K1 messages. */
  readPublicKeys(text: string): Promise<PublicKeyInfo[]>;
  /** Reads the user's own pair. The public key is derived, and compared with `publicText` when given. */
  readKeyPair(privateText: string, publicText?: string): Promise<KeyPairMaterial>;
  generateKeyPair(bits: RsaBits): Promise<KeyPairMaterial>;

  /** Encrypts for every given key; duplicates count once. Returns the whole message text, marker included. */
  encryptText(text: string, recipients: readonly PublicKeyInfo[]): Promise<string>;
  /** Decrypts the first encrypted message in `wire` with whichever of `keys` it was encrypted for. */
  decryptWire(wire: string, keys: readonly KeyPairMaterial[]): Promise<string>;

  publicKeyToPem(key: PublicKeyInfo): string;
  privateKeyToPem(key: KeyPairMaterial): string;
}
