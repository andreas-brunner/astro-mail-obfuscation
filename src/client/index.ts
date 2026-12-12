/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

declare const ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER: boolean;

// Manual client imports also stay inert during astro dev, without loading the runtime or requiring keys.
// Await the runtime in production so document deobfuscation still completes before island hydration.
// oxlint-disable-next-line unicorn/no-typeof-undefined -- The Vite definition is absent when the integration is not registered.
const clientRuntimeModule = typeof ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER !== "undefined" && ASTRO_MAIL_OBFUSCATION_IS_DEV_SERVER ? undefined : await import("./runtime.ts");

/**
 * Queues a restoration pass for the current document.
 *
 * Once loaded, the client module handles initial page load, Astro View Transitions, and DOM mutations automatically.
 * Call this manually to trigger or await restoration after dynamic updates.
 * No-op during `astro dev`.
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
export const deobfuscate = (): Promise<void> => clientRuntimeModule?.deobfuscate() ?? Promise.resolve();
