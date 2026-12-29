/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import { realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";
import type { Plugin } from "vite";

import { encodeBase64 } from "../shared/base64.ts";
import { AES_GCM_KEY_LENGTH_BYTES, ECDSA_ALGORITHM_NAME, ECDSA_CURVE_NAME } from "../shared/payload.ts";
import { generateRandomDataAttributeName, generateRandomNameToken } from "./crypto.ts";
import { assertOnDemandRoutePatternsMatchResolvedRoutes } from "./routes.ts";
import type { AstroMailObfuscationOptions, ResolvedOptions } from "./validation.ts";
import { resolveOptions } from "./validation.ts";

export type { AstroMailObfuscationOptions } from "./validation.ts";

/**
 * Creates the Astro Mail Obfuscation integration.
 *
 * Obfuscates marked elements and `<Obfuscation>` content for production builds and restores them in the browser.
 * Disabled during `astro dev`.
 * Register only once per project.
 *
 * @param options - Optional integration settings.
 *
 * @example
 * ```js
 * import { defineConfig } from "astro/config";
 * import mailObfuscation from "astro-mail-obfuscation";
 *
 * export default defineConfig({
 *   integrations: [mailObfuscation()],
 * });
 * ```
 */
export default function createAstroMailObfuscationIntegration(options: AstroMailObfuscationOptions = {}): AstroIntegration {
  const resolvedOptions = resolveOptions(options);

  // Keep validation enabled if the route hook is called directly before setup.
  let shouldValidateResolvedRoutes = true;

  return {
    name: "astro-mail-obfuscation",
    hooks: {
      async "astro:config:setup"(configSetupContext) {
        const { command, config: astroConfig, isRestart, logger, updateConfig, injectScript, addMiddleware } = configSetupContext;
        const integrationCount = astroConfig.integrations.filter(({ name }) => name === "astro-mail-obfuscation").length;

        if (integrationCount > 1) {
          throw new Error('The "astro-mail-obfuscation" integration requires that it be added only once to an Astro configuration.');
        }

        // Use Astro's command, not NODE_ENV or Vite's configurable mode.
        shouldValidateResolvedRoutes = command === "build";

        if (command === "dev") {
          updateConfig({
            vite: {
              define: {
                ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE: serializeViteDefinition(resolvedOptions.componentOnlyMode),
                ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: "true",
              },

              // The built client module is self-contained, so Vite can load it directly instead of pre-bundling it.
              optimizeDeps: { exclude: ["astro-mail-obfuscation/client"] },
            },
          });

          if (!isRestart) {
            logger.info('Obfuscation is disabled during "astro dev". Use "astro build" and "astro preview" to verify obfuscated output.');
          }

          return;
        }

        if (command !== "build") {
          return;
        }

        const { clientViteDefinitions, serverOnlyViteDefinitions } = await createViteDefinitions(resolvedOptions);
        const vitePlugins: Plugin[] = resolvedOptions.clientModuleObfuscation ? [createClientModuleObfuscationPlugin(clientViteDefinitions)] : [];

        if (resolvedOptions.clientModuleInjection) {
          vitePlugins.push(createImageServiceEnvironmentPlugin());
        }

        updateConfig({
          vite: {
            define: { ...clientViteDefinitions, ...serverOnlyViteDefinitions },
            plugins: vitePlugins,
          },
        });

        if (resolvedOptions.clientModuleInjection) {
          const clientModuleSpecifier = JSON.stringify(new URL("client/index.js", import.meta.url).href);

          // before-hydration runs before island hydration only on pages with islands; page covers pages without islands, while ES modules evaluate once.
          // Islands do not hydrate until the before-hydration script finishes.
          // This script runs only once, so islands parsed later hydrate without waiting.
          // Astro joins the before-hydration scripts of all integrations into one module, so the imported name must be unique.
          injectScript("before-hydration", `import { deobfuscate as astroMailObfuscationDeobfuscate } from ${clientModuleSpecifier}; await astroMailObfuscationDeobfuscate();`);
          injectScript("page", `import ${clientModuleSpecifier};`);
        }

        if (resolvedOptions.componentOnlyMode) {
          return;
        }

        addMiddleware({
          entrypoint: new URL("middleware.js", import.meta.url),
          order: "pre",
        });
      },

      "astro:routes:resolved"(routesResolvedContext) {
        const { routes: resolvedRoutes } = routesResolvedContext;

        if (!shouldValidateResolvedRoutes || resolvedOptions.componentOnlyMode) {
          return;
        }

        assertOnDemandRoutePatternsMatchResolvedRoutes(resolvedOptions.onDemandRoutePatterns, resolvedRoutes);
      },
    },
  };
}

/*
 * VITE DEFINITIONS
 */

const CLIENT_VITE_DEFINITION_NAMES = ["ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64", "ASTRO_MAIL_OBFUSCATION_ECDSA_PUBLIC_KEY_BASE64", "ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER", "ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME", "ASTRO_MAIL_OBFUSCATION_TRUSTED_TYPES_POLICY_NAME"] as const;

type ClientViteDefinitionName = (typeof CLIENT_VITE_DEFINITION_NAMES)[number];

type ClientViteDefinitions = Readonly<Record<ClientViteDefinitionName, string>>;

interface ServerOnlyViteDefinitions {
  readonly ASTRO_MAIL_OBFUSCATION_ECDSA_PRIVATE_KEY_BASE64: string;
  readonly ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE: string;
  readonly ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME: string;
  readonly ASTRO_MAIL_OBFUSCATION_ON_DEMAND_ROUTE_PATTERNS: string;
}

interface ViteDefinitions {
  readonly clientViteDefinitions: ClientViteDefinitions;
  readonly serverOnlyViteDefinitions: ServerOnlyViteDefinitions;
}

const createViteDefinitions = async (resolvedOptions: ResolvedOptions): Promise<ViteDefinitions> => {
  const { componentOnlyMode, markerAttributeName, onDemandRoutePatterns, trustedTypesPolicyName } = resolvedOptions;
  const { aesGcmKeyBytes, ecdsaPrivateKeyBytes, ecdsaPublicKeyBytes } = await generateCryptographicMaterial();
  const signedPayloadBase64CarrierAttributeName = generateRandomDataAttributeName(markerAttributeName);
  const resolvedTrustedTypesPolicyName = trustedTypesPolicyName ?? generateRandomNameToken();

  return {
    clientViteDefinitions: {
      ASTRO_MAIL_OBFUSCATION_AES_GCM_KEY_BASE64: serializeViteDefinition(encodeBase64(aesGcmKeyBytes)),
      ASTRO_MAIL_OBFUSCATION_ECDSA_PUBLIC_KEY_BASE64: serializeViteDefinition(encodeBase64(ecdsaPublicKeyBytes)),
      ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: "false",
      ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME: serializeViteDefinition(signedPayloadBase64CarrierAttributeName),
      ASTRO_MAIL_OBFUSCATION_TRUSTED_TYPES_POLICY_NAME: serializeViteDefinition(resolvedTrustedTypesPolicyName),
    },

    serverOnlyViteDefinitions: {
      ASTRO_MAIL_OBFUSCATION_ECDSA_PRIVATE_KEY_BASE64: serializeViteDefinition(encodeBase64(ecdsaPrivateKeyBytes)),
      ASTRO_MAIL_OBFUSCATION_IS_COMPONENT_ONLY_MODE: serializeViteDefinition(componentOnlyMode),
      ASTRO_MAIL_OBFUSCATION_MARKER_ATTRIBUTE_NAME: serializeViteDefinition(markerAttributeName),
      ASTRO_MAIL_OBFUSCATION_ON_DEMAND_ROUTE_PATTERNS: serializeViteDefinition(onDemandRoutePatterns),
    },
  };
};

interface CryptographicMaterial {
  readonly aesGcmKeyBytes: Uint8Array;
  readonly ecdsaPrivateKeyBytes: Uint8Array;
  readonly ecdsaPublicKeyBytes: Uint8Array;
}

const generateCryptographicMaterial = async (): Promise<CryptographicMaterial> => {
  const { subtle: subtleCrypto } = globalThis.crypto;
  const aesGcmKeyBytes = globalThis.crypto.getRandomValues(new Uint8Array(AES_GCM_KEY_LENGTH_BYTES));

  const ecdsaKeyPair = await subtleCrypto.generateKey(
    {
      name: ECDSA_ALGORITHM_NAME,
      namedCurve: ECDSA_CURVE_NAME,
    },
    true,
    ["sign", "verify"],
  );

  const [ecdsaPrivateKeyBuffer, ecdsaPublicKeyBuffer] = await Promise.all([subtleCrypto.exportKey("pkcs8", ecdsaKeyPair.privateKey), subtleCrypto.exportKey("raw", ecdsaKeyPair.publicKey)]);

  return {
    aesGcmKeyBytes,
    ecdsaPrivateKeyBytes: new Uint8Array(ecdsaPrivateKeyBuffer),
    ecdsaPublicKeyBytes: new Uint8Array(ecdsaPublicKeyBuffer),
  };
};

const serializeViteDefinition = (value: boolean | string | readonly string[] | undefined): string => JSON.stringify(value) ?? "undefined";

/*
 * CLIENT MODULE OBFUSCATION
 */

// Match standalone names in source text (including strings and comments), excluding adjacent identifier characters and direct dot-prefixed property accesses.
const CLIENT_VITE_DEFINITION_PATTERN = new RegExp(`(?<![\\p{ID_Continue}$.])(?:${CLIENT_VITE_DEFINITION_NAMES.join("|")})(?![\\p{ID_Continue}$])`, "gu");

// Query and fragment suffixes start after the known entrypoint, preserving literal # in directory names.
const LINKED_CLIENT_MODULE_ENTRYPOINT_ID_PATTERN = /^(?<filePath>.*?[/\\]client[/\\]index\.js)(?:[?#].*)?$/su;

interface CachedClientModuleTransform {
  readonly originalCode: string;
  readonly obfuscatedCodePromise: Promise<string>;
}

const createClientModuleObfuscationPlugin = (clientViteDefinitions: ClientViteDefinitions): Plugin => {
  const isClientModule = createClientModuleMatcher();
  const clientViteDefinitionValues: ReadonlyMap<string, string> = new Map(Object.entries(clientViteDefinitions));

  // Share pending and completed transforms across Vite build environments.
  const cachedClientModuleTransforms = new Map<string, CachedClientModuleTransform>();

  return {
    name: "astro-mail-obfuscation:client",
    apply: "build",
    enforce: "post",

    async transform(originalCode, moduleId) {
      if (!(await isClientModule(moduleId))) {
        return null;
      }

      let cachedClientModuleTransform: CachedClientModuleTransform | undefined;

      try {
        const existingClientModuleTransform = cachedClientModuleTransforms.get(moduleId);

        if (existingClientModuleTransform?.originalCode === originalCode) {
          cachedClientModuleTransform = existingClientModuleTransform;
        } else {
          // Vite applies define replacements after this post-transform hook, so replace client definitions before obfuscation.
          const resolvedClientModuleCode = replaceClientViteDefinitions(originalCode, clientViteDefinitionValues);
          cachedClientModuleTransform = { originalCode, obfuscatedCodePromise: obfuscateClientModuleCode(resolvedClientModuleCode) };
          cachedClientModuleTransforms.set(moduleId, cachedClientModuleTransform);
        }

        return {
          code: await cachedClientModuleTransform.obfuscatedCodePromise,
          map: null,
        };
      } catch (error) {
        // A failed transform must not evict a newer source for the same module.
        if (cachedClientModuleTransform !== undefined && cachedClientModuleTransforms.get(moduleId) === cachedClientModuleTransform) {
          cachedClientModuleTransforms.delete(moduleId);
        }

        throw new Error('The "astro-mail-obfuscation" integration could not obfuscate the client module code while the "clientModuleObfuscation" option is enabled.', { cause: error });
      }
    },
  };
};

const createClientModuleMatcher = (): ((moduleId: string) => Promise<boolean>) => {
  const clientModuleDirectoryUrl = new URL("client/", import.meta.url);
  const clientModuleDirectoryId = normalizeModuleId(fileURLToPath(clientModuleDirectoryUrl));
  const clientModuleEntrypointPath = fileURLToPath(new URL("index.js", clientModuleDirectoryUrl));
  let canonicalClientModuleEntrypointIdPromise: Promise<string | undefined> | undefined;

  return async (moduleId) => {
    if (normalizeModuleId(moduleId).startsWith(clientModuleDirectoryId)) {
      return true;
    }

    const candidateFilePath = LINKED_CLIENT_MODULE_ENTRYPOINT_ID_PATTERN.exec(moduleId)?.groups?.filePath;

    if (candidateFilePath === undefined || !path.isAbsolute(candidateFilePath)) {
      return false;
    }

    canonicalClientModuleEntrypointIdPromise ??= resolveCanonicalModuleId(clientModuleEntrypointPath);
    const [canonicalClientModuleEntrypointId, canonicalCandidateModuleId] = await Promise.all([canonicalClientModuleEntrypointIdPromise, resolveCanonicalModuleId(candidateFilePath)]);

    return canonicalClientModuleEntrypointId !== undefined && canonicalClientModuleEntrypointId === canonicalCandidateModuleId;
  };
};

const resolveCanonicalModuleId = async (filePath: string): Promise<string | undefined> => {
  try {
    return normalizeModuleId(await realpath(filePath));
  } catch {
    return undefined;
  }
};

const normalizeModuleId = (moduleId: string): string => path.posix.normalize(moduleId.replaceAll("\\", "/")).replace(/^[A-Z](?=:\/)/u, (driveLetter) => driveLetter.toLowerCase());

const replaceClientViteDefinitions = (originalCode: string, clientViteDefinitionValues: ReadonlyMap<string, string>): string =>
  // Every matched name has a value; the fallback only satisfies the type of get().
  originalCode.replaceAll(CLIENT_VITE_DEFINITION_PATTERN, (definitionName) => clientViteDefinitionValues.get(definitionName) ?? definitionName);

const obfuscateClientModuleCode = async (resolvedClientModuleCode: string): Promise<string> => {
  const { default: javaScriptObfuscator } = await import("javascript-obfuscator");

  return javaScriptObfuscator
    .obfuscate(resolvedClientModuleCode, {
      advertisement: false,
      identifierNamesGenerator: "mangled-shuffled",
      ignoreImports: true,
      splitStrings: true,
      splitStringsChunkLength: 6,
      stringArrayEncoding: ["base64"],
      stringArrayThreshold: 1,
      stringArrayWrappersChainedCalls: false,
    })
    .getObfuscatedCode();
};

/*
 * IMAGE SERVICE ENVIRONMENT
 */

const createImageServiceEnvironmentPlugin = (): Plugin => ({
  name: "astro-mail-obfuscation:image-service-environment",
  apply: "build",
  applyToEnvironment: ({ name }) => name === "astroImageService",

  generateBundle(_outputOptions, bundle) {
    // Since astro@7.4.9, the before-hydration script is also emitted into the build environment that bundles only the image service.
    // Astro loads the first entry chunk from there as the image service, so builds with optimized images would fail.
    // The plugin has no effect once Astro no longer emits the script there.
    // https://github.com/withastro/astro/pull/18857
    for (const [fileName, output] of Object.entries(bundle)) {
      if (output.type !== "chunk" || output.facadeModuleId !== "astro:scripts/before-hydration.js") {
        continue;
      }

      Reflect.deleteProperty(bundle, fileName);
    }
  },
});
