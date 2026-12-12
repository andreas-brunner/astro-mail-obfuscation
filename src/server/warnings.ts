/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { AstroIntegrationLogger } from "astro";

import type { SharedObfuscationDiagnostics, TargetSkipDiagnosticReason, TargetSkipDiagnostics, UnrestorableAttributeDiagnostic } from "./obfuscation.ts";

export interface WarningContext {
  readonly url: URL;
  readonly logger?: Pick<AstroIntegrationLogger, "warn">;
}

export const warnAboutAstroIslandContainerSkips = (context: WarningContext, firstSkippedAstroIslandContainerElementLocalName: string | null): void => {
  if (firstSkippedAstroIslandContainerElementLocalName === null) {
    return;
  }

  warnIgnoringErrors(context, `[astro-mail-obfuscation] A marked element contains an <astro-island> element. The marked element was skipped, including its marked descendants; its content was left unobfuscated by the middleware. First affected element: <${firstSkippedAstroIslandContainerElementLocalName}>.`);
};

export const warnAboutSharedObfuscationDiagnostics = (context: WarningContext, sharedObfuscationDiagnostics: SharedObfuscationDiagnostics): void => {
  warnAboutCustomizedBuiltInSkips(context, sharedObfuscationDiagnostics.firstSkippedCustomizedBuiltInElementLocalName);
  warnAboutUnrestorableAttributes(context, sharedObfuscationDiagnostics.firstUnrestorableAttributeDiagnostic);
  warnAboutObfuscatedScriptContainers(context, sharedObfuscationDiagnostics.firstObfuscatedScriptContainerElementLocalName);
  warnAboutTargetSkipDiagnostics(context, sharedObfuscationDiagnostics.targetSkipDiagnostics);
};

const warnAboutCustomizedBuiltInSkips = (context: WarningContext, firstSkippedCustomizedBuiltInElementLocalName: string | null): void => {
  if (firstSkippedCustomizedBuiltInElementLocalName === null) {
    return;
  }

  warnIgnoringErrors(
    context,
    `[astro-mail-obfuscation] An obfuscation target has an "is" attribute. The target was skipped, including its marked descendants, because customized built-in lifecycle callbacks can run before restoration; its content may remain unobfuscated. Obfuscate a supported HTML element enclosing it instead. First affected element: <${firstSkippedCustomizedBuiltInElementLocalName}>.`,
  );
};

const warnAboutUnrestorableAttributes = (context: WarningContext, firstUnrestorableAttributeDiagnostic: UnrestorableAttributeDiagnostic | null): void => {
  if (firstUnrestorableAttributeDiagnostic === null) {
    return;
  }

  warnIgnoringErrors(
    context,
    `[astro-mail-obfuscation] An attribute name is outside the subset supported for restoration with setAttribute(). The attribute was left unobfuscated. First affected attribute: ${JSON.stringify(firstUnrestorableAttributeDiagnostic.attributeName)} on <${firstUnrestorableAttributeDiagnostic.elementLocalName}>.`,
  );
};

const warnAboutObfuscatedScriptContainers = (context: WarningContext, firstObfuscatedScriptContainerElementLocalName: string | null): void => {
  if (firstObfuscatedScriptContainerElementLocalName === null) {
    return;
  }

  warnIgnoringErrors(context, `[astro-mail-obfuscation] Obfuscated content contains a <script> element. Script execution is not triggered during restoration. First affected element: <${firstObfuscatedScriptContainerElementLocalName}>.`);
};

const TARGET_SKIP_DIAGNOSTIC_WARNING_MESSAGES: Readonly<Record<TargetSkipDiagnosticReason, (firstSkippedTargetElementLocalName: string) => string>> = {
  isInsideClosedShadowRoot: (firstSkippedTargetElementLocalName) => `[astro-mail-obfuscation] An obfuscation target is inside a closed shadow root and cannot be obfuscated. The target was skipped; its content may remain unobfuscated. First affected element: <${firstSkippedTargetElementLocalName}>.`,

  hasDeclarativeShadowRoot: (firstSkippedTargetElementLocalName) =>
    `[astro-mail-obfuscation] An obfuscation target is or contains a <template> element declaring a shadow root, which cannot be recreated during restoration. The target was skipped; its content may remain unobfuscated. Obfuscate supported HTML elements inside an open shadow root instead. First affected element: <${firstSkippedTargetElementLocalName}>.`,

  hasNoscriptDescendant: (firstSkippedTargetElementLocalName) =>
    `[astro-mail-obfuscation] An obfuscation target contains an HTML <noscript> element. The target was skipped; its content may remain unobfuscated. Move the <noscript> element outside marked elements and <Obfuscation> slots. First affected element: <${firstSkippedTargetElementLocalName}>.`,
};

const warnAboutTargetSkipDiagnostics = (context: WarningContext, targetSkipDiagnostics: TargetSkipDiagnostics): void => {
  for (const [targetSkipDiagnosticReason, firstSkippedTargetElementLocalName] of targetSkipDiagnostics) {
    warnIgnoringErrors(context, TARGET_SKIP_DIAGNOSTIC_WARNING_MESSAGES[targetSkipDiagnosticReason](firstSkippedTargetElementLocalName));
  }
};

export const warnIgnoringErrors = (context: WarningContext, warningMessage: string): void => {
  try {
    const contextualWarningMessage = `${warningMessage} Page: ${JSON.stringify(context.url.pathname)}.`;

    // Added in astro@7.0.0.
    // https://docs.astro.build/en/reference/api-reference/#logger
    const { logger } = context;

    if (logger === undefined) {
      console.warn(contextualWarningMessage);
    } else {
      logger.warn(contextualWarningMessage);
    }
  } catch {
    // Logging failures must not interrupt content processing.
  }
};
