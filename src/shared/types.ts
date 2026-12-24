/** A public key as it is stored and shown. Holds nothing secret. */
export interface PublicKeyInfo {
  /** SubjectPublicKeyInfo, DER, base64. */
  spki: string;
  /** SHA-256 of the DER bytes, 64 lowercase hex characters. */
  fingerprint: string;
  /** RSA modulus length. */
  bits: number;
}

/** The user's own key, without its private half. */
export interface IdentityInfo extends PublicKeyInfo {
  createdAt: number;
  origin: 'generated' | 'imported';
}

/** The user's own key with its private half. Only the background and the crypto module ever hold one. */
export interface KeyPairMaterial extends PublicKeyInfo {
  /** PrivateKeyInfo (PKCS#8), DER, base64. */
  pkcs8: string;
}

export interface StoredIdentity extends KeyPairMaterial, IdentityInfo {}

export interface RecipientKey extends PublicKeyInfo {
  addedAt: number;
}

export interface Preferences {
  /** Send the encrypted text as a code block, which Teams shows with a button to copy it. */
  codeBlock: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = { codeBlock: true };

export interface ConversationRef {
  /** Teams thread id, such as "19:...@unq.gbl.spaces", or "title:<name>" when Teams shows no id. */
  id: string;
  /** Name shown in the chat header. */
  title: string;
}

export interface ConversationSettings extends ConversationRef {
  /** True when messages the user writes in this chat are encrypted. */
  enabled: boolean;
  /** Public keys of the other people in the chat. */
  recipients: RecipientKey[];
  updatedAt: number;
}
