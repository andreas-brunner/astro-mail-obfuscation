/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode, DataNode, Element, Text } from "domhandler";

import { XHTML_NAMESPACE_URI } from "../shared/payload.ts";

export const serializeHtmlPreservingStructureAndLineBreaks = (cheerioApi: CheerioAPI, reparseHtml: (serializedHtml: string) => Cheerio<AnyNode>, nodeSelection?: Cheerio<AnyNode>): string => {
  const expectedNodes = (nodeSelection ?? cheerioApi.root()).toArray();
  const serializedHtml = serializeHtmlPreservingLineBreaks(cheerioApi, nodeSelection);

  // Compare after restoring temporary values; serialized strings cannot reveal namespace changes.
  if (!haveEquivalentNodes(expectedNodes, reparseHtml(serializedHtml).toArray())) {
    throw new Error('The "astro-mail-obfuscation" integration could not serialize HTML without changing its structure.');
  }

  return serializedHtml;
};

/*
 * LINE BREAK PRESERVATION
 */

const TEXT_NODE_TYPE = 3;
const LEADING_NEWLINE_ELEMENT_LOCAL_NAMES: ReadonlySet<string> = new Set(["listing", "pre", "textarea"]);

// Both obfuscation entrypoints parse HTML with scripting enabled, so <noscript> also serializes its text unescaped.
// https://html.spec.whatwg.org/multipage/parsing.html#serialising-html-fragments
const UNESCAPED_TEXT_ELEMENT_LOCAL_NAMES: ReadonlySet<string> = new Set(["iframe", "noembed", "noframes", "noscript", "plaintext", "script", "style", "xmp"]);

const serializeHtmlPreservingLineBreaks = (cheerioApi: CheerioAPI, nodeSelection?: Cheerio<AnyNode>): string => {
  const originalTextValues = new Map<DataNode, string>();
  const originalAttributeValues = new Map<Element, Record<string, string>>();
  const carriageReturnTextNodes: DataNode[] = [];
  const carriageReturnElements: Element[] = [];

  const serializeHtml = (): string => (nodeSelection === undefined ? cheerioApi.html() : cheerioApi.html(nodeSelection));

  try {
    const nodesToVisit = (nodeSelection ?? cheerioApi.root()).toArray();

    for (const node of nodesToVisit) {
      if (isEscapedTextNode(node) && node.data.includes("\r")) {
        carriageReturnTextNodes.push(node);
      }

      if ("attribs" in node && Object.values(node.attribs).some((attributeValue) => attributeValue.includes("\r"))) {
        carriageReturnElements.push(node);
      }

      if (!("children" in node)) {
        continue;
      }

      // Include template contents, which have their own root nodes.
      for (const childNode of node.children) {
        nodesToVisit.push(childNode);
      }

      preserveLeadingNewline(node, originalTextValues);
    }

    const serializedHtml = serializeHtml();

    if (carriageReturnTextNodes.length === 0 && carriageReturnElements.length === 0) {
      return serializedHtml;
    }

    // A literal CR would normalize to LF when parsed again.
    // Substituting a reference before serialization would escape its ampersand, so use a collision-free token.
    const carriageReturnPlaceholder = createCarriageReturnPlaceholder(serializedHtml);

    for (const textNode of carriageReturnTextNodes) {
      if (!originalTextValues.has(textNode)) {
        originalTextValues.set(textNode, textNode.data);
      }

      textNode.data = textNode.data.replaceAll("\r", carriageReturnPlaceholder);
    }

    replaceAttributeCarriageReturns(carriageReturnElements, carriageReturnPlaceholder, originalAttributeValues);

    return serializeHtml().replaceAll(carriageReturnPlaceholder, "&#13;");
  } finally {
    restoreOriginalValues(originalTextValues, originalAttributeValues);
  }
};

const isEscapedTextNode = (node: AnyNode): node is Text => {
  if (node.nodeType !== TEXT_NODE_TYPE || !("data" in node)) {
    return false;
  }

  const { parent } = node;

  return parent === null || !("namespace" in parent) || parent.namespace !== XHTML_NAMESPACE_URI || !UNESCAPED_TEXT_ELEMENT_LOCAL_NAMES.has(parent.name);
};

const preserveLeadingNewline = (node: AnyNode, originalTextValues: Map<DataNode, string>): void => {
  if (!("namespace" in node) || node.namespace !== XHTML_NAMESPACE_URI || !LEADING_NEWLINE_ELEMENT_LOCAL_NAMES.has(node.name)) {
    return;
  }

  // Parsing a complete element discards an LF immediately after its start tag; parsing only its contents does not.
  // https://html.spec.whatwg.org/multipage/parsing.html#parsing-main-inbody
  const [firstChildNode] = node.children;

  if (firstChildNode?.nodeType !== TEXT_NODE_TYPE || !("data" in firstChildNode) || !firstChildNode.data.startsWith("\n")) {
    return;
  }

  originalTextValues.set(firstChildNode, firstChildNode.data);
  firstChildNode.data = `\n${firstChildNode.data}`;
};

const createCarriageReturnPlaceholder = (serializedHtml: string): string => {
  let carriageReturnPlaceholderIndex = 0;
  let carriageReturnPlaceholder = `\uE000${carriageReturnPlaceholderIndex}\uE001`;

  while (serializedHtml.includes(carriageReturnPlaceholder)) {
    carriageReturnPlaceholderIndex += 1;
    carriageReturnPlaceholder = `\uE000${carriageReturnPlaceholderIndex}\uE001`;
  }

  return carriageReturnPlaceholder;
};

const replaceAttributeCarriageReturns = (carriageReturnElements: readonly Element[], carriageReturnPlaceholder: string, originalAttributeValues: Map<Element, Record<string, string>>): void => {
  for (const element of carriageReturnElements) {
    originalAttributeValues.set(element, element.attribs);
    element.attribs = Object.fromEntries(Object.entries(element.attribs).map(([attributeName, attributeValue]) => [attributeName, attributeValue.replaceAll("\r", carriageReturnPlaceholder)]));
  }
};

const restoreOriginalValues = (originalTextValues: ReadonlyMap<DataNode, string>, originalAttributeValues: ReadonlyMap<Element, Record<string, string>>): void => {
  for (const [textNode, originalTextValue] of originalTextValues) {
    textNode.data = originalTextValue;
  }

  for (const [element, originalElementAttributeValues] of originalAttributeValues) {
    element.attribs = originalElementAttributeValues;
  }
};

/*
 * STRUCTURAL EQUIVALENCE
 */

const haveEquivalentNodes = (expectedNodes: readonly AnyNode[], actualNodes: readonly AnyNode[]): boolean => {
  const nodeListsToVisit: [expectedNodeList: readonly AnyNode[], actualNodeList: readonly AnyNode[]][] = [[expectedNodes, actualNodes]];

  for (const [expectedNodeList, actualNodeList] of nodeListsToVisit) {
    if (expectedNodeList.length !== actualNodeList.length) {
      return false;
    }

    for (const [nodeIndex, expectedNode] of expectedNodeList.entries()) {
      const actualNode = actualNodeList[nodeIndex];

      if (actualNode === undefined || !haveEquivalentNodeFields(expectedNode, actualNode)) {
        return false;
      }

      // Template contents have their own root nodes within the children array.
      if (!("children" in expectedNode)) {
        continue;
      }

      if (!("children" in actualNode)) {
        return false;
      }

      nodeListsToVisit.push([expectedNode.children, actualNode.children]);
    }
  }

  return true;
};

const haveEquivalentNodeFields = (expectedNode: AnyNode, actualNode: AnyNode): boolean => {
  if (expectedNode.type !== actualNode.type) {
    return false;
  }

  if ("name" in expectedNode && (!("name" in actualNode) || expectedNode.name !== actualNode.name)) {
    return false;
  }

  if ("data" in expectedNode && (!("data" in actualNode) || expectedNode.data !== actualNode.data)) {
    return false;
  }

  if ("attribs" in expectedNode && (!("attribs" in actualNode) || expectedNode.namespace !== actualNode.namespace || !haveEquivalentAttributes(expectedNode, actualNode))) {
    return false;
  }

  return haveEquivalentDocumentMode(expectedNode, actualNode) && haveEquivalentDocumentType(expectedNode, actualNode);
};

const haveEquivalentAttributes = (expectedElement: Element, actualElement: Element): boolean => {
  const expectedAttributeNames = Object.keys(expectedElement.attribs);

  return (
    expectedAttributeNames.length === Object.keys(actualElement.attribs).length &&
    expectedAttributeNames.every(
      (attributeName) =>
        Object.hasOwn(actualElement.attribs, attributeName) &&
        expectedElement.attribs[attributeName] === actualElement.attribs[attributeName] &&
        expectedElement["x-attribsNamespace"]?.[attributeName] === actualElement["x-attribsNamespace"]?.[attributeName] &&
        expectedElement["x-attribsPrefix"]?.[attributeName] === actualElement["x-attribsPrefix"]?.[attributeName],
    )
  );
};

const haveEquivalentDocumentMode = (expectedNode: AnyNode, actualNode: AnyNode): boolean => {
  const expectedHasMode = "x-mode" in expectedNode;
  const actualHasMode = "x-mode" in actualNode;

  if (!expectedHasMode && !actualHasMode) {
    return true;
  }

  return expectedHasMode && actualHasMode && expectedNode["x-mode"] === actualNode["x-mode"];
};

const haveEquivalentDocumentType = (expectedNode: AnyNode, actualNode: AnyNode): boolean => {
  const expectedIsDocumentType = "x-name" in expectedNode;
  const actualIsDocumentType = "x-name" in actualNode;

  if (!expectedIsDocumentType && !actualIsDocumentType) {
    return true;
  }

  return expectedIsDocumentType && actualIsDocumentType && expectedNode["x-name"] === actualNode["x-name"] && expectedNode["x-publicId"] === actualNode["x-publicId"] && expectedNode["x-systemId"] === actualNode["x-systemId"];
};
