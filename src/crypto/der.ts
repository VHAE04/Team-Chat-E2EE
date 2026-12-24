import type { Bytes } from '../shared/base64';
import { AppError } from '../shared/errors';
import { bytesToHex, concatBytes } from './bytes';

const INTEGER = 0x02;
const BIT_STRING = 0x03;
const OCTET_STRING = 0x04;
const OID = 0x06;
const SEQUENCE = 0x30;

/** 1.2.840.113549.1.1.1. RSA-PSS has an OID of its own (…1.10), and such keys must not be used for OAEP. */
const RSA_ENCRYPTION = '2a864886f70d010101';
/** SEQUENCE { OID rsaEncryption, NULL } */
const RSA_ALGORITHM = Uint8Array.of(0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00);

/** The two numbers of an RSA public key, unsigned big endian, without leading zeros. */
export interface RsaPublicNumbers {
  modulus: Bytes;
  exponent: Bytes;
  bits: number;
}

/** What a DER structure turned out to be, whatever the PEM label around it said. */
export type DerKey =
  | { half: 'public'; failure: null; rsa: RsaPublicNumbers }
  | { half: 'private'; failure: null; rsa: RsaPublicNumbers; pkcs1: Bytes }
  | { half: 'public' | 'private'; failure: 'UNSUPPORTED_KEY' | 'ENCRYPTED_PEM' };

interface Node {
  tag: number;
  body: Bytes;
}

function bad(): AppError {
  return new AppError('BAD_PEM');
}

/** Splits `bytes` into the DER values it consists of. Throws BAD_PEM when they do not fill it exactly. */
function readAll(bytes: Bytes): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  while (at < bytes.length) {
    const tag = bytes[at++]!;
    let length = bytes[at++];
    if (length === undefined || (tag & 0x1f) === 0x1f) throw bad();
    if (length >= 0x80) {
      const count = length & 0x7f;
      // 0 is the indefinite form, which DER forbids; no key needs a length of more than 3 bytes.
      if (count === 0 || count > 3 || at + count > bytes.length) throw bad();
      length = 0;
      for (let i = 0; i < count; i++) length = length * 256 + bytes[at++]!;
    }
    if (at + length > bytes.length) throw bad();
    nodes.push({ tag, body: bytes.subarray(at, at + length) });
    at += length;
  }
  return nodes;
}

function readSequence(bytes: Bytes): Node[] {
  const nodes = readAll(bytes);
  if (nodes.length !== 1 || nodes[0]!.tag !== SEQUENCE) throw bad();
  return readAll(nodes[0]!.body);
}

function isRsaAlgorithm(algorithm: Node): boolean {
  const oid = readAll(algorithm.body)[0];
  if (oid?.tag !== OID) throw bad();
  return bytesToHex(oid.body) === RSA_ENCRYPTION;
}

function readUnsigned(node: Node | undefined): Bytes {
  if (node?.tag !== INTEGER || node.body.length === 0 || node.body[0]! >= 0x80) throw bad();
  const first = node.body.findIndex((byte) => byte !== 0);
  if (first < 0) throw bad();
  return node.body.subarray(first);
}

function readNumbers(modulusNode: Node | undefined, exponentNode: Node | undefined): RsaPublicNumbers {
  const modulus = readUnsigned(modulusNode);
  const exponent = readUnsigned(exponentNode);
  const odd = (bytes: Bytes): boolean => (bytes.at(-1)! & 1) === 1;
  // An exponent of 1 would leave the message key unencrypted.
  if (!odd(modulus) || !odd(exponent) || (exponent.length === 1 && exponent[0] === 1)) throw bad();
  return { modulus, exponent, bits: modulus.length * 8 - (Math.clz32(modulus[0]!) - 24) };
}

function readRsaPublicKey(pkcs1: Bytes): DerKey {
  const nodes = readSequence(pkcs1);
  if (nodes.length !== 2) throw bad();
  return { half: 'public', failure: null, rsa: readNumbers(nodes[0], nodes[1]) };
}

function readRsaPrivateKey(pkcs1: Bytes): DerKey {
  const nodes = readSequence(pkcs1);
  const version = nodes[0];
  if (version?.tag !== INTEGER || version.body.length !== 1 || nodes.length < 9) throw bad();
  // Version 1 is a key with more than two primes, which WebCrypto does not take.
  if (version.body[0] !== 0) return { half: 'private', failure: 'UNSUPPORTED_KEY' };
  if (nodes.length !== 9) throw bad();
  return { half: 'private', failure: null, rsa: readNumbers(nodes[1], nodes[2]), pkcs1 };
}

/** Recognises SPKI, PKCS#8 and PKCS#1 by their structure. Throws BAD_PEM when it is none of them. */
export function readDerKey(der: Bytes): DerKey {
  const nodes = readSequence(der);
  const [first, second, third] = nodes;
  if (!first || !second) throw bad();

  if (first.tag === SEQUENCE && second.tag === BIT_STRING && nodes.length === 2) {
    if (!isRsaAlgorithm(first)) return { half: 'public', failure: 'UNSUPPORTED_KEY' };
    if (second.body[0] !== 0) throw bad();
    return readRsaPublicKey(second.body.subarray(1));
  }
  if (first.tag === SEQUENCE && second.tag === OCTET_STRING && nodes.length === 2) {
    return { half: 'private', failure: 'ENCRYPTED_PEM' };
  }
  if (first.tag === SEQUENCE && second.tag === SEQUENCE && third?.tag === BIT_STRING) {
    return { half: 'public', failure: 'UNSUPPORTED_KEY' }; // an X.509 certificate
  }
  if (first.tag === INTEGER && second.tag === SEQUENCE && third?.tag === OCTET_STRING) {
    if (!isRsaAlgorithm(second)) return { half: 'private', failure: 'UNSUPPORTED_KEY' };
    return readRsaPrivateKey(third.body);
  }
  if (first.tag === INTEGER && second.tag === OCTET_STRING) {
    return { half: 'private', failure: 'UNSUPPORTED_KEY' }; // an EC key in its own format (SEC 1)
  }
  if (first.tag === INTEGER && second.tag === INTEGER) {
    return nodes.length === 2 ? readRsaPublicKey(der) : readRsaPrivateKey(der);
  }
  throw bad();
}

function encode(tag: number, ...parts: readonly Uint8Array[]): Bytes {
  const body = concatBytes(...parts);
  const size = body.length;
  const length =
    size < 0x80 ? [size] : size < 0x100 ? [0x81, size] : size < 0x10000 ? [0x82, size >> 8, size & 0xff] : null;
  if (!length) throw bad();
  return concatBytes(Uint8Array.of(tag, ...length), body);
}

function encodeUnsigned(value: Bytes): Bytes {
  return value[0]! >= 0x80 ? encode(INTEGER, Uint8Array.of(0), value) : encode(INTEGER, value);
}

export function encodeSpki(rsa: RsaPublicNumbers): Bytes {
  const pkcs1 = encode(SEQUENCE, encodeUnsigned(rsa.modulus), encodeUnsigned(rsa.exponent));
  return encode(SEQUENCE, RSA_ALGORITHM, encode(BIT_STRING, Uint8Array.of(0), pkcs1));
}

export function encodePkcs8(pkcs1: Bytes): Bytes {
  return encode(SEQUENCE, Uint8Array.of(INTEGER, 1, 0), RSA_ALGORITHM, encode(OCTET_STRING, pkcs1));
}
