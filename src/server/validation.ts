/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

/**
 * Configuration options for the Astro Mail Obfuscation integration.
 */
export interface AstroMailObfuscationOptions {
  /**
   * Automatically injects the client deobfuscation module into every Astro-rendered page during `astro build`.
   *
   * Set to `false` to load `astro-mail-obfuscation/client` yourself (for example, after bot detection or only on pages that use AES-GCM).
   *
   * @default true
   */
  readonly clientModuleInjection?: boolean | undefined;

  /**
   * Obfuscates the client deobfuscation module during `astro build`.
   *
   * Set to `false` to skip JavaScript obfuscation of the client module for easier debugging.
   * The client module then contains the decryption key and the random attribute name as readable strings.
   *
   * @default true
   */
  readonly clientModuleObfuscation?: boolean | undefined;

  /**
   * Disables the marker middleware so only the `<Obfuscation>` component is active.
   *
   * Preserves HTML streaming across all routes.
   * Required for the `entities` prop of the `<Obfuscation>` component.
   * When `componentOnlyMode` is `true`, `onDemandRoutePatterns` has no effect.
   *
   * @default false
   */
  readonly componentOnlyMode?: boolean | undefined;

  /**
   * Name of the HTML data attribute that marks elements for obfuscation.
   *
   * Must match `data-[a-z0-9_-]+` and must not start with `data-astro-`.
   *
   * @default "data-obfuscation"
   *
   * @example
   * ```js
   * mailObfuscation({ markerAttributeName: "data-shield" });
   * ```
   */
  readonly markerAttributeName?: string | undefined;

  /**
   * Exact Astro route patterns of on-demand routes for the marker middleware to process, such as `"/contact"` or `"/team/[slug]"`.
   *
   * Omit to process all on-demand routes, or pass `[]` to skip them and preserve HTML streaming.
   * Prerendered routes are always processed.
   * Selection happens once on the initial request (internal rewrites do not change it).
   * This option does not affect the `<Obfuscation>` component.
   * This option has no effect when `componentOnlyMode` is `true`.
   *
   * @example
   * ```js
   * mailObfuscation({ onDemandRoutePatterns: ["/contact", "/team/[slug]"] });
   * ```
   */
  readonly onDemandRoutePatterns?: readonly string[] | undefined;

  /**
   * Fixed Trusted Types policy name for Content Security Policies that restrict policy names with the `trusted-types` directive.
   *
   * Omit to generate a random name on each build.
   * Must match the CSP syntax for Trusted Types policy names (one or more characters from `A-Z`, `a-z`, `0-9`, `-`, `#`, `=`, `_`, `/`, `@`, `.`, or `%`) and must not be `"default"`.
   *
   * @example
   * ```js
   * mailObfuscation({ trustedTypesPolicyName: "a7f3c9b" });
   * ```
   */
  readonly trustedTypesPolicyName?: string | undefined;
}

export interface ResolvedOptions {
  readonly clientModuleInjection: boolean;
  readonly clientModuleObfuscation: boolean;
  readonly componentOnlyMode: boolean;
  readonly markerAttributeName: string;
  readonly onDemandRoutePatterns: readonly string[] | undefined;
  readonly trustedTypesPolicyName: string | undefined;
}

interface UnvalidatedOptions {
  readonly clientModuleInjection?: unknown;
  readonly clientModuleObfuscation?: unknown;
  readonly componentOnlyMode?: unknown;
  readonly markerAttributeName?: unknown;
  readonly onDemandRoutePatterns?: unknown;
  readonly trustedTypesPolicyName?: unknown;
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve the untrusted options object at the integration boundary.
export const resolveOptions = (options: unknown = {}): ResolvedOptions => {
  if (!isOptionsObject(options)) {
    throw new TypeError('The "astro-mail-obfuscation" integration requires its options to be an object.');
  }

  const clientModuleInjection = resolveBooleanOption(options.clientModuleInjection, "clientModuleInjection", true);
  const clientModuleObfuscation = resolveBooleanOption(options.clientModuleObfuscation, "clientModuleObfuscation", true);
  const componentOnlyMode = resolveBooleanOption(options.componentOnlyMode, "componentOnlyMode", false);

  const markerAttributeName = resolveStringOption(options.markerAttributeName, "markerAttributeName") ?? "data-obfuscation";

  if (markerAttributeName.startsWith("data-astro-")) {
    throw new TypeError('The "astro-mail-obfuscation" integration requires the "markerAttributeName" option to use a name that does not start with "data-astro-".');
  }

  if (!/^data-[a-z0-9_-]+$/u.test(markerAttributeName)) {
    throw new TypeError('The "astro-mail-obfuscation" integration requires the "markerAttributeName" option to use a name that starts with "data-" followed by one or more lowercase ASCII letters, digits, underscores, or hyphens.');
  }

  const onDemandRoutePatterns = resolveOnDemandRoutePatterns(options.onDemandRoutePatterns);

  const trustedTypesPolicyName = resolveStringOption(options.trustedTypesPolicyName, "trustedTypesPolicyName");

  if (trustedTypesPolicyName === "default") {
    throw new TypeError('The "astro-mail-obfuscation" integration requires the "trustedTypesPolicyName" option to use a name other than "default".');
  }

  // CSP trusted-types directive grammar (tt-policy-name): 1*( ALPHA / DIGIT / "-" / "#" / "=" / "_" / "/" / "@" / "." / "%" ).
  if (trustedTypesPolicyName !== undefined && !/^[A-Za-z0-9#=_/@.%-]+$/u.test(trustedTypesPolicyName)) {
    throw new TypeError('The "astro-mail-obfuscation" integration requires the "trustedTypesPolicyName" option to match the CSP syntax for Trusted Types policy names (a non-empty string containing only ASCII letters, digits, "-", "#", "=", "_", "/", "@", ".", or "%").');
  }

  return {
    clientModuleInjection,
    clientModuleObfuscation,
    componentOnlyMode,
    markerAttributeName,
    onDemandRoutePatterns,
    trustedTypesPolicyName,
  };
};

const isOptionsObject = (value: unknown): value is UnvalidatedOptions => value !== null && typeof value === "object" && !Array.isArray(value);

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve an untrusted option at the integration boundary.
const resolveBooleanOption = (value: unknown, optionName: string, defaultValue: boolean): boolean => {
  if (value === undefined) {
    return defaultValue;
  }

  if (!isBoolean(value)) {
    throw new TypeError(`The "astro-mail-obfuscation" integration requires the "${optionName}" option to be a boolean.`);
  }

  return value;
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve an untrusted option at the integration boundary.
const resolveStringOption = (value: unknown, optionName: string): string | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!isString(value)) {
    throw new TypeError(`The "astro-mail-obfuscation" integration requires the "${optionName}" option to be a string.`);
  }

  return value;
};

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Validate and resolve an untrusted option at the integration boundary.
const resolveOnDemandRoutePatterns = (value: unknown): readonly string[] | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    throw new TypeError('The "astro-mail-obfuscation" integration requires the "onDemandRoutePatterns" option to be an array of strings.');
  }

  // Use the built-in iterator to visit holes and ignore custom array iterators.
  const inputOnDemandRoutePatterns: Iterable<unknown> = Array.prototype.values.call(value);
  const resolvedOnDemandRoutePatterns: string[] = [];

  for (const routePattern of inputOnDemandRoutePatterns) {
    if (!isString(routePattern)) {
      throw new TypeError('The "astro-mail-obfuscation" integration requires each entry in the "onDemandRoutePatterns" option to be a string.');
    }

    resolvedOnDemandRoutePatterns.push(routePattern);
  }

  return resolvedOnDemandRoutePatterns;
};

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const isString = (value: unknown): value is string => typeof value === "string";
