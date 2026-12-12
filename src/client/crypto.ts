/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

import { decodeBase64 } from "../shared/base64.ts";
import { AES_GCM_ALGORITHM_NAME, AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES, AES_GCM_TAG_LENGTH_BITS, AES_GCM_TAG_LENGTH_BYTES, createElementPayloadAssociatedData, ECDSA_ALGORITHM_NAME, ECDSA_CURVE_NAME, ECDSA_HASH_ALGORITHM_NAME, ECDSA_SIGNATURE_LENGTH_BYTES } from "../shared/payload.ts";

declare const ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64: string;
declare const ASTRO_MAIL_OBFUSCATION_ECDSA_PUBLIC_KEY_BASE64: string;

// Decrypts a signed Base64 payload using the lowercased HTML element local name as context.
// Rejects invalid signatures and mismatched associated data.
export const verifyAndDecryptPayload = async (signedPayloadBase64: string, elementLocalName: string): Promise<string> => {
  const { signatureBytes, encryptedPayloadBytes } = parseSignedPayload(signedPayloadBase64);
  const { subtle: subtleCrypto } = globalThis.crypto;

  // The AES key is sent to the client, so the signature is needed to prove payload origin.
  await assertPayloadSignatureIsValid(subtleCrypto, signatureBytes, encryptedPayloadBytes);

  return await decryptPayload(subtleCrypto, encryptedPayloadBytes, elementLocalName);
};

/*
 * SIGNED PAYLOADS
 */

const MINIMUM_SIGNED_PAYLOAD_LENGTH_BYTES = ECDSA_SIGNATURE_LENGTH_BYTES + AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES + AES_GCM_TAG_LENGTH_BYTES;

interface SignedPayloadParts {
  readonly signatureBytes: Uint8Array<ArrayBuffer>;
  readonly encryptedPayloadBytes: Uint8Array<ArrayBuffer>;
}

let ecdsaPublicKeyPromise: Promise<CryptoKey> | undefined;

const parseSignedPayload = (signedPayloadBase64: string): SignedPayloadParts => {
  const signedPayloadBytes = decodeBase64(signedPayloadBase64);

  if (signedPayloadBytes.length < MINIMUM_SIGNED_PAYLOAD_LENGTH_BYTES) {
    // oxlint-disable-next-line unicorn/error-message -- Invalid payloads intentionally fail without diagnostic details.
    throw new Error();
  }

  return {
    signatureBytes: signedPayloadBytes.subarray(0, ECDSA_SIGNATURE_LENGTH_BYTES),
    encryptedPayloadBytes: signedPayloadBytes.subarray(ECDSA_SIGNATURE_LENGTH_BYTES),
  };
};

const assertPayloadSignatureIsValid = async (subtleCrypto: SubtleCrypto, signatureBytes: Uint8Array<ArrayBuffer>, encryptedPayloadBytes: Uint8Array<ArrayBuffer>): Promise<void> => {
  ecdsaPublicKeyPromise ??= subtleCrypto.importKey("raw", decodeBase64(ASTRO_MAIL_OBFUSCATION_ECDSA_PUBLIC_KEY_BASE64), { name: ECDSA_ALGORITHM_NAME, namedCurve: ECDSA_CURVE_NAME }, false, ["verify"]);
  const ecdsaPublicKey = await ecdsaPublicKeyPromise;

  const isPayloadSignatureValid = await subtleCrypto.verify({ name: ECDSA_ALGORITHM_NAME, hash: ECDSA_HASH_ALGORITHM_NAME }, ecdsaPublicKey, signatureBytes, encryptedPayloadBytes);

  if (!isPayloadSignatureValid) {
    // oxlint-disable-next-line unicorn/error-message -- Invalid signatures intentionally fail without diagnostic details.
    throw new Error();
  }
};

/*
 * PAYLOAD DECRYPTION
 */

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { ignoreBOM: true });

let aesGcmKeyPromise: Promise<CryptoKey> | undefined;

const decryptPayload = async (subtleCrypto: SubtleCrypto, encryptedPayloadBytes: Uint8Array<ArrayBuffer>, elementLocalName: string): Promise<string> => {
  const initializationVectorBytes = encryptedPayloadBytes.subarray(0, AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES);
  const ciphertextBytes = encryptedPayloadBytes.subarray(AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES);

  aesGcmKeyPromise ??= subtleCrypto.importKey("raw", decodeBase64(ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64), { name: AES_GCM_ALGORITHM_NAME }, false, ["decrypt"]);
  const aesGcmKey = await aesGcmKeyPromise;

  const plaintextBuffer = await subtleCrypto.decrypt(
    {
      name: AES_GCM_ALGORITHM_NAME,
      iv: initializationVectorBytes,
      additionalData: TEXT_ENCODER.encode(createElementPayloadAssociatedData(elementLocalName)),
      tagLength: AES_GCM_TAG_LENGTH_BITS,
    },
    aesGcmKey,
    ciphertextBytes,
  );

  return TEXT_DECODER.decode(plaintextBuffer);
};
