/*
 * Astro Mail Obfuscation (SHARED)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

/*
 * CRYPTOGRAPHIC PARAMETERS
 */

const BITS_PER_BYTE = 8;

export const AES_GCM_ALGORITHM_NAME = "AES-GCM";
export const AES_GCM_KEY_LENGTH_BYTES = 16;
export const AES_GCM_INITIALIZATION_VECTOR_LENGTH_BYTES = 12;
export const AES_GCM_TAG_LENGTH_BYTES = 16;
export const AES_GCM_TAG_LENGTH_BITS: number = AES_GCM_TAG_LENGTH_BYTES * BITS_PER_BYTE;

export const ECDSA_ALGORITHM_NAME = "ECDSA";
export const ECDSA_CURVE_NAME = "P-256";
export const ECDSA_HASH_ALGORITHM_NAME = "SHA-256";

// Web Crypto encodes P-256 signatures as two 32-byte integers.
export const ECDSA_SIGNATURE_LENGTH_BYTES = 64;

/*
 * ELEMENT PAYLOAD CONTEXT
 */

export const XHTML_NAMESPACE_URI = "http://www.w3.org/1999/xhtml";

// NUL cannot occur in an HTML element local name, so concatenated context fields remain unambiguous.
const ASSOCIATED_DATA_SEPARATOR = "\0";

const ELEMENT_PAYLOAD_PURPOSE = "payload";

// Binds payloads to the element local name after JavaScript's Unicode lowercasing.
// Distinct names that lowercase identically share the same context.
// Both encryption and decryption must encode this context as UTF-8.
export const createElementPayloadAssociatedData = (elementLocalName: string): string => [XHTML_NAMESPACE_URI, elementLocalName.toLowerCase(), ELEMENT_PAYLOAD_PURPOSE].join(ASSOCIATED_DATA_SEPARATOR);

/*
 * ELEMENT PAYLOAD SERIALIZATION
 */

const ELEMENT_PAYLOAD_ITEM_COUNT = 2;
const PAYLOAD_ATTRIBUTE_ITEM_COUNT = 2;

export type PayloadAttribute = readonly [attributeName: string, attributeValue: string];

type ElementPayload = readonly [payloadAttributes: readonly PayloadAttribute[], htmlContent: string];

export const serializeElementPayload = (payloadAttributes: readonly PayloadAttribute[], htmlContent: string): string => {
  const elementPayload: ElementPayload = [payloadAttributes, htmlContent];

  return JSON.stringify(elementPayload);
};

// Validates the payload structure without sanitizing HTML or attributes.
// The caller must verify the signature before restoring the content.
export const deserializeElementPayload = (serializedElementPayload: string): ElementPayload => {
  const elementPayload: unknown = JSON.parse(serializedElementPayload);

  if (!isElementPayload(elementPayload)) {
    // oxlint-disable-next-line unicorn/error-message -- Invalid payloads intentionally fail without diagnostic details.
    throw new Error();
  }

  return elementPayload;
};

const isElementPayload = (value: unknown): value is ElementPayload => {
  if (!Array.isArray(value) || value.length !== ELEMENT_PAYLOAD_ITEM_COUNT) {
    return false;
  }

  const payloadAttributes: unknown = value[0];
  const htmlContent: unknown = value[1];

  return Array.isArray(payloadAttributes) && payloadAttributes.every(isPayloadAttribute) && typeof htmlContent === "string";
};

const isPayloadAttribute = (value: unknown): value is PayloadAttribute => {
  if (!Array.isArray(value) || value.length !== PAYLOAD_ATTRIBUTE_ITEM_COUNT) {
    return false;
  }

  const attributeName: unknown = value[0];
  const attributeValue: unknown = value[1];

  return typeof attributeName === "string" && attributeName.length > 0 && typeof attributeValue === "string";
};
