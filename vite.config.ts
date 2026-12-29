import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import cheerioPackageJson from "cheerio/package.json" with { type: "json" };
import type { LicenseInfo } from "rolldown-license-plugin";
import { findPkgRoot, licensePlugin } from "rolldown-license-plugin";
import antiSlop from "ultracite/oxlint/anti-slop";
import ultracite from "ultracite/oxlint/core";
import { defineConfig } from "vite-plus";
import type { PluginContext } from "vite/rolldown";
import { VERSION as ROLLDOWN_VERSION } from "vite/rolldown";

const CHEERIO_PACKAGE_JSON_PATH = fileURLToPath(import.meta.resolve("cheerio/package.json"));
const CHEERIO_BROWSER_ENTRYPOINT_PATH = path.resolve(path.dirname(CHEERIO_PACKAGE_JSON_PATH), cheerioPackageJson.exports["."].browser.default);

const JAVASCRIPT_OBFUSCATOR_ENTRYPOINT_ID_PATTERN = /[/\\]javascript-obfuscator[/\\]dist[/\\]index\.js$/u;
const ESCODEGEN_ENTRYPOINT_ID_PATTERN = /[/\\]@javascript-obfuscator[/\\]escodegen[/\\]escodegen\.js$/u;
const PHONE_NUMBER_DECORATOR_ID_PATTERN = /[/\\]class-validator[/\\]cjs[/\\]decorator[/\\]string[/\\]IsPhoneNumber\.js$/u;

// The project's obfuscate() call does not need the replaced code.
const JAVASCRIPT_OBFUSCATOR_CODE_REPLACEMENTS = [
  // Only console advertisements, which are disabled, use this direct eval.
  // Bundling it would hinder minification.
  { moduleIdPattern: JAVASCRIPT_OBFUSCATOR_ENTRYPOINT_ID_PATTERN, unusedCode: "eval('require')", replacementCode: "undefined" },

  // Only uploads to the paid Pro API use @vercel/blob.
  // Bundling it would add many unused dependencies.
  { moduleIdPattern: JAVASCRIPT_OBFUSCATOR_ENTRYPOINT_ID_PATTERN, unusedCode: 'require("@vercel/blob/client")', replacementCode: "{}" },

  // Terminal ANSI colors are not needed for disabled logging or plain parse error messages.
  // Keeping plain identity formatters removes chalk and its color-detection dependencies, including Node.js built-ins.
  {
    moduleIdPattern: JAVASCRIPT_OBFUSCATOR_ENTRYPOINT_ID_PATTERN,
    unusedCode: 'require("chalk")',
    replacementCode: "((identity) => ({ cyan: identity, green: identity, red: identity, yellow: identity }))((value) => value)",
  },

  // The project never generates source maps for the obfuscated client module.
  { moduleIdPattern: ESCODEGEN_ENTRYPOINT_ID_PATTERN, unusedCode: "require('source-map')", replacementCode: "{}" },

  // class-validator always loads its phone number decorator, which javascript-obfuscator does not use.
  // Bundling libphonenumber-js would add metadata for all countries and a second license file that the license scanner skips.
  { moduleIdPattern: PHONE_NUMBER_DECORATOR_ID_PATTERN, unusedCode: 'require("libphonenumber-js/max")', replacementCode: "{}" },
] as const;

// On-demand pages load these files in SSR and edge runtimes, which can lack Node.js built-ins.
const EDGE_COMPATIBLE_ENTRYPOINT_FILE_NAMES = ["component/index.js", "middleware.js"] as const;

const ALLOWED_BUNDLED_LICENSES: ReadonlySet<string> = new Set(["Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MIT"]);
const THIRD_PARTY_LICENSES_FILE_NAME = "THIRD-PARTY-LICENSES.txt";

export default defineConfig({
  fmt: {
    astro: true,
    printWidth: 320,
    proseWrap: "never",
    sortImports: false,

    overrides: [
      {
        files: ["src/**"],
        options: {
          sortImports: true,
        },
      },
    ],
  },

  lint: {
    ...ultracite,
    ...antiSlop,
    jsPlugins: [...antiSlop.jsPlugins, { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],

    options: {
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
      typeAware: true,
      typeCheck: true,
    },

    rules: {
      ...ultracite.rules,
      ...antiSlop.rules,

      "max-depth": "error",
      "max-lines-per-function": ["error", { max: 100, skipBlankLines: true, skipComments: true }],
      "max-params": ["error", { max: 5 }],
      "max-statements": ["error", { max: 30 }],
      "new-cap": "error",
      "no-implicit-coercion": "error",
      "no-magic-numbers": [
        "error",
        {
          enforceConst: true,
          ignore: [-1, 0, 1],
          ignoreArrayIndexes: true,
          ignoreEnums: true,
          ignoreNumericLiteralTypes: true,
          ignoreReadonlyClassProperties: true,
          ignoreTypeIndexes: true,
        },
      ],

      "import/no-anonymous-default-export": "error",
      "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],

      "typescript/explicit-module-boundary-types": "error",
      "typescript/no-require-imports": "error",

      "unicorn/explicit-length-check": "error",
      "unicorn/max-nested-calls": "error",
      "unicorn/number-literal-case": "error",
      "unicorn/prefer-export-from": "error",
      "unicorn/prefer-global-this": "error",

      "vite-plus/prefer-vite-plus-imports": "error",
    },

    overrides: [
      ...(ultracite.overrides ?? []),

      {
        // Shared transforms also serve SSR; build hooks and option validation are excluded.
        files: ["src/component/**", "src/server/**", "src/shared/**"],
        excludeFiles: ["src/server/index.ts", "src/server/validation.ts"],
        rules: {
          "node/no-sync": "error",
        },
      },

      {
        files: ["**/*.{js,jsx,cjs,mjs}"],
        rules: {
          "jsdoc/require-param-type": "error",
          "jsdoc/require-returns-type": "error",
        },
      },

      {
        files: ["src/**/*.astro"],
        rules: {
          "unicorn/filename-case": ["error", { case: "pascalCase" }],
        },
      },
    ],
  },

  pack: [
    {
      entry: {
        "component/index": "src/component/index.ts",
        index: "src/server/index.ts",
        middleware: "src/server/middleware.ts",
      },
      dts: {
        entry: ["src/component/index.ts", "src/server/index.ts"],
      },
      copy: [{ from: "src/component/Obfuscation.astro", to: "dist/component" }],
      fixedExtension: false,

      deps: {
        alwaysBundle: ["cheerio", "javascript-obfuscator"],
        onlyBundle: [
          "@inversifyjs/common",
          "@inversifyjs/container",
          "@inversifyjs/core",
          "@inversifyjs/plugin",
          "@inversifyjs/prototype-utils",
          "@inversifyjs/reflect-metadata-utils",
          "@javascript-obfuscator/escodegen",
          "@javascript-obfuscator/estraverse",
          "acorn",
          "acorn-import-attributes",
          "boolbase",
          "chance",
          "char-regex",
          "charenc",
          "cheerio",
          "cheerio-select",
          "class-validator",
          "crypt",
          "css-select",
          "css-what",
          "dom-serializer",
          "domelementtype",
          "domhandler",
          "domutils",
          "entities",
          "eslint-scope",
          "eslint-visitor-keys",
          "esrecurse",
          "estraverse",
          "esutils",
          "fast-deep-equal",
          "htmlparser2",
          "inversify",
          "is-buffer",
          "javascript-obfuscator",
          "js-string-escape",
          "md5",
          "nth-check",
          "parse5",
          "parse5-htmlparser2-tree-adapter",
          "reflect-metadata",
          "string-template",
          "stringz",
          "validator",
        ],

        dts: {
          neverBundle: ["cheerio"],
        },
      },

      plugins: [
        {
          name: "bundle-cheerio-browser-entrypoint",
          resolveId: {
            order: "pre",

            handler(moduleId) {
              // Use Cheerio's pure-JS browser entrypoint (parse5 without undici or node:stream) so the bundled lazy chunk is portable across all Astro SSR/edge adapters.
              return moduleId === "cheerio" ? CHEERIO_BROWSER_ENTRYPOINT_PATH : null;
            },
          },
        },

        {
          name: "remove-unused-javascript-obfuscator-code",
          transform: {
            filter: {
              id: [JAVASCRIPT_OBFUSCATOR_ENTRYPOINT_ID_PATTERN, ESCODEGEN_ENTRYPOINT_ID_PATTERN, PHONE_NUMBER_DECORATOR_ID_PATTERN],
            },

            handler(originalCode, moduleId) {
              const replacements = JAVASCRIPT_OBFUSCATOR_CODE_REPLACEMENTS.filter(({ moduleIdPattern }) => moduleIdPattern.test(moduleId));
              let finalCode = originalCode;

              for (const replacement of replacements) {
                const { unusedCode, replacementCode } = replacement;

                if (!finalCode.includes(unusedCode)) {
                  this.error(`Expected ${unusedCode} in ${JSON.stringify(moduleId)}.`);
                }

                finalCode = finalCode.replaceAll(unusedCode, replacementCode);
              }

              return finalCode;
            },
          },
        },

        {
          name: "verify-edge-compatible-entrypoints",

          generateBundle(_outputOptions, bundle) {
            const fileNames = new Set<string>(EDGE_COMPATIBLE_ENTRYPOINT_FILE_NAMES);

            // The set grows while it is iterated, so this follows all static and dynamic imports.
            for (const fileName of fileNames) {
              const chunk = bundle[fileName];

              if (chunk?.type !== "chunk") {
                this.error(`Expected edge-compatible entrypoints to import only bundled chunks, but found ${JSON.stringify(fileName)}.`);
              }

              for (const importedFileName of [...chunk.imports, ...chunk.dynamicImports]) {
                fileNames.add(importedFileName);
              }
            }
          },
        },

        licensePlugin({
          allow: ({ license }) => ALLOWED_BUNDLED_LICENSES.has(license),
          failOnUnlicensed: true,
          failOnViolation: true,

          async done(licenses, context) {
            if (licenses.length === 0) {
              context.error("Expected license notices for bundled third-party dependencies, but none were collected.");
            }

            const packageLicenses = licenses.map((packageLicense) => ({
              ...packageLicense,
              licenseText: [packageLicense.licenseText.trim(), ...collectSourceNotices(packageLicense.name, context)].join("\n\n"),
            }));

            const runtimeLicenses = await readRolldownRuntimeLicenses();

            context.emitFile({
              type: "asset",
              fileName: THIRD_PARTY_LICENSES_FILE_NAME,
              source: formatThirdPartyLicenses([...packageLicenses, ...runtimeLicenses]),
            });
          },
        }),
      ],

      treeshake: {
        moduleSideEffects: false,
      },

      failOnWarn: true,
      minify: true,

      publint: true,
      attw: {
        excludeEntrypoints: ["./component"],
        level: "error",
        profile: "esm-only",
      },
    },

    {
      entry: "src/client/index.ts",
      outDir: "dist/client",
      platform: "browser",
      target: "es2022",
      dts: true,

      outputOptions: {
        // Client module injection and obfuscation consume a single module.
        codeSplitting: false,
      },

      deps: {
        onlyBundle: [],
        onlyImport: [],
      },

      failOnWarn: true,
      minify: true,
    },
  ],
});

const THIRD_PARTY_LICENSES_PREAMBLE = 'Third-party software licenses bundled in "astro-mail-obfuscation":';
const THIRD_PARTY_LICENSES_SECTION_SEPARATOR = "\n\n---\n\n";

const SOURCE_BLOCK_COMMENT_PATTERN = /^[ \t]*\/\*.*?\*\//gmsu;
const COPYRIGHT_NOTICE_PATTERN = /copyright|\(c\) \d/iu;

type LicenseNotice = Omit<LicenseInfo, "version">;

const collectSourceNotices = (packageName: string, context: Pick<PluginContext, "getModuleIds" | "getModuleInfo">): ReadonlySet<string> => {
  const sourceNotices = new Set<string>();

  // oxlint-disable-next-line unicorn/no-array-sort -- Sort a fresh copy using the project's ES2022 types.
  const orderedModuleIds = [...context.getModuleIds()].sort();

  for (const moduleId of orderedModuleIds) {
    if (findPkgRoot(moduleId)?.endsWith(`/node_modules/${packageName}`) !== true) {
      continue;
    }

    // Minification removes source comments; some name copyright holders or third-party licenses that the package's license file omits.
    const sourceComments = context.getModuleInfo(moduleId)?.code?.match(SOURCE_BLOCK_COMMENT_PATTERN) ?? [];

    for (const sourceComment of sourceComments) {
      if (!COPYRIGHT_NOTICE_PATTERN.test(sourceComment)) {
        continue;
      }

      sourceNotices.add(sourceComment.trim());
    }
  }

  return sourceNotices;
};

const readRolldownRuntimeLicenses = async (): Promise<readonly LicenseNotice[]> => {
  // The license scanner skips virtual modules, including Rolldown's bundled runtime.
  const requireFromLicensePlugin = createRequire(new URL(import.meta.resolve("rolldown-license-plugin")));
  const rolldownPackageJsonUrl = pathToFileURL(requireFromLicensePlugin.resolve("rolldown/package.json"));
  const [packageJsonText, licenseText, thirdPartyLicenseText] = await Promise.all([readFile(rolldownPackageJsonUrl, "utf-8"), readFile(new URL("LICENSE", rolldownPackageJsonUrl), "utf-8"), readFile(new URL("THIRD-PARTY-LICENSE", rolldownPackageJsonUrl), "utf-8")]);
  const packageJson: unknown = JSON.parse(packageJsonText);

  if (!(packageJson instanceof Object) || !("version" in packageJson) || packageJson.version !== ROLLDOWN_VERSION) {
    throw new Error(`Expected license files for the bundled Rolldown version ${ROLLDOWN_VERSION}.`);
  }

  const esbuildLicenseText = thirdPartyLicenseText
    .replaceAll("\r\n", "\n")
    .split("\n---\n")
    .find((section) => /^Copyright \(c\) .+ Evan Wallace$/mu.test(section));

  if (esbuildLicenseText === undefined) {
    throw new Error("Expected an esbuild MIT notice in Rolldown's THIRD-PARTY-LICENSE file.");
  }

  return [
    { name: "rolldown", license: "MIT", licenseText },
    { name: "esbuild", license: "MIT", licenseText: esbuildLicenseText },
  ];
};

const formatThirdPartyLicenses = (licenses: readonly LicenseNotice[]): string => {
  // oxlint-disable-next-line unicorn/no-array-sort -- Sort a fresh copy using the project's ES2022 types.
  const orderedLicenses = [...licenses].sort((left, right) => left.name.localeCompare(right.name));
  const formattedEntries = new Set(orderedLicenses.map(formatThirdPartyLicenseEntry));

  return `${THIRD_PARTY_LICENSES_PREAMBLE}${THIRD_PARTY_LICENSES_SECTION_SEPARATOR}${[...formattedEntries].join(THIRD_PARTY_LICENSES_SECTION_SEPARATOR)}\n`;
};

const formatThirdPartyLicenseEntry = (licenseNotice: LicenseNotice): string => {
  const { name, license, licenseText } = licenseNotice;
  const header = `${name} (${license})`;
  const normalizedLicenseText = licenseText.replaceAll("\r\n", "\n").trim();
  const body = normalizedLicenseText.length > 0 ? normalizedLicenseText : `Declared SPDX license in package.json: ${license} (no LICENSE file included in package).`;

  return `${header}\n\n${body}`;
};
