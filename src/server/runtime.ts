/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import { decodeBase64 } from "../shared/base64.ts";
import { AES_GCM_ALGORITHM_NAME, ECDSA_ALGORITHM_NAME, ECDSA_CURVE_NAME } from "../shared/payload.ts";
import type { CheerioModule, ObfuscationConfig } from "./obfuscation.ts";

declare const ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64: string;
declare const ASTRO_MAIL_OBFUSCATION_ECDSA_PRIVATE_KEY_BASE64: string;
declare const ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME: string;
declare const ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME: string;

type ObfuscationDependencies = readonly [cheerioModule: CheerioModule, obfuscationConfig: ObfuscationConfig];

export class MissingCryptographicConfigError extends Error {
  constructor() {
    super('The "astro-mail-obfuscation" integration requires its build-time cryptographic configuration.');
    this.name = "MissingCryptographicConfigError";
  }
}

let obfuscationDependenciesPromise: Promise<ObfuscationDependencies> | undefined;

// oxlint-disable-next-line typescript/promise-function-async -- Preserve synchronous configuration errors and the shared initialization promise's identity.
export const getObfuscationDependencies = (): Promise<ObfuscationDependencies> => {
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when the integration has not defined its cryptographic configuration.
  if (typeof ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64 === "undefined") {
    throw new MissingCryptographicConfigError();
  }

  obfuscationDependenciesPromise ??= Promise.all([getCheerioModule(), createObfuscationConfig()]);

  return obfuscationDependenciesPromise;
};

export const getCheerioModule = async (): Promise<CheerioModule> => await import("cheerio");

const createObfuscationConfig = async (): Promise<ObfuscationConfig> => {
  const { subtle: subtleCrypto } = globalThis.crypto;
  const aesGcmKeyPromise = subtleCrypto.importKey("raw", decodeBase64(ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64), { name: AES_GCM_ALGORITHM_NAME }, false, ["encrypt"]);
  const ecdsaPrivateKeyPromise = subtleCrypto.importKey("pkcs8", decodeBase64(ASTRO_MAIL_OBFUSCATION_ECDSA_PRIVATE_KEY_BASE64), { name: ECDSA_ALGORITHM_NAME, namedCurve: ECDSA_CURVE_NAME }, false, ["sign"]);
  const [aesGcmKey, ecdsaPrivateKey] = await Promise.all([aesGcmKeyPromise, ecdsaPrivateKeyPromise]);

  return {
    aesGcmKey,
    ecdsaPrivateKey,
    markerAttributeName: ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME,
    signedPayloadBase64CarrierAttributeName: ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME,
  };
};
