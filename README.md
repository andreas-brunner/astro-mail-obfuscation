<!--
Astro Mail Obfuscation (README.md)

SPDX-FileCopyrightText: 2024 Andreas Brunner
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
- [HTML Entities](#html-entities)
- [Options](#options)
- [Client API](#client-api)
- [Headless Browsers](#headless-browsers)
- [Limitations](#limitations)
- [Compatibility](#compatibility)
- [Migration](#migration)

## Introduction

Contact pages and legal notices publish details that visitors need, from street addresses to tax IDs. When those details appear as plain text in the HTML, bots can collect them directly from the source.

Astro Mail Obfuscation makes selected content harder to scrape by obfuscating inner markup and eligible attributes across 80 supported HTML elements. Visitors can read and copy the restored text or follow links as usual.

The integration works with both [prerendered and on-demand pages](https://docs.astro.build/en/guides/on-demand-rendering/#enabling-on-demand-rendering).

Astro bundles a minified client module with no third-party runtime dependencies. The module runs locally in the browser and sends no telemetry. It restores content on page load, during Astro View Transitions, and when Server Islands insert obfuscated content.

In the [source comparison](#source-comparison), both the displayed phone number and the link destination go into the same payload. Each build generates fresh keys and assigns a random name to the `data-*` attribute that holds the Base64-encoded payload. The payload carries AES-GCM ciphertext.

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

> The integration skips obfuscation during `astro dev`.

The `<Obfuscation>` component is the recommended way to obfuscate content.

Each supported top-level element in an `<Obfuscation>` slot and each element with the marker attribute is an obfuscation target. See the [supported HTML elements and the list of preserved attribute names](./src/server/rules.ts).

Obfuscated targets stay empty until the client module restores them. To display a notice for visitors with JavaScript disabled, place a `<noscript>` element outside marked elements and `<Obfuscation>` slots. To keep content readable without JavaScript, use the [`entities` prop](#html-entities).

### Component

Import `Obfuscation` and wrap the HTML you want to obfuscate.

```astro
---
import Obfuscation from "astro-mail-obfuscation/component";
---

<Obfuscation>
  <a href="mailto:john.doe@example.com">john.doe@example.com</a>
</Obfuscation>
```

> Wrap standalone text in a supported HTML element such as `<span>`.

`<Obfuscation>` processes only the HTML in its slot, which makes builds faster than with the marker on sites with many prerendered pages. If you use `<Obfuscation>` for every target, enable [`componentOnlyMode`](#componentonlymode) to preserve HTML streaming.

### Marker (Middleware)

Add the `data-obfuscation` marker attribute to a [supported HTML element](./src/server/rules.ts).

```astro
<a href="mailto:john.doe@example.com" data-obfuscation>
  john.doe@example.com
</a>
```

> For a [Server Island](https://docs.astro.build/en/guides/server-islands/#server-island-components) (`server:defer`) or a [page partial](https://docs.astro.build/en/basics/astro-pages/#page-partials) (`export const partial = true`), use `<Obfuscation>` inside the deferred component or the partial.

Unless disabled by [`componentOnlyMode`](#componentonlymode), the marker middleware buffers HTML responses to check for markers. For on-demand pages, prefer `<Obfuscation>`, or use [`onDemandRoutePatterns`](#ondemandroutepatterns) to limit buffering to routes that contain markers.

[Back to Table of Contents](#table-of-contents)

## HTML Entities

> The `entities` prop does not use AES-GCM and stops only bots that search the HTML source.

Add the `entities` prop to write a slot as numeric HTML character references (commonly called HTML entities) instead of an AES-GCM payload. For example, `+` becomes `&#43;`. Visitors can read the content without JavaScript, but any HTML parser can decode it.

Use the prop for content that must stay readable without JavaScript, such as a legal notice, and keep `<Obfuscation>` without the prop for everything else.

If the integration is registered, the prop requires [`componentOnlyMode`](#componentonlymode) because the marker middleware can turn the character references back into plain text.

```js
// astro.config.mjs
mailObfuscation({
  componentOnlyMode: true,
});
```

```astro
---
import Obfuscation from "astro-mail-obfuscation/component";
---

<Obfuscation entities>
  <span>+49 89 99998 000</span>
</Obfuscation>
```

> With the prop, HTML comments and text in `<script>` and `<style>` stay visible in the HTML source. Tools that decode character references after rendering, such as HTML minifiers with `decodeEntities` enabled, remove the protection.

If the integration is not registered, `<Obfuscation>` always uses numeric HTML character references and logs a warning. Set the prop to confirm that this is intended and to disable the warning.

The prop does not remove the client module from the page. To load the client module only on pages that use AES-GCM, disable [automatic client module injection](#clientmoduleinjection) in `astro.config.mjs` and import `astro-mail-obfuscation/client` on those pages.

[Back to Table of Contents](#table-of-contents)

## Options

### `componentOnlyMode`

> Type: `boolean`; Default: `false`.

If you use `<Obfuscation>` for every target, enable this option to disable the marker middleware and preserve HTML streaming (recommended). The [`entities` prop](#html-entities) requires this option.

```js
// astro.config.mjs
mailObfuscation({
  componentOnlyMode: true,
});
```

> Marked elements outside `<Obfuscation>` slots then stay unobfuscated without a warning.

### `markerAttributeName`

> Type: `string`; Default: `"data-obfuscation"`.

Set a custom marker attribute name in `astro.config.mjs` and use the same attribute in your HTML. The name must match `^data-[a-z0-9_-]+$`.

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

Use exact [Astro route patterns](https://docs.astro.build/en/reference/api-reference/#routepattern) to select which on-demand routes the marker middleware processes. Pass `[]` to limit it to prerendered routes.

```js
// astro.config.mjs
mailObfuscation({
  onDemandRoutePatterns: ["/contact", "/team/[slug]"],
});
```

> Marked elements on other on-demand routes then stay unobfuscated without a warning. The marker middleware bases its decision on the initial route pattern, even after an internal rewrite.

### `clientModuleInjection`

> Type: `boolean`; Default: `true`.

Automatic client module injection applies to all Astro-rendered pages, including pages that use only [`<Obfuscation entities>`](#html-entities). To control where or when the client module loads, disable injection in `astro.config.mjs` and import `astro-mail-obfuscation/client` in a browser script on the pages that need it or in their shared layout.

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
  import "astro-mail-obfuscation/client";
</script>
```

### `clientModuleObfuscation`

> Type: `boolean`; Default: `true`.

For easier debugging, disable this option to skip the build step that obfuscates the client module's JavaScript. The client module then contains the decryption key as a readable string.

```js
// astro.config.mjs
mailObfuscation({
  clientModuleObfuscation: false,
});
```

### `trustedTypesPolicyName`

> Type: `string`; Default: random name.

If your Content Security Policy (CSP) restricts Trusted Types policy names, set a fixed name and allow it in your [`trusted-types` directive](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/trusted-types).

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

Queues a restoration pass for the current document. The client module runs automatically on page load, during Astro View Transitions, and when it detects inserted or updated obfuscated content.

After inserting obfuscated content, await `deobfuscate()` so the pass finishes before your code continues. Scripts that read or modify obfuscated content on page load must also await `deobfuscate()` first.

```js
import { deobfuscate } from "astro-mail-obfuscation/client";

await deobfuscate();
```

Restoration failures are ignored, and the returned promise still resolves. During `astro dev`, the client module stays inactive and `deobfuscate()` resolves immediately.

[Back to Table of Contents](#table-of-contents)

## Headless Browsers

A headless browser can read the restored content if it runs the client module.

To check for browser automation before loading the client module, install [BotD](https://github.com/fingerprintjs/BotD#npm).

```bash
npm install @fingerprintjs/botd
```

Disable [automatic client module injection](#clientmoduleinjection) in `astro.config.mjs` so your layout can run the check before the client module loads.

```js
// astro.config.mjs
mailObfuscation({
  clientModuleInjection: false,
});
```

In your shared layout, load BotD and run the check in production. If the BotD import, initialization, or check fails, the script logs the error and skips the client module import.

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

Use obfuscation only for content you intend to publish. The browser receives the decryption key and needs JavaScript and a [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) to restore the content. Content in [`<Obfuscation entities>`](#html-entities) needs none of those.

[Sanitize untrusted HTML](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html#html-sanitization) before obfuscating it.

If the integration skips an unsupported target, its content may remain unobfuscated, and a warning may be logged. If HTML processing fails, `<Obfuscation>` or the marker middleware logs a warning and returns the original content unchanged.

Attributes such as `id`, `class`, and `style` on an obfuscation target stay visible in the HTML source.

[Back to Table of Contents](#table-of-contents)

## Compatibility

Each build generates fresh keys. After a deployment, purge cached HTML from your CDN because it refers to the client module file of the previous build, which may no longer exist.

Keep `client:*` components (rendered as `<astro-island>`) and `<noscript>` elements outside marked elements and `<Obfuscation>` slots. Otherwise, the integration skips the entire target or slot, and its content may remain unobfuscated.

When you use `client:*` on a framework component, Astro [serializes its props into the page HTML](https://docs.astro.build/en/guides/framework-components/#passing-props-to-framework-components). Keep contact details out of those props and render them in an `<Obfuscation>` slot instead.

Do not use the marker on elements that a `client:*` component renders itself. The component can hydrate before its content is restored, so the framework may report a hydration mismatch or stop updating those elements. Use an `<Obfuscation>` slot here too.

In Markdown and MDX, an email address or URL inside an HTML `<a>` element can become a nested link and remain unobfuscated. Write the link in Markdown syntax instead, such as `<span data-obfuscation>[john.doe@example.com](mailto:john.doe@example.com)</span>` or `<Obfuscation>[john.doe@example.com](mailto:john.doe@example.com)</Obfuscation>`. For targets that span multiple lines, use `<div>` instead of `<p>`.

Keep contact details out of RSS feeds and other output that is not an HTML page. The marker middleware does not process such output, so marked elements stay unobfuscated there. With AES-GCM, content from `<Obfuscation>` is missing because feed readers do not run the client module.

Keep `<script>` elements outside obfuscation targets. Scripts inside a target stay inert during restoration. This also applies to Astro components with their own `<script>`. Import the script in your page or layout instead.

With AES-GCM, tools that remove unused CSS based on the built HTML, such as PurgeCSS, cannot see class names inside obfuscated content. Let them scan your source files too (for example, with `content: ["./src/**/*.{astro,md,mdx,jsx,tsx,vue,svelte}"]`), or add those class names to their safelist.

With Astro 5 and 6, the build fails if `vite.build.target` is set to a value without top-level `await` support, such as `"es2020"`. Chrome and Edge 90 or later, Firefox 89 or later, and Safari 15 or later support top-level `await`, so you can allow it with `vite: { esbuild: { supported: { "top-level-await": true } } }` in `astro.config.mjs`.

Links to an `id`, such as `/contact#phone`, can land at the wrong scroll position on page load (for example, in Firefox and Safari). This happens because, with AES-GCM, obfuscated targets stay empty until the client module restores them. If this affects a page, await [`deobfuscate()`](#deobfuscate) and then call `scrollIntoView()` on the linked element.

The marker middleware parses and serializes the entire HTML page even if only one element is marked. On those pages and in `<Obfuscation>` slots, an incorrectly nested `<form>`, such as one placed directly inside a `<table>` or `<tr>`, can become separated from its form controls. Wrap the table in the `<form>` instead, or use the [`form` attribute](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/form) on the controls.

The `parse5` HTML parser supports standard `<select>` markup but can drop parts of [customizable `<select>` markup](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Customizable_select#customizable_select_markup), such as a `<button>` with `<selectedcontent>` or elements nested inside `<option>`. Keep customizable `<select>` elements outside `<Obfuscation>` slots and replace all markers on those pages with `<Obfuscation>`.

[Back to Table of Contents](#table-of-contents)

## Migration

### v3 to v4

> Marked elements that the integration cannot obfuscate no longer cause an error. Their content [may remain unobfuscated](#limitations).

Ensure that all marked elements are [supported HTML elements](./src/server/rules.ts).

The integration now skips obfuscation during `astro dev`. Use `astro build` and `astro preview` to verify obfuscated output.

If you import the `Options` type, rename it to `AstroMailObfuscationOptions`.

Switching to [`<Obfuscation>`](#component) is recommended. After you migrate every target to the component, enable [`componentOnlyMode`](#componentonlymode).

### v2 to v4

> The integration now requires Node.js `>=22.12.0`, Astro `>=5.0.0`, and a [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) (localhost or HTTPS).

Ensure that all marked elements are [supported HTML elements](./src/server/rules.ts). Otherwise, their content [may remain unobfuscated](#limitations).

If your `mailObfuscation()` configuration uses `fallbackText`, `userKey`, `userSalt`, `concurrencyLimit`, or `allowedTags`, remove those options from `astro.config.mjs`.

To display a notice for visitors with JavaScript disabled, place a `<noscript>` element outside marked elements and `<Obfuscation>` slots.

Marker values are no longer evaluated. Replace `data-obfuscation="..."` with the bare `data-obfuscation` attribute (optional, but recommended).

[Back to Table of Contents](#table-of-contents)

## License

[MIT](./LICENSE) - (c) 2024 [Andreas Brunner](https://github.com/andreas-brunner).

Built in Germany.
