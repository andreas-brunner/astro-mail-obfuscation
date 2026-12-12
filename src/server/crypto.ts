/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import { encodeBase64 } from "../shared/base64.ts";
import { AES_GCM_ALGORITHM_NAME, AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES, AES_GCM_TAG_LENGTH_BITS, ECDSA_ALGORITHM_NAME, ECDSA_HASH_ALGORITHM_NAME } from "../shared/payload.ts";

/*
 * RANDOM NAME GENERATION
 */

const MAXIMUM_RANDOM_DATA_ATTRIBUTE_NAME_GENERATION_ATTEMPT_COUNT = 100;

const MINIMUM_RANDOM_NAME_TOKEN_ENTROPY_LENGTH_BYTES = 6;
const RANDOM_NAME_TOKEN_ENTROPY_LENGTH_VARIANT_COUNT = 4;
const RANDOM_NAME_TOKEN_ENTROPY_LENGTH_SAMPLE_BYTE_COUNT = 1;

const HEX_DIGITS_PER_BYTE = 2;
const HEX_RADIX = 16;

export const generateRandomDataAttributeName = (markerAttributeName: string): string => {
  for (let attemptIndex = 0; attemptIndex < MAXIMUM_RANDOM_DATA_ATTRIBUTE_NAME_GENERATION_ATTEMPT_COUNT; attemptIndex += 1) {
    const randomNameToken = generateRandomNameToken();
    const attributeName = `data-${randomNameToken}`;

    if (attributeName !== markerAttributeName) {
      return attributeName;
    }
  }

  throw new Error('The "astro-mail-obfuscation" integration could not generate a data attribute name other than the value of the "markerAttributeName" option.');
};

export const generateRandomNameToken = (): string => {
  // Vary the length too so generated identifiers do not all have the same recognizable shape.
  const [randomByte] = globalThis.crypto.getRandomValues(new Uint8Array(RANDOM_NAME_TOKEN_ENTROPY_LENGTH_SAMPLE_BYTE_COUNT));

  if (randomByte === undefined) {
    throw new Error('The "astro-mail-obfuscation" integration could not generate a random byte for a name token.');
  }

  const entropyLengthBytes = MINIMUM_RANDOM_NAME_TOKEN_ENTROPY_LENGTH_BYTES + (randomByte % RANDOM_NAME_TOKEN_ENTROPY_LENGTH_VARIANT_COUNT);

  return generateRandomHex(entropyLengthBytes);
};

const generateRandomHex = (lengthBytes: number): string => {
  const randomBytes = globalThis.crypto.getRandomValues(new Uint8Array(lengthBytes));

  return Array.from(randomBytes, (byte) => byte.toString(HEX_RADIX).padStart(HEX_DIGITS_PER_BYTE, "0")).join("");
};

/*
 * PAYLOAD ENCRYPTION AND SIGNING
 */

const TEXT_ENCODER = new TextEncoder();

export const encryptAndSignPayload = async (plaintext: string, aesGcmKey: CryptoKey, ecdsaPrivateKey: CryptoKey, associatedData: string): Promise<string> => {
  const { subtle: subtleCrypto } = globalThis.crypto;
  const encryptedPayloadBytes = await encryptPayload(subtleCrypto, plaintext, aesGcmKey, associatedData);

  // The AES key is sent to the client, so sign with a key that remains on the server.
  const signatureBytes = await signPayload(subtleCrypto, encryptedPayloadBytes, ecdsaPrivateKey);
  const signedPayloadBytes = concatenateBytes(signatureBytes, encryptedPayloadBytes);

  return encodeBase64(signedPayloadBytes);
};

const encryptPayload = async (subtleCrypto: SubtleCrypto, plaintext: string, aesGcmKey: CryptoKey, associatedData: string): Promise<Uint8Array<ArrayBuffer>> => {
  // Each payload needs a fresh initialization vector because all payloads in a build share the AES key.
  const initializationVectorBytes = globalThis.crypto.getRandomValues(new Uint8Array(AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES));

  const ciphertextBytes = new Uint8Array(
    await subtleCrypto.encrypt(
      {
        name: AES_GCM_ALGORITHM_NAME,
        iv: initializationVectorBytes,
        additionalData: TEXT_ENCODER.encode(associatedData),
        tagLength: AES_GCM_TAG_LENGTH_BITS,
      },
      aesGcmKey,
      TEXT_ENCODER.encode(plaintext),
    ),
  );

  return concatenateBytes(initializationVectorBytes, ciphertextBytes);
};

const signPayload = async (subtleCrypto: SubtleCrypto, encryptedPayloadBytes: Uint8Array<ArrayBuffer>, ecdsaPrivateKey: CryptoKey): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await subtleCrypto.sign({ name: ECDSA_ALGORITHM_NAME, hash: ECDSA_HASH_ALGORITHM_NAME }, ecdsaPrivateKey, encryptedPayloadBytes));

const concatenateBytes = (firstBytes: Uint8Array, secondBytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const concatenatedBytes = new Uint8Array(firstBytes.length + secondBytes.length);
  concatenatedBytes.set(firstBytes, 0);
  concatenatedBytes.set(secondBytes, firstBytes.length);

  return concatenatedBytes;
};
