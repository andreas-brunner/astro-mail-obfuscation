<!--
Astro Mail Obfuscation (CHANGELOG.md)

SPDX-FileCopyrightText: 2024 Andreas Brunner
SPDX-License-Identifier: MIT
-->

# Changelog

## v4.1.0

### Changes

- Added the `entities` prop to the `<Obfuscation>` component to write its slot as numeric HTML character references (commonly called HTML entities) instead of an AES-GCM payload. The content stays readable without JavaScript, but any HTML parser can decode it. If the integration is registered, the prop requires `componentOnlyMode` and is otherwise ignored with a warning.
- Updated the `<Obfuscation>` component to use numeric HTML character references instead of returning the original content unchanged when the integration is not registered. The component logs a warning unless the `entities` prop is set.
- Updated the `<Obfuscation>` component to accept page resources that Astro adds to its rendered slot, such as module scripts of components inside the slot or styles on pages without a `<head>`, instead of leaving the entire slot unobfuscated. The page resources themselves stay unobfuscated.
- Updated the client module to no longer delay scripts that import `astro-mail-obfuscation/client` until initial restoration completes, so they can handle `DOMContentLoaded` and `astro:page-load`. This also avoids a bug in Safari versions before 27 that can run those scripts too early or not at all. In scripts that read or modify obfuscated content on page load, await `deobfuscate()` first.
- Updated the client module to stay inactive instead of throwing an error on the server and when the integration is not registered, so server-rendered framework components can import `astro-mail-obfuscation/client`. In both cases, `deobfuscate()` resolves immediately.
- Updated automatic client module injection to keep the `before-hydration` script out of Astro's image service build so `astro build` no longer fails on projects with optimized images when using Astro `7.4.9` or later.
- Bundled `javascript-obfuscator` `5.12.3` into the package (previously `^5.12.1` as a runtime dependency). The package no longer has any runtime dependencies, and `dist/THIRD-PARTY-LICENSES.txt` includes the additional license notices.
- Updated the marker middleware to read the original HTML response instead of a clone, which could leave pages empty on some Node.js versions. For on-demand pages, rendering errors now reach Astro's error handling instead of aborting the response.
- Updated the marker middleware to process HTML responses with a trailing semicolon in the `Content-Type` header, such as `text/html; charset=utf-8;`, instead of leaving any marked elements unobfuscated without a warning.
- Updated the marker middleware to log a warning when it skips an HTML response with a `Content-Encoding` header, leaving any marked elements unobfuscated.
- Updated HTML processing to reduce CPU usage for deeply nested HTML and obfuscation targets with many child nodes.
- Updated the integration to exclude the client module from Vite's dependency pre-bundling so scripts that import `astro-mail-obfuscation/client` no longer fail to load during `astro dev` when using Astro 5.
- Updated the client module to restore obfuscation targets with event handler attributes such as `onclick` instead of leaving them empty in Chrome and Edge versions before 110 when a Content Security Policy (CSP) enforces Trusted Types.
- Revised `README.md`.
- Added `CHANGELOG.md`.

## v4.0.1

### Changes

- Updated the bundled version of `css-what` to `8.1.0` (previously `6.2.2`).
- Updated the `javascript-obfuscator` dependency to `^5.12.1` (previously `^5.12.0`).
- Revised `README.md`.

## v4.0.0

### Breaking Changes

- Restricted obfuscation targets to an allowlist of 80 supported HTML elements. Ensure that all marked elements are [supported target elements](./src/server/rules.ts).
- Changed the integration to skip marked elements it cannot obfuscate instead of throwing an error. Their content may remain unobfuscated, and a warning may be logged. If HTML processing fails, the middleware logs a warning and returns the original response unchanged.
- Changed the integration to skip obfuscation during `astro dev`. Use `astro build` and `astro preview` to verify obfuscated output.
- Renamed the exported `Options` interface to `AstroMailObfuscationOptions`. Update imports of `Options` from `astro-mail-obfuscation`.
- Added validation that throws an error for invalid `trustedTypesPolicyName` values and invalid option types in `astro.config.mjs`. Ensure that `trustedTypesPolicyName` matches the Content Security Policy (CSP) syntax for Trusted Types policy names and is not `"default"`.
- Disallowed `markerAttributeName` values starting with `data-astro-` in `astro.config.mjs`. Invalid values throw an error.

### Changes

- Added the `<Obfuscation>` component from `astro-mail-obfuscation/component` as the recommended way to obfuscate content. It processes its rendered slot as an HTML fragment and supports prerendered pages, on-demand pages, Server Islands (`server:defer`), and page partials (`export const partial = true`).
- Updated the client module to observe DOM mutations and automatically restore inserted or updated payloads, including content from Server Islands. The integration no longer sets a page-level `data-*` attribute on `<html>`, so pages without initially obfuscated content also restore payloads inserted later.
- Added the `componentOnlyMode` option to disable the marker middleware when `<Obfuscation>` handles every target, avoiding full-response buffering and preserving HTML streaming.
- Added the `onDemandRoutePatterns` option to list exact Astro route patterns of on-demand routes for the marker middleware to process. Passing `[]` limits the middleware to prerendered routes and preserves HTML streaming on on-demand routes. If the project has on-demand routes, patterns that do not exactly match a resolved Astro route throw an error during `astro build`.
- Updated the marker middleware to process only complete UTF-8 HTML documents, skipping responses with a `Content-Encoding` header, non-UTF-8 responses, and HTML fragments such as page partials and Server Islands.
- Added the `astro-mail-obfuscation/client` export for manual client module imports. Its `deobfuscate()` function queues a restoration pass for the current document. During `astro dev`, the client module stays inactive and `deobfuscate()` resolves immediately.
- Added the `clientModuleInjection` option to disable automatic client module injection so pages or shared layouts can import `astro-mail-obfuscation/client` manually.
- Added the `clientModuleObfuscation` option to disable build-time JavaScript obfuscation of the client module for easier debugging.
- Bundled Cheerio's browser entrypoint (using `parse5` 8, without `undici` or `node:stream`) into the package's lazy server chunk for portability across Astro server and edge adapters. This removes `cheerio` and `domhandler` from runtime dependencies and adds `dist/THIRD-PARTY-LICENSES.txt` with bundled license notices.
- Updated the supported Astro version range to `>=5.0.0` (previously `>=5.0.0 <8.0.0`).
- Added support for obfuscation targets inside `<astro-island>` elements, such as `<Obfuscation>` in the slot of a framework component.
- Updated automatic client module injection to use both Astro's `before-hydration` and `page` script stages so initial restoration completes before island hydration.
- Included nested marked elements in the outer target's payload instead of throwing an error.
- Updated the integration to obfuscate supported targets containing `<script>` elements with a warning instead of throwing an error. Scripts inside a target stay inert during restoration. If you use Astro's `<ClientRouter />`, it can run restored scripts after swapping in the new page.
- Added support for obfuscation targets inside `<template>` elements and open declarative shadow roots. The client module traverses `<template>` contents and open shadow roots during restoration and observes open shadow roots for DOM mutations.
- Allowed `<template>` elements inside obfuscation targets unless they declare a shadow root.
- Expanded preserved attributes to include `autofocus`, `is`, `role`, and all `data-astro-*` attributes. Attributes whose names are outside the ASCII subset supported for restoration with `setAttribute()` stay unobfuscated, and a warning is logged.
- Extended Trusted Types support in the client module to include `createScript` for `TrustedScript` attributes in addition to `createHTML`.
- Added structural equivalence checks and line-break preservation to HTML serialization, covering carriage returns in text and attributes, as well as leading newlines inside `<pre>`, `<textarea>`, and `<listing>` elements.
- Updated cryptography and identifier generation to use 128-bit AES-GCM keys and variable-length random names for the payload attribute and the Trusted Types policy (if `trustedTypesPolicyName` is not set).
- Updated the Vite plugin that obfuscates the client module to apply Vite `define` replacements before obfuscation, match symlinked module paths, and switch string array encoding from RC4 to Base64 with string splitting.
- Updated the client module to skip restoration for canceled Astro View Transitions.
- Rewrote `README.md`.
- Redesigned the live demo and moved it to [mail-obfuscation.com](https://mail-obfuscation.com/).
- Added a GitHub Actions workflow to verify releases and stage npm publishes with provenance.

## v3.0.1

### Changes

- Added a live demo.
- Revised `README.md`.
- Added `SECURITY.md`.

## v3.0.0

### Breaking Changes

- Raised the minimum Node.js version to `>=22.12.0` (previously `>=18.17.1`).
- Changed the supported Astro version range to `>=5.0.0 <8.0.0` (previously `>=4.0.0`).
- Changed the client module to require a secure context (localhost or HTTPS) when restoring content.
- Removed the `fallbackText`, `userKey`, `userSalt`, `concurrencyLimit`, and `allowedTags` options. Remove them from `mailObfuscation()` in `astro.config.mjs`.
- Added validation that throws an error for invalid obfuscation targets. Ensure that all marked elements are HTML elements other than `<html>`, `<head>`, `<body>`, `<frameset>`, `<plaintext>`, `<script>`, `<template>`, `<noscript>`, custom elements, and elements with the `is` attribute. Do not nest marked elements. Keep marked elements outside `<template>`, `<noscript>`, and `<astro-island>`, and keep `<script>`, `<template>`, `<noscript>`, and `<astro-island>` outside marked elements.
- Removed automatic `<noscript>` generation. To display a notice for visitors with JavaScript disabled, place a `<noscript>` element outside marked elements.
- Removed method selection using marker attribute values. Replace `data-obfuscation="..."` with the bare `data-obfuscation` attribute (optional, but recommended).
- Removed the `require` condition from package exports. Use `import` to load the integration.
- Disallowed registering the integration more than once in `astro.config.mjs`. Duplicate registrations throw an error.

### Changes

- Replaced the three XOR-based obfuscation methods with payloads that carry AES-GCM ciphertext and an ECDSA signature. The browser verifies the signature with Web Crypto before decrypting the ciphertext.
- Updated the integration to always generate fresh keys and assign random `data-*` attribute names on each build and dev server start. One attribute holds the Base64-encoded payload, and another marks pages with obfuscated content.
- Added a Vite plugin to obfuscate the client module's JavaScript at build time.
- Moved HTML processing from the `astro:build:done` hook to Astro middleware. The middleware loads Cheerio lazily and parses an eligible HTML response only after finding the marker attribute name in its text.
- Added support for on-demand pages in addition to prerendered pages. Because the middleware buffers eligible HTML responses, it does not preserve HTML streaming.
- Replaced the 17-element default allowlist with broader HTML element support, covering elements such as `<address>`.
- Expanded obfuscation to include eligible attributes beyond `href` on marked elements.
- Updated Astro View Transitions support to restore markup in the incoming document before `<ClientRouter />` swaps in the new page.
- Added Trusted Types support to the client module.
- Enabled obfuscation for marked elements during `astro dev`.
- Added the `markerAttributeName` option to set a custom marker attribute name.
- Added the `trustedTypesPolicyName` option to set a fixed Trusted Types policy name for a Content Security Policy (CSP) that restricts policy names in the `trusted-types` directive.
- Exported the `Options` interface from `astro-mail-obfuscation`.
- Rewrote `README.md`.
