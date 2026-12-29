/*
 * Astro Mail Obfuscation (COMPONENT)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { FragmentObfuscationResult } from "../server/obfuscation.ts";
import { InvalidFragmentContentError, obfuscateFragmentHtml, obfuscateFragmentHtmlWithCharacterReferences } from "../server/obfuscation.ts";
import { getCheerioModule, getObfuscationDependencies, MissingCryptographicConfigError } from "../server/runtime.ts";
import type { WarningContext } from "../server/warnings.ts";
import { warnAboutIgnoredEntitiesProp, warnAboutInvalidEntitiesProp, warnAboutSharedObfuscationDiagnostics, warnAboutUnregisteredIntegration, warnIgnoringErrors } from "../server/warnings.ts";

declare const ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE: boolean;
declare const ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: boolean;

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve the untrusted prop at the component boundary.
export const obfuscateComponentHtml = async (originalHtml: string, context: WarningContext, entities?: unknown): Promise<string> => {
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when the integration is not registered.
  const isIntegrationRegistered = typeof ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER !== "undefined";

  // Check the prop before returning early during astro dev.
  // Astro does not render on-demand pages during astro build.
  const shouldUseCharacterReferences = resolveCharacterReferenceUsage(entities, isIntegrationRegistered, context);

  if (isIntegrationRegistered && ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER) {
    return originalHtml;
  }

  try {
    const obfuscationResult = shouldUseCharacterReferences ? await obfuscateComponentHtmlWithCharacterReferences(originalHtml) : await obfuscateComponentHtmlWithEncryption(originalHtml);

    if (obfuscationResult === null) {
      warnIgnoringErrors(context, "[astro-mail-obfuscation] The <Obfuscation> component contains an <astro-island> element. Component-level obfuscation was skipped. Returning the original component content unchanged.");

      return originalHtml;
    }

    warnAboutSharedObfuscationDiagnostics(context, obfuscationResult);

    return obfuscationResult.obfuscatedHtml;
  } catch (error) {
    const warningMessage = error instanceof MissingCryptographicConfigError || error instanceof InvalidFragmentContentError ? error.message : "Could not obfuscate the <Obfuscation> component content.";
    warnIgnoringErrors(context, `[astro-mail-obfuscation] ${warningMessage} Returning the original component content unchanged.`);

    return originalHtml;
  }
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve the untrusted prop at the component boundary.
const resolveCharacterReferenceUsage = (entities: unknown, isIntegrationRegistered: boolean, context: WarningContext): boolean => {
  if (!isEntitiesProp(entities)) {
    warnAboutInvalidEntitiesProp(context);
  }

  // Invalid values must not select the weaker protection.
  const isCharacterReferenceUsageRequested = entities === true;

  if (!isIntegrationRegistered) {
    if (!isCharacterReferenceUsageRequested) {
      warnAboutUnregisteredIntegration(context);
    }

    return true;
  }

  // Parsing decodes numeric character references, so the marker middleware can write the original text back into the HTML.
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when another version of the package registered the integration.
  if (isCharacterReferenceUsageRequested && (typeof ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE === "undefined" || !ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE)) {
    warnAboutIgnoredEntitiesProp(context);

    return false;
  }

  return isCharacterReferenceUsageRequested;
};

const isEntitiesProp = (value: unknown): value is boolean | undefined => value === undefined || typeof value === "boolean";

const obfuscateComponentHtmlWithCharacterReferences = async (originalHtml: string): Promise<FragmentObfuscationResult | null> => {
  const cheerioModule = await getCheerioModule();

  return obfuscateFragmentHtmlWithCharacterReferences(originalHtml, cheerioModule);
};

const obfuscateComponentHtmlWithEncryption = async (originalHtml: string): Promise<FragmentObfuscationResult | null> => {
  const [cheerioModule, obfuscationConfig] = await getObfuscationDependencies();

  return await obfuscateFragmentHtml(originalHtml, obfuscationConfig, cheerioModule);
};
