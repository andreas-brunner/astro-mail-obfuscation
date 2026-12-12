/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { MiddlewareHandler } from "astro";

import { obfuscateDocumentHtml } from "./obfuscation.ts";
import type { RouteRenderingState } from "./routes.ts";
import { shouldObfuscateRoute } from "./routes.ts";
import { getObfuscationDependencies } from "./runtime.ts";
import { warnAboutAstroIslandContainerSkips, warnAboutSharedObfuscationDiagnostics, warnIgnoringErrors } from "./warnings.ts";

declare const ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME: string;
declare const ASTRO_MAIL_OBFUSCATION_ON_DEMAND_ROUTE_PATTERNS: readonly string[] | undefined;

// Match ASCII case-insensitively like HTML attribute names, avoiding Unicode case folding from /iu (for example, "s" matching U+017F).
const MARKER_ATTRIBUTE_NAME_PATTERN = new RegExp(
  ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME.replaceAll(/[A-Za-z]/gu, (letter) => `[${letter.toLowerCase()}${letter.toUpperCase()}]`),
  "u",
);

// Replacing invalid UTF-8 bytes would alter content before obfuscation.
const FATAL_TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export const onRequest: MiddlewareHandler = async (context, getNextResponse) => {
  const isInitialRouteSelectedForObfuscation = shouldObfuscateForInitialRoute(context);
  const originalResponse = await getNextResponse();

  try {
    // Skip excluded routes before reading the body so their responses can still stream.
    if (!isInitialRouteSelectedForObfuscation) {
      return originalResponse;
    }

    if (!isObfuscatableResponse(originalResponse)) {
      return originalResponse;
    }

    // Keep the original response available if no obfuscated response is produced.
    const originalHtml = FATAL_TEXT_DECODER.decode(await originalResponse.clone().arrayBuffer());

    if (!MARKER_ATTRIBUTE_NAME_PATTERN.test(originalHtml)) {
      return originalResponse;
    }

    const [cheerioModule, obfuscationConfig] = await getObfuscationDependencies();
    const obfuscationResult = await obfuscateDocumentHtml(originalHtml, obfuscationConfig, cheerioModule);
    const { obfuscatedHtml, firstUnobfuscatedMarkedElementLocalName, firstSkippedAstroIslandContainerElementLocalName } = obfuscationResult;
    let finalResponse = originalResponse;

    if (obfuscatedHtml !== null) {
      finalResponse = createObfuscatedResponse(originalResponse, obfuscatedHtml);
      await cancelOriginalResponseBodyIgnoringErrors(originalResponse);
    }

    if (firstUnobfuscatedMarkedElementLocalName !== null) {
      warnIgnoringErrors(context, `[astro-mail-obfuscation] A marked element was left unobfuscated. First affected element: <${firstUnobfuscatedMarkedElementLocalName}>.`);
    }

    warnAboutAstroIslandContainerSkips(context, firstSkippedAstroIslandContainerElementLocalName);
    warnAboutSharedObfuscationDiagnostics(context, obfuscationResult);

    return finalResponse;
  } catch {
    warnIgnoringErrors(context, "[astro-mail-obfuscation] Could not obfuscate the HTML response. Returning the original response unchanged.");

    return originalResponse;
  }
};

/*
 * ROUTE SELECTION
 */

const ON_DEMAND_ROUTE_PATTERNS: ReadonlySet<string> | undefined = ASTRO_MAIL_OBFUSCATION_ON_DEMAND_ROUTE_PATTERNS === undefined ? undefined : new Set(ASTRO_MAIL_OBFUSCATION_ON_DEMAND_ROUTE_PATTERNS);

// Astro preserves request-scoped locals across rewrite-driven middleware invocations.
const requestObfuscationDecisions = new WeakMap<object, boolean>();

const shouldObfuscateForInitialRoute = (context: RouteRenderingState & { readonly locals: object }): boolean => {
  const { locals: requestLocals } = context;
  const cachedDecision = requestObfuscationDecisions.get(requestLocals);

  if (cachedDecision !== undefined) {
    return cachedDecision;
  }

  const isRouteSelectedForObfuscation = ON_DEMAND_ROUTE_PATTERNS === undefined || shouldObfuscateRoute(ON_DEMAND_ROUTE_PATTERNS, context);
  requestObfuscationDecisions.set(requestLocals, isRouteSelectedForObfuscation);

  return isRouteSelectedForObfuscation;
};

/*
 * RESPONSE VALIDATION
 */

const PARTIAL_CONTENT_STATUS_CODE = 206;

const PARAMETER_QUOTE_LENGTH_CODE_UNITS = 1;

// Quoted values may contain semicolons; sticky matching prevents skipping malformed parameters before a charset.
const contentTypeParameterPattern = /\s*;\s*(?<parameterName>[!#$%&'*+\-.^_`|~0-9A-Za-z]+)\s*=\s*(?<parameterValue>"(?:\\[\s\S]|[^"\\])*"|[!#$%&'*+\-.^_`|~0-9A-Za-z]+)\s*/uy;

const isObfuscatableResponse = (response: Response): boolean => {
  const contentType = response.headers.get("content-type");

  return (
    contentType !== null &&
    isUtf8HtmlContentType(contentType) &&
    // Partial or encoded bodies cannot be rewritten as complete UTF-8 documents.
    response.status !== PARTIAL_CONTENT_STATUS_CODE &&
    !response.headers.has("content-encoding")
  );
};

const isUtf8HtmlContentType = (contentType: string): boolean => {
  const firstParameterDelimiterIndexCodeUnits = contentType.indexOf(";");
  const mimeType = (firstParameterDelimiterIndexCodeUnits === -1 ? contentType : contentType.slice(0, firstParameterDelimiterIndexCodeUnits)).trim().toLowerCase();

  if (mimeType !== "text/html") {
    return false;
  }

  if (firstParameterDelimiterIndexCodeUnits === -1) {
    return true;
  }

  return hasValidUtf8ContentTypeParameters(contentType, firstParameterDelimiterIndexCodeUnits);
};

const hasValidUtf8ContentTypeParameters = (contentType: string, firstParameterDelimiterIndexCodeUnits: number): boolean => {
  contentTypeParameterPattern.lastIndex = firstParameterDelimiterIndexCodeUnits;
  let hasCharset = false;

  while (contentTypeParameterPattern.lastIndex < contentType.length) {
    const parameterMatch = contentTypeParameterPattern.exec(contentType);
    const parameterName = parameterMatch?.groups?.parameterName;
    const parameterValue = parameterMatch?.groups?.parameterValue;

    if (parameterName === undefined || parameterValue === undefined) {
      return false;
    }

    if (parameterName.toLowerCase() !== "charset") {
      continue;
    }

    // Do not guess which charset a recipient would use when it is declared more than once.
    if (hasCharset) {
      return false;
    }

    hasCharset = true;

    if (!isUtf8Charset(unquoteHeaderParameterValue(parameterValue))) {
      return false;
    }
  }

  return true;
};

const unquoteHeaderParameterValue = (parameterValue: string): string => (parameterValue.startsWith('"') ? parameterValue.slice(PARAMETER_QUOTE_LENGTH_CODE_UNITS, -PARAMETER_QUOTE_LENGTH_CODE_UNITS).replaceAll(/\\(?<escapedCharacter>[\s\S])/gu, "$<escapedCharacter>") : parameterValue);

const isUtf8Charset = (charset: string): boolean => {
  try {
    // Resolve aliases such as "utf8" using the decoder's encoding rules.
    return new TextDecoder(charset).encoding === "utf-8";
  } catch {
    return false;
  }
};

/*
 * RESPONSE REPLACEMENT
 */

const STALE_HEADER_NAMES_AFTER_HTML_OBFUSCATION = ["accept-ranges", "content-digest", "content-length", "content-md5", "content-range", "digest", "etag", "repr-digest"] as const;

const createObfuscatedResponse = (originalResponse: Response, obfuscatedHtml: string): Response => {
  const headers = new Headers(originalResponse.headers);

  // Rewriting the body invalidates its size, validators, digests, and range metadata.
  for (const headerName of STALE_HEADER_NAMES_AFTER_HTML_OBFUSCATION) {
    headers.delete(headerName);
  }

  headers.set("content-type", "text/html; charset=utf-8");

  return new Response(obfuscatedHtml, {
    status: originalResponse.status,
    statusText: originalResponse.statusText,
    headers,
  });
};

const cancelOriginalResponseBodyIgnoringErrors = async (originalResponse: Response): Promise<void> => {
  try {
    // The original body can still hold buffered data after the clone has been read.
    await originalResponse.body?.cancel();
  } catch {
    // Cancellation failures must not discard the completed replacement response.
  }
};
