/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode, DataNode, Element, Text } from "domhandler";

import { XHTML_NAMESPACE_URI } from "../shared/payload.ts";

type CharacterReferenceEncodingRule = (node: Text | Element, attributeName?: string) => boolean;

export const serializeHtmlPreservingStructureAndLineBreaks = (cheerioApi: CheerioAPI, reparseHtml: (serializedHtml: string) => Cheerio<AnyNode>, nodeSelection?: Cheerio<AnyNode>, shouldEncodeCharacterReferences?: CharacterReferenceEncodingRule): string => {
  const expectedNodes = (nodeSelection ?? cheerioApi.root()).toArray();
  const serializedHtml = serializeHtmlPreservingLineBreaks(cheerioApi, nodeSelection, shouldEncodeCharacterReferences);

  // Compare after restoring temporary values; serialized strings cannot reveal namespace changes.
  if (!haveEquivalentNodes(expectedNodes, reparseHtml(serializedHtml).toArray())) {
    throw new Error('The "astro-mail-obfuscation" integration could not serialize HTML without changing its structure.');
  }

  return serializedHtml;
};

/*
 * LINE BREAKS AND CHARACTER REFERENCES
 */

const TEXT_NODE_TYPE = 3;
const LEADING_NEWLINE_ELEMENT_LOCAL_NAMES: ReadonlySet<string> = new Set(["listing", "pre", "textarea"]);

// All obfuscation entrypoints parse HTML with scripting enabled, so <noscript> also serializes its text unescaped.
// https://html.spec.whatwg.org/multipage/parsing.html#serialising-html-fragments
const UNESCAPED_TEXT_ELEMENT_LOCAL_NAMES: ReadonlySet<string> = new Set(["iframe", "noembed", "noframes", "noscript", "plaintext", "script", "style", "xmp"]);

const serializeHtmlPreservingLineBreaks = (cheerioApi: CheerioAPI, nodeSelection?: Cheerio<AnyNode>, shouldEncodeCharacterReferences?: CharacterReferenceEncodingRule): string => {
  const originalTextValues = new Map<DataNode, string>();
  const originalAttributeValues = new Map<Element, Record<string, string>>();
  const textNodesToEncode: Text[] = [];
  const elementsToEncode: Element[] = [];

  const serializeHtml = (): string => (nodeSelection === undefined ? cheerioApi.html() : cheerioApi.html(nodeSelection));

  try {
    const nodesToVisit = (nodeSelection ?? cheerioApi.root()).toArray();

    for (const node of nodesToVisit) {
      if (isEscapedTextNode(node) && (node.data.includes("\r") || shouldEncodeCharacterReferences?.(node) === true)) {
        textNodesToEncode.push(node);
      }

      if ("attribs" in node && hasAttributeToEncode(node, shouldEncodeCharacterReferences)) {
        elementsToEncode.push(node);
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

    if (textNodesToEncode.length === 0 && elementsToEncode.length === 0) {
      return serializedHtml;
    }

    // A literal CR would normalize to LF when parsed again.
    // Callers can also request numeric character references for selected values.
    // Substituting a reference before serialization would escape its ampersand, so use a collision-free token.
    const ampersandPlaceholder = createAmpersandPlaceholder(serializedHtml);

    for (const textNode of textNodesToEncode) {
      if (!originalTextValues.has(textNode)) {
        originalTextValues.set(textNode, textNode.data);
      }

      const shouldEncodeAllCharacters = shouldEncodeCharacterReferences?.(textNode) === true;
      textNode.data = encodeCharacterReferences(textNode.data, ampersandPlaceholder, shouldEncodeAllCharacters);
    }

    encodeAttributeCharacterReferences(elementsToEncode, ampersandPlaceholder, originalAttributeValues, shouldEncodeCharacterReferences);

    return serializeHtml().replaceAll(ampersandPlaceholder, "&");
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

const hasAttributeToEncode = (element: Element, shouldEncodeCharacterReferences?: CharacterReferenceEncodingRule): boolean =>
  Object.entries(element.attribs).some(([attributeName, attributeValue]) => attributeValue.includes("\r") || (attributeValue.length > 0 && shouldEncodeCharacterReferences?.(element, attributeName) === true));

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

const createAmpersandPlaceholder = (serializedHtml: string): string => {
  let ampersandPlaceholderIndex = 0;
  let ampersandPlaceholder = `\uE000${ampersandPlaceholderIndex}\uE001`;

  while (serializedHtml.includes(ampersandPlaceholder)) {
    ampersandPlaceholderIndex += 1;
    ampersandPlaceholder = `\uE000${ampersandPlaceholderIndex}\uE001`;
  }

  return ampersandPlaceholder;
};

const encodeAttributeCharacterReferences = (elementsToEncode: readonly Element[], ampersandPlaceholder: string, originalAttributeValues: Map<Element, Record<string, string>>, shouldEncodeCharacterReferences?: CharacterReferenceEncodingRule): void => {
  for (const element of elementsToEncode) {
    originalAttributeValues.set(element, element.attribs);
    element.attribs = Object.fromEntries(Object.entries(element.attribs).map(([attributeName, attributeValue]) => [attributeName, encodeCharacterReferences(attributeValue, ampersandPlaceholder, shouldEncodeCharacterReferences?.(element, attributeName) === true)]));
  }
};

const encodeCharacterReferences = (unencodedValue: string, ampersandPlaceholder: string, shouldEncodeAllCharacters: boolean): string => {
  if (!shouldEncodeAllCharacters) {
    return unencodedValue.replaceAll("\r", `${ampersandPlaceholder}#13;`);
  }

  // Numeric character references can remap C1 controls and replace lone surrogates with U+FFFD.
  // https://html.spec.whatwg.org/multipage/parsing.html#numeric-character-reference-end-state
  return unencodedValue.replaceAll(/[^\u0080-\u009F\uD800-\uDFFF]/gu, (character) => `${ampersandPlaceholder}#${character.codePointAt(0)};`);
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
