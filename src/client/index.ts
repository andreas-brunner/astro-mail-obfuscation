/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

import type * as ClientRuntimeModuleNamespace from "./runtime.ts";

declare const ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: boolean;

let clientRuntimeModule: typeof ClientRuntimeModuleNamespace | undefined;

const loadClientRuntimeIgnoringErrors = async (): Promise<void> => {
  try {
    clientRuntimeModule = await import("./runtime.ts");
  } catch {
    // Keep the load promise fulfilled so a failure can neither reject deobfuscate() nor keep islands from hydrating.
  }
};

// Server-rendered islands may import this module; the runtime requires browser APIs.
// Manual client imports also stay inert during astro dev and when the integration is not registered, without loading the runtime or requiring keys.
// Do not use top-level await here: it would delay importing scripts beyond DOMContentLoaded and astro:page-load.
// Safari versions before 27 also run a second importing script too early or not at all.
// https://bugs.webkit.org/show_bug.cgi?id=242740
// oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when the integration is not registered.
const clientRuntimeLoadPromise = typeof document === "undefined" || typeof ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER === "undefined" || ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER ? undefined : loadClientRuntimeIgnoringErrors();

/**
 * Queues a restoration pass for the current document.
 *
 * Once loaded, the client module handles initial page load, Astro View Transitions, and DOM mutations automatically.
 * Call this manually to trigger or await restoration after dynamic updates.
 * Scripts that read or modify obfuscated content on page load must also await `deobfuscate()` first.
 * No-op during `astro dev`, on the server, and when the integration is not registered.
 * Restoration failures are ignored, and the returned promise still resolves.
 *
 * @example
 * ```js
 * import { deobfuscate } from "astro-mail-obfuscation/client";
 *
 * await deobfuscate();
 * ```
 */
// oxlint-disable-next-line typescript/promise-function-async -- Return the runtime's exact queue promise so callers can finish before subsequent passes.
export const deobfuscate = (): Promise<void> => clientRuntimeModule?.deobfuscate() ?? deobfuscateAfterClientRuntimeLoads();

const deobfuscateAfterClientRuntimeLoads = async (): Promise<void> => {
  await clientRuntimeLoadPromise;
  await clientRuntimeModule?.deobfuscate();
};
