// @ts-check
import { defineConfig } from "astro/config";

import mailObfuscation from "../dist/index.js";

export default defineConfig({
  site: "https://mail-obfuscation.com",
  compressHTML: false,

  build: {
    inlineStylesheets: "never",
  },

  integrations: [
    mailObfuscation({
      // Match the trusted-types directive in demo/src/pages/index.astro.
      trustedTypesPolicyName: "a45mb2c",
    }),
  ],
});
