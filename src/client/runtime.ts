/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

import type { TransitionBeforePreparationEvent } from "astro:transitions/client";

import { deobfuscateDocument, hasPayloadElement, hasSignedPayloadBase64CarrierAttribute } from "./deobfuscation.ts";
import { isElementNode } from "./nodes.ts";

declare const ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME: string;

const MUTATION_OBSERVER_OPTIONS: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: [ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME],
};

// Reuses the document queue during page load and for HTML inserted or updated later.
// oxlint-disable-next-line typescript/promise-function-async -- Return the exact queue promise so callers can finish before subsequent passes.
export const deobfuscate = (): Promise<void> => enqueueDocumentDeobfuscation(document);

/*
 * INSERTED AND UPDATED CONTENT
 */

const observedShadowRoots = new WeakSet<ShadowRoot>();
let mutationDeobfuscationState: "idle" | "queuedOrRunning" | "followUpPending" = "idle";

const handleDocumentMutations = (mutations: MutationRecord[]): void => {
  if (isMutationFollowUpPending()) {
    return;
  }

  // Check changed subtrees first so ordinary page updates avoid a document-wide pass.
  for (const mutation of mutations) {
    const changedNodes = mutation.type === "attributes" ? [mutation.target] : mutation.addedNodes;

    for (const node of changedNodes) {
      if (!hasPayloadElementInMutationNode(node, mutation)) {
        continue;
      }

      if (mutationDeobfuscationState === "idle") {
        void deobfuscateDocumentAfterMutations();
      } else {
        mutationDeobfuscationState = "followUpPending";
      }

      return;
    }
  }
};

const hasPayloadElementInMutationNode = (node: Node, mutation: MutationRecord): boolean => {
  if (!isElementNode(node) || !isNodeInLiveDocument(node)) {
    return false;
  }

  // Restoration removes the carrier attribute; do not enqueue another pass for that removal.
  if (mutation.type === "attributes" && !hasSignedPayloadBase64CarrierAttribute(node)) {
    return false;
  }

  return hasPayloadElement(node, observeShadowRoot);
};

const deobfuscateDocumentAfterMutations = async (): Promise<void> => {
  do {
    mutationDeobfuscationState = "queuedOrRunning";

    // oxlint-disable-next-line eslint/no-await-in-loop -- Later passes must enter the queue after this entry finishes.
    await enqueueDocumentDeobfuscation(document);
  } while (isMutationFollowUpPending());

  mutationDeobfuscationState = "idle";
};

const isMutationFollowUpPending = (): boolean => mutationDeobfuscationState === "followUpPending";

const observeShadowRoot = (shadowRoot: ShadowRoot): void => {
  // Shadow roots in incoming navigation documents are observed after their hosts enter the live document.
  if (!isNodeInLiveDocument(shadowRoot) || observedShadowRoots.has(shadowRoot)) {
    return;
  }

  documentMutationObserver.observe(shadowRoot, MUTATION_OBSERVER_OPTIONS);
  observedShadowRoots.add(shadowRoot);
};

const isNodeInLiveDocument = (node: Node): boolean =>
  // Include shadow descendants of the live document and avoid masking by named form controls.
  Node.prototype.getRootNode.call(node, { composed: true }) === document;

/*
 * VIEW TRANSITIONS
 */

const handleTransitionBeforePreparation = (transitionEvent: TransitionBeforePreparationEvent): void => {
  const { loader: originalDocumentLoader } = transitionEvent;

  transitionEvent.loader = async () => {
    await originalDocumentLoader();

    if (shouldSkipDocumentDeobfuscation(transitionEvent)) {
      return;
    }

    await enqueueDocumentDeobfuscation(transitionEvent.newDocument, transitionEvent);

    if (shouldSkipDocumentDeobfuscation(transitionEvent)) {
      return;
    }

    // Defensively remove any <noscript> elements after restoration to match Astro's router, even though server-side obfuscation already skips targets containing HTML <noscript> descendants.
    // https://github.com/withastro/astro/blob/main/packages/astro/src/transitions/router.ts
    for (const noscriptElement of transitionEvent.newDocument.querySelectorAll("noscript")) {
      noscriptElement.remove();
    }
  };
};

/*
 * DOCUMENT DEOBFUSCATION
 */

// Initial parsing, navigation, insertions, and explicit calls can overlap; serialize them to avoid decrypting the same payload concurrently.
let documentDeobfuscationQueuePromise = Promise.resolve();

// oxlint-disable-next-line typescript/promise-function-async -- An async wrapper delays caller continuations relative to subsequent queue passes.
const enqueueDocumentDeobfuscation = (targetDocument: Document, transitionEvent?: TransitionBeforePreparationEvent): Promise<void> => {
  // oxlint-disable-next-line promise/always-return -- This queue callback intentionally resolves to void after awaiting document deobfuscation.
  documentDeobfuscationQueuePromise = documentDeobfuscationQueuePromise.then(async (): Promise<void> => {
    // Navigation may have been canceled while this document was queued.
    if (shouldSkipDocumentDeobfuscation(transitionEvent)) {
      return;
    }

    // Let started passes finish even if navigation is canceled.
    // Avoiding the possible delay to later navigation does not justify cancellation checks throughout document deobfuscation.
    await deobfuscateDocumentIgnoringErrors(targetDocument);
  });

  return documentDeobfuscationQueuePromise;
};

const shouldSkipDocumentDeobfuscation = (transitionEvent?: TransitionBeforePreparationEvent): boolean => transitionEvent?.signal.aborted === true || transitionEvent?.defaultPrevented === true;

const deobfuscateDocumentIgnoringErrors = async (targetDocument: Document): Promise<void> => {
  try {
    await deobfuscateDocument(targetDocument, observeShadowRoot);
  } catch {
    // Keep the document queue fulfilled so a failure cannot block later passes.
  }
};

/*
 * RUNTIME INITIALIZATION
 */

const handleDomContentLoaded = (): void => {
  void enqueueDocumentDeobfuscation(document);
};

const documentMutationObserver = new MutationObserver(handleDocumentMutations);

// Observe the document so later Server Islands and body replacements are covered, even on an initially empty page.
documentMutationObserver.observe(document, MUTATION_OBSERVER_OPTIONS);

// Astro must wait for document deobfuscation before swapping in the incoming document.
// https://docs.astro.build/en/guides/view-transitions/#astrobefore-preparation
document.addEventListener("astro:before-preparation", handleTransitionBeforePreparation);

// The before-hydration script can run before parsing finishes.
// https://docs.astro.build/en/reference/integrations-reference/#injectscript-option
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", handleDomContentLoaded, { once: true });
}

// Keep the before-hydration script pending until document deobfuscation finishes.
await enqueueDocumentDeobfuscation(document);
