/*
 * Astro Mail Obfuscation (SHARED)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

// SAFETY: fromBase64 is an optional native API, checked for availability before use.
const Uint8ArrayWithBase64Decoder = Uint8Array as typeof Uint8Array & {
  fromBase64?: (base64: string) => Uint8Array<ArrayBuffer>;
};

export const decodeBase64 = (base64: string): Uint8Array<ArrayBuffer> => {
  const { fromBase64: decodeBase64Natively } = Uint8ArrayWithBase64Decoder;

  if (decodeBase64Natively !== undefined) {
    return decodeBase64Natively(base64);
  }

  const binaryString = atob(base64);
  const decodedBytes = new Uint8Array(binaryString.length);

  for (let byteIndex = 0; byteIndex < binaryString.length; byteIndex += 1) {
    // atob() returns only byte values.
    const byteValue = binaryString.codePointAt(byteIndex);

    // byteIndex is always in range; this check only satisfies the type of codePointAt().
    if (byteValue !== undefined) {
      decodedBytes[byteIndex] = byteValue;
    }
  }

  return decodedBytes;
};

const BASE64_CHUNK_LENGTH_BYTES = 8192;

export const encodeBase64 = (bytes: Uint8Array): string => {
  // SAFETY: toBase64 is an optional native API, checked for availability before use.
  const { toBase64: encodeBase64Natively } = bytes as Uint8Array & { toBase64?: () => string };

  if (encodeBase64Natively !== undefined) {
    return encodeBase64Natively.call(bytes);
  }

  // Chunks keep large payloads within the argument limit of String.fromCodePoint().
  const binaryStringChunks: string[] = [];

  for (let chunkOffsetBytes = 0; chunkOffsetBytes < bytes.length; chunkOffsetBytes += BASE64_CHUNK_LENGTH_BYTES) {
    const chunkBytes = bytes.subarray(chunkOffsetBytes, chunkOffsetBytes + BASE64_CHUNK_LENGTH_BYTES);
    binaryStringChunks.push(String.fromCodePoint(...chunkBytes));
  }

  // Encoding chunks separately would introduce Base64 padding in the middle of the payload.
  return btoa(binaryStringChunks.join(""));
};
