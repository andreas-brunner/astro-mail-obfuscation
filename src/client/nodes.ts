/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

const NODE_TYPE_DESCRIPTOR = Object.getOwnPropertyDescriptor(Node.prototype, "nodeType");
const ELEMENT_NODE_TYPE = 1;

// Adoption preserves the original realm's prototype, so instanceof Element can fail across realms.
// The native getter also avoids named form controls masking an instance's nodeType property.
export const isElementNode = (node: Node): node is Element => {
  if (NODE_TYPE_DESCRIPTOR === undefined || NODE_TYPE_DESCRIPTOR.get === undefined) {
    // oxlint-disable-next-line unicorn/error-message -- Unsupported environments intentionally fail without diagnostic details.
    throw new TypeError();
  }

  return NODE_TYPE_DESCRIPTOR.get.call(node) === ELEMENT_NODE_TYPE;
};
