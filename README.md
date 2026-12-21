<!--
Astro Mail Obfuscation (README.md)

SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
SPDX-License-Identifier: MIT
-->

<div align="center"><p><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/andreas-brunner/astro-mail-obfuscation/HEAD/.github/assets/logo-dark.svg"/><img src="https://raw.githubusercontent.com/andreas-brunner/astro-mail-obfuscation/HEAD/.github/assets/logo.svg" alt="Astro Mail Obfuscation" width="56" height="56"/></picture></p><h1>Astro Mail Obfuscation</h1><p><strong>Make Your Pages Less Helpful to Spam Bots</strong></p><p>Supports 80 HTML Elements</p><p><a href="https://mail-obfuscation.com/">Live Demo</a></p><p><a href="https://www.npmjs.com/package/astro-mail-obfuscation"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/astro-mail-obfuscation.svg?size=sm&amp;font=inter&amp;color=151b23&amp;logo=npm&amp;logoColor=9198a1&amp;labelTextColor=9198a1&amp;labelOpacity=1&amp;valueColor=f0f6fc"/><img src="https://shieldcn.dev/npm/astro-mail-obfuscation.svg?size=sm&amp;font=inter&amp;color=f6f8fa&amp;logo=npm&amp;logoColor=59636e&amp;labelTextColor=59636e&amp;labelOpacity=1&amp;valueColor=1f2328" alt="npm Version"/></picture></a>&nbsp;<a href="https://www.npmjs.com/package/astro-mail-obfuscation"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/dt/astro-mail-obfuscation.svg?size=sm&amp;font=inter&amp;color=151b23&amp;logo=npm&amp;logoColor=9198a1&amp;labelTextColor=9198a1&amp;labelOpacity=1&amp;valueColor=f0f6fc"/><img src="https://shieldcn.dev/npm/dt/astro-mail-obfuscation.svg?size=sm&amp;font=inter&amp;color=f6f8fa&amp;logo=npm&amp;logoColor=59636e&amp;labelTextColor=59636e&amp;labelOpacity=1&amp;valueColor=1f2328" alt="npm Total Downloads"/></picture></a></p></div>

## Source Comparison

```html
<!-- Without -->
<a href="tel:+498999998000">+49 89 99998 000</a>

<!-- With Astro Mail Obfuscation -->
<a data-d84b5f4871c6456d="kodVdwEhHmbs8..."></a>
```

## Table of Contents

- [Introduction](#introduction)
- [Installation](#installation)
- [Usage](#usage)
- [Examples](#examples)
- [Options](#options)
- [Client API](#client-api)
- [Performance](#performance)
- [Headless Browsers](#headless-browsers)
- [Limitations](#limitations)
- [Migration](#migration)

## Introduction

Contact pages and legal notices publish details that visitors need, from street addresses to tax IDs. When those details appear as plain text in the HTML, bots can collect them directly from the source. Astro Mail Obfuscation makes selected information harder to scrape by obfuscating inner markup and eligible attributes across 80 supported HTML elements. Visitors can read and copy the restored text or follow links as usual.

In the [source comparison](#source-comparison), both the displayed phone number and the link destination go into the same payload. Each build generates fresh keys and assigns a random name to the `data-*` attribute that holds the Base64-encoded payload. The payload carries AES-GCM ciphertext and an ECDSA signature. The browser verifies the signature with [Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API) before decrypting the ciphertext.

The integration works with both [prerendered and on-demand pages](https://docs.astro.build/en/guides/on-demand-rendering/#enabling-on-demand-rendering). Astro bundles a minified client module with no third-party runtime dependencies. The module runs locally in the browser and sends no telemetry. It restores markup on page load, during Astro View Transitions, and when Server Islands insert obfuscated content.

[Back to Table of Contents](#table-of-contents)

## Installation

> Requires Node.js `>=22.12.0`, Astro `>=5.0.0`, and a [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) (localhost or HTTPS).

### Astro CLI

```bash
npx astro add astro-mail-obfuscation
```

### Manual

```bash
npm install astro-mail-obfuscation
```

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import mailObfuscation from "astro-mail-obfuscation";

export default defineConfig({
  integrations: [mailObfuscation()],
});
```

[Back to Table of Contents](#table-of-contents)

## Usage

The `<Obfuscation>` component is the recommended way to obfuscate content.

Each top-level element in an `<Obfuscation>` slot and each element with the marker attribute is an obfuscation target. See the [supported target elements and the list of preserved attribute names](./src/server/rules.ts). Attributes whose names start with `data-astro-` also stay visible.

Obfuscated targets stay empty until the client module restores them. To display a notice for visitors with JavaScript disabled, place a `<noscript>` element outside marked elements and `<Obfuscation>` slots.

> The integration skips obfuscation during `astro dev`.

### Component

Import `Obfuscation` and wrap the HTML you want to obfuscate. The component processes only the HTML in its slot. If you use `<Obfuscation>` for every target, enable [`componentOnlyMode`](#componentonlymode) to preserve HTML streaming.

```astro
---
import Obfuscation from "astro-mail-obfuscation/component";
---

<Obfuscation>
  <a href="mailto:john.doe@example.com">john.doe@example.com</a>
</Obfuscation>
```

> Wrap standalone text in a supported HTML element such as `<span>`.

### Marker (Middleware)

Add the `data-obfuscation` marker attribute to a supported HTML element. Unless disabled by [`componentOnlyMode`](#componentonlymode), the marker middleware buffers eligible HTML responses to check for markers. For on-demand pages, prefer `<Obfuscation>`, or use [`onDemandRoutePatterns`](#ondemandroutepatterns) to limit buffering to routes that contain markers.

```astro
<a href="mailto:john.doe@example.com" data-obfuscation>
  john.doe@example.com
</a>
```

> For a [Server Island](https://docs.astro.build/en/guides/server-islands/#server-island-components) (`server:defer`) or a [page partial](https://docs.astro.build/en/basics/astro-pages/#page-partials) (`export const partial = true`), use `<Obfuscation>` inside the deferred component or the partial.

[Back to Table of Contents](#table-of-contents)

## Examples

```astro
---
import Obfuscation from "astro-mail-obfuscation/component";
---

<p>
  Tax ID:
  <Obfuscation>
    <span>[TAX_ID]</span>
  </Obfuscation>
</p>
```

```astro
<address data-obfuscation>
  John Doe's Placeholder Emporium
  <br />
  [...]
</address>
```

[Back to Table of Contents](#table-of-contents)

## Options

### `componentOnlyMode`

> Type: `boolean`; Default: `false`.

If you use `<Obfuscation>` for every target, enable this option to disable the marker middleware (recommended). Marked elements outside `<Obfuscation>` slots then stay unobfuscated without a warning.

```js
// astro.config.mjs
mailObfuscation({
  componentOnlyMode: true,
});
```

### `markerAttributeName`

> Type: `string`; Default: `"data-obfuscation"`.

Set a custom marker attribute name in `astro.config.mjs` and use the same attribute in your HTML. The name must match `^data-[a-z0-9_-]+$` and must not start with `data-astro-`.

```js
// astro.config.mjs
mailObfuscation({
  markerAttributeName: "data-shield",
});
```

```astro
<a href="mailto:john.doe@example.com" data-shield>
  john.doe@example.com
</a>
```

### `onDemandRoutePatterns`

> Type: `readonly string[]`; Default: all on-demand routes.

Use exact [Astro route patterns](https://docs.astro.build/en/reference/api-reference/#routepattern) to select which on-demand routes the middleware processes. Pass `[]` to limit it to prerendered routes. The middleware bases its decision on the initial route pattern, even after an internal rewrite.

```js
// astro.config.mjs
mailObfuscation({
  onDemandRoutePatterns: ["/contact", "/team/[slug]"],
});
```

### `clientModuleInjection`

> Type: `boolean`; Default: `true`.

Automatic client module injection applies to Astro-rendered pages. To control where or when the client module loads, disable injection in `astro.config.mjs` and import `astro-mail-obfuscation/client` in a browser script on the pages that need it or in their shared layout.

```js
// astro.config.mjs
mailObfuscation({
  clientModuleInjection: false,
});
```

```astro
---
// src/layouts/Layout.astro
---

<script>
  await import("astro-mail-obfuscation/client");
</script>
```

### `clientModuleObfuscation`

> Type: `boolean`; Default: `true`.

For easier debugging, disable this option to skip the build step that obfuscates the client module's JavaScript. The client module then contains the decryption key and the random attribute name as readable strings.

```js
// astro.config.mjs
mailObfuscation({
  clientModuleObfuscation: false,
});
```

### `trustedTypesPolicyName`

> Type: `string`; Default: random name.

If your Content Security Policy (CSP) restricts Trusted Types policy names, set a fixed name and allow it in your [`trusted-types` directive](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types). The name must match the CSP syntax for Trusted Types policy names and must not be `"default"`.

```js
// astro.config.mjs
mailObfuscation({
  trustedTypesPolicyName: "a7f3c9b",
});
```

```http
Content-Security-Policy: require-trusted-types-for 'script'; trusted-types a7f3c9b;
```

[Back to Table of Contents](#table-of-contents)

## Client API

### `deobfuscate()`

> Returns: `Promise<void>`.

Queues a restoration pass for the current document on pages served from an Astro build. The client module runs automatically on page load, during Astro View Transitions, and when it detects inserted or updated payloads. After inserting obfuscated HTML, await `deobfuscate()` so the pass finishes before your code continues. Restoration failures are ignored, and the returned promise still resolves.

> During `astro dev`, the client module stays inactive and `deobfuscate()` resolves immediately.

```js
import { deobfuscate } from "astro-mail-obfuscation/client";

await deobfuscate();
```

[Back to Table of Contents](#table-of-contents)

## Performance

For prerendered pages, both `<Obfuscation>` and the marker middleware run at build time. For on-demand pages, obfuscation runs at request time, so prefer `<Obfuscation>` with the marker middleware disabled.

### Component

The component processes its rendered slot as an HTML fragment. Use [`componentOnlyMode`](#componentonlymode) to avoid the middleware's full-response buffering and preserve HTML streaming when the component handles all your targets.

```js
// astro.config.mjs
mailObfuscation({
  componentOnlyMode: true,
});
```

### Marker (Middleware)

On selected routes, the middleware buffers eligible HTML responses to search their text for the marker attribute name. It parses the HTML only after finding a match. To keep the middleware from buffering other on-demand responses, use [`onDemandRoutePatterns`](#ondemandroutepatterns) to list only the routes that contain markers.

```js
// astro.config.mjs
mailObfuscation({
  onDemandRoutePatterns: ["/contact", "/team/[slug]"],
});
```

[Back to Table of Contents](#table-of-contents)

## Headless Browsers

A headless browser can read the restored content if it runs the client module.

To check for browser automation before loading the module, install [BotD](https://github.com/fingerprintjs/BotD#npm).

```bash
npm install @fingerprintjs/botd
```

Disable [automatic client module injection](#clientmoduleinjection) in `astro.config.mjs` so your layout can run the check before the module loads.

```js
// astro.config.mjs
mailObfuscation({
  clientModuleInjection: false,
});
```

In your shared layout, load BotD and run the check in production. Import the client module only when `result.bot` is `false`. If the BotD import, initialization, or check fails, the script logs the error and skips the client module import.

```astro
---
// src/layouts/Layout.astro
---

<script>
  if (import.meta.env.PROD) {
    try {
      const { load } = await import("@fingerprintjs/botd");
      const botDetector = await load({ monitoring: false });
      const result = await botDetector.detect();

      if (result.bot === false) {
        await import("astro-mail-obfuscation/client");
      }
    } catch (error) {
      console.error("Bot detection or client module import failed:", error);
    }
  }
</script>
```

[Back to Table of Contents](#table-of-contents)

## Limitations

> [Sanitize untrusted HTML](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html#html-sanitization) before obfuscating it.

Use obfuscation only for content you intend to publish. The browser receives the decryption key and needs JavaScript and a secure context to restore the content. Attributes such as `id`, `class`, and `style` on the target element stay visible in the HTML source.

Keep `<astro-island>` elements and `<noscript>` notices outside marked elements and `<Obfuscation>` slots. If the integration skips an unsupported target, its content may remain unobfuscated, and a warning may be logged. If HTML processing fails, the component or middleware logs a warning and returns the original content unchanged.

When you use `client:*` on a framework component, Astro [serializes its props into the page HTML](https://docs.astro.build/en/guides/framework-components/#passing-props-to-framework-components). Keep contact details out of those props and render them in an `<Obfuscation>` slot instead.

Keep `<script>` elements outside obfuscation targets. Scripts inside a target stay inert during restoration. If you use Astro's [`<ClientRouter />`](https://docs.astro.build/en/guides/view-transitions/#client-side-navigation-process), it can run restored scripts after swapping in the new page.

For [declarative Shadow DOM](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM#declaratively_with_html), target a supported HTML element inside an open shadow root. The integration skips a target if it is or contains a `<template>` element declaring a shadow root. Content inside a closed shadow root is inaccessible to the client module.

The `parse5` HTML parser supports standard `<select>` markup but can drop parts of [customizable `<select>` markup](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Customizable_select#customizable_select_markup), such as a `<button>` with `<selectedcontent>` or elements nested inside `<option>`. Keep customizable `<select>` elements outside `<Obfuscation>` slots and replace all markers on those pages with `<Obfuscation>`.

[Back to Table of Contents](#table-of-contents)

## Migration

### v3 to v4

Ensure that all marked elements are [supported target elements](./src/server/rules.ts), that `markerAttributeName` does not start with `data-astro-`, and that `trustedTypesPolicyName` matches the CSP syntax for Trusted Types policy names and is not `"default"`. If you import the `Options` type, rename it to `AstroMailObfuscationOptions`.

Marked elements that the integration cannot obfuscate no longer cause an error. Their content [may remain unobfuscated](#limitations). The integration now skips obfuscation during `astro dev`. Use `astro build` and `astro preview` to verify obfuscated output. Switching to `<Obfuscation>` is recommended. After you migrate every target to the component, enable `componentOnlyMode`.

### v2 to v4

The integration now requires Node.js `>=22.12.0`, Astro `>=5.0.0`, and a [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) (localhost or HTTPS). If your `mailObfuscation()` configuration uses `fallbackText`, `userKey`, `userSalt`, `concurrencyLimit`, or `allowedTags`, remove those options from `astro.config.mjs`.

Ensure that all marked elements are [supported target elements](./src/server/rules.ts). Replace `data-obfuscation="..."` with the bare `data-obfuscation` attribute (optional, but recommended). To display a notice for visitors with JavaScript disabled, place a `<noscript>` element outside marked elements and `<Obfuscation>` slots.

[Back to Table of Contents](#table-of-contents)

## License

[MIT](./LICENSE) - (c) 2024-2026 [Andreas Brunner](https://github.com/andreas-brunner).

Built in Germany.
