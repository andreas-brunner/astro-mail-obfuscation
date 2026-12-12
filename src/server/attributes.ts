/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { Element } from "domhandler";

import type { PayloadAttribute } from "../shared/payload.ts";
import { PRESERVED_ATTRIBUTE_NAMES } from "./rules.ts";

interface TargetAttributesCollectionResult {
  readonly payloadAttributes: readonly PayloadAttribute[];
  readonly firstUnrestorableAttributeName: string | null;
}

export const collectTargetAttributes = (targetElement: Element, markerAttributeName: string, signedPayloadBase64CarrierAttributeName: string): TargetAttributesCollectionResult => {
  const payloadAttributes: PayloadAttribute[] = [];
  let firstUnrestorableAttributeName: string | null = null;

  for (const [attributeName, attributeValue] of Object.entries(targetElement.attribs)) {
    if (attributeName === markerAttributeName || attributeName === signedPayloadBase64CarrierAttributeName) {
      continue;
    }

    const attributeObfuscationKind = classifyAttributeName(attributeName);

    if (attributeObfuscationKind === "restorable") {
      // Include empty values so the attribute's presence can be restored.
      payloadAttributes.push([attributeName, attributeValue]);
    } else if (attributeObfuscationKind === "unrestorable") {
      firstUnrestorableAttributeName ??= attributeName;
    }
  }

  return { payloadAttributes, firstUnrestorableAttributeName };
};

// Restrict restorable names to the ASCII XML Name subset accepted by setAttribute() across both modern and older DOM implementations.
// https://dom.spec.whatwg.org/#valid-attribute-local-name
// https://bugs.webkit.org/show_bug.cgi?id=241419
const RESTORABLE_ATTRIBUTE_NAME_PATTERN = /^[A-Za-z:_][A-Za-z0-9:_.-]*$/u;

type AttributeObfuscationKind = "preserved" | "restorable" | "unrestorable";

export const classifyAttributeName = (attributeName: string): AttributeObfuscationKind => {
  // Attributes such as aria-label and data-* can repeat protected text, so use a list of attributes to preserve.
  if (PRESERVED_ATTRIBUTE_NAMES.has(attributeName) || attributeName.startsWith("data-astro-")) {
    return "preserved";
  }

  return RESTORABLE_ATTRIBUTE_NAME_PATTERN.test(attributeName) ? "restorable" : "unrestorable";
};
