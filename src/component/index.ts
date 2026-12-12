/*
 * Astro Mail Obfuscation (COMPONENT)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import { InvalidFragmentContentError, obfuscateFragmentHtml } from "../server/obfuscation.ts";
import { getObfuscationDependencies, MissingIntegrationError } from "../server/runtime.ts";
import type { WarningContext } from "../server/warnings.ts";
import { warnAboutSharedObfuscationDiagnostics, warnIgnoringErrors } from "../server/warnings.ts";

declare const ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: boolean;

export const obfuscateComponentHtml = async (originalHtml: string, context: WarningContext): Promise<string> => {
  // oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when the integration is not registered.
  if (typeof ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER !== "undefined" && ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER) {
    return originalHtml;
  }

  try {
    const [cheerioModule, obfuscationConfig] = await getObfuscationDependencies();
    const obfuscationResult = await obfuscateFragmentHtml(originalHtml, obfuscationConfig, cheerioModule);

    if (obfuscationResult === null) {
      warnIgnoringErrors(context, "[astro-mail-obfuscation] The <Obfuscation> component contains an <astro-island> element. Component-level obfuscation was skipped. Returning the original component content unchanged.");

      return originalHtml;
    }

    warnAboutSharedObfuscationDiagnostics(context, obfuscationResult);

    return obfuscationResult.obfuscatedHtml;
  } catch (error) {
    const warningMessage = error instanceof MissingIntegrationError || error instanceof InvalidFragmentContentError ? error.message : "Could not obfuscate the <Obfuscation> component content.";
    warnIgnoringErrors(context, `[astro-mail-obfuscation] ${warningMessage} Returning the original component content unchanged.`);

    return originalHtml;
  }
};
