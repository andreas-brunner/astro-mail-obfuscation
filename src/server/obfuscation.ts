/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

import type { Cheerio, CheerioAPI } from "cheerio";
import type * as CheerioModuleNamespace from "cheerio";
import type { AnyNode, Element, Text } from "domhandler";

import type { PayloadAttribute } from "../shared/payload.ts";
import { createElementPayloadAssociatedData, serializeElementPayload, XHTML_NAMESPACE_URI } from "../shared/payload.ts";
import { classifyAttributeName, collectTargetAttributes } from "./attributes.ts";
import { encryptAndSignPayload } from "./crypto.ts";
import { SUPPORTED_TARGET_ELEMENT_LOCAL_NAMES } from "./rules.ts";
import { serializeHtmlPreservingStructureAndLineBreaks } from "./serialization.ts";

const COMMENT_NODE_TYPE = 8;
const TEXT_NODE_TYPE = 3;

export type CheerioModule = typeof CheerioModuleNamespace;

export interface ObfuscationConfig {
  readonly aesGcmKey: CryptoKey;
  readonly ecdsaPrivateKey: CryptoKey;
  readonly markerAttributeName: string;
  readonly signedPayloadBase64CarrierAttributeName: string;
}

export type TargetSkipDiagnosticReason = "isInsideClosedShadowRoot" | "hasDeclarativeShadowRoot" | "hasNoscriptDescendant";

type SubtreeSkipReason = "isAstroIslandContainer" | "isCustomizedBuiltIn";

type TargetSkipReason = TargetSkipDiagnosticReason | SubtreeSkipReason;

export type TargetSkipDiagnostics = ReadonlyMap<TargetSkipDiagnosticReason, string>;

export interface UnrestorableAttributeDiagnostic {
  readonly elementLocalName: string;
  readonly attributeName: string;
}

interface ElementObfuscationDiagnostics {
  readonly firstObfuscatedScriptContainerElementLocalName: string | null;
  readonly firstUnrestorableAttributeDiagnostic: UnrestorableAttributeDiagnostic | null;
}

export interface SharedObfuscationDiagnostics extends ElementObfuscationDiagnostics {
  readonly firstSkippedCustomizedBuiltInElementLocalName: string | null;
  readonly targetSkipDiagnostics: TargetSkipDiagnostics;
}

/*
 * DOCUMENT OBFUSCATION
 */

const LEADING_CANONICAL_HTML_DOCTYPE_PATTERN = /^<!doctype html>/iu;

export interface DocumentObfuscationResult extends SharedObfuscationDiagnostics {
  readonly obfuscatedHtml: string | null;
  readonly firstUnobfuscatedMarkedElementLocalName: string | null;
  readonly firstSkippedAstroIslandContainerElementLocalName: string | null;
}

export const obfuscateDocumentHtml = async (originalHtml: string, obfuscationConfig: ObfuscationConfig, cheerioModule: CheerioModule): Promise<DocumentObfuscationResult> => {
  // A leading canonical HTML doctype identifies the document without source locations.
  const hasLeadingCanonicalHtmlDoctype = LEADING_CANONICAL_HTML_DOCTYPE_PATTERN.test(originalHtml);

  // parse5 can silently discard customizable <select> markup and its obfuscation markers in documents and fragments.
  // parse5-htmlparser2-tree-adapter silently discards the first of two attributes that share a local name in foreign content, such as href and xlink:href.
  // Wait for the upstream fixes; reliable local workarounds would be disproportionate.
  // https://github.com/inikulin/parse5/pull/1610
  // https://github.com/inikulin/parse5/pull/1975
  const cheerioApi = cheerioModule.load(originalHtml, { sourceCodeLocationInfo: !hasLeadingCanonicalHtmlDoctype });

  const targetElementSkipReasons = new Map<Element, TargetSkipReason>();
  let obfuscatedHtml: string | null = null;
  let supportedTargetElementsObfuscationResult: SupportedTargetElementsObfuscationResult | undefined;

  if (hasDocumentMarkup(cheerioApi)) {
    supportedTargetElementsObfuscationResult = await obfuscateSupportedTargetElements(cheerioApi, obfuscationConfig, targetElementSkipReasons);

    if (supportedTargetElementsObfuscationResult.hasSupportedTargetElement) {
      obfuscatedHtml = serializeHtmlPreservingStructureAndLineBreaks(cheerioApi, (serializedHtml) => cheerioModule.load(serializedHtml).root());
    }
  }

  return {
    obfuscatedHtml,
    firstUnobfuscatedMarkedElementLocalName: getFirstUnobfuscatedMarkedElementLocalName(cheerioApi, obfuscationConfig, targetElementSkipReasons),
    firstSkippedAstroIslandContainerElementLocalName: getFirstSkippedTargetElementLocalName(targetElementSkipReasons, "isAstroIslandContainer"),
    firstSkippedCustomizedBuiltInElementLocalName: getFirstSkippedTargetElementLocalName(targetElementSkipReasons, "isCustomizedBuiltIn"),
    firstObfuscatedScriptContainerElementLocalName: supportedTargetElementsObfuscationResult?.firstObfuscatedScriptContainerElementLocalName ?? null,
    firstUnrestorableAttributeDiagnostic: supportedTargetElementsObfuscationResult?.firstUnrestorableAttributeDiagnostic ?? null,
    targetSkipDiagnostics: collectTargetSkipDiagnostics(cheerioApi, obfuscationConfig, targetElementSkipReasons),
  };
};

const hasDocumentMarkup = (cheerioApi: CheerioAPI): boolean => {
  // The document parser adds an <html> element to fragments; source locations distinguish an explicit one.
  const documentElement = cheerioApi.root().children("html").get(0);
  const sourceCodeLocation = documentElement?.sourceCodeLocation;

  // A parsed HTML doctype also identifies a document when source locations are disabled or the optional <html> tag is omitted.
  return (
    (sourceCodeLocation !== null && sourceCodeLocation !== undefined) ||
    cheerioApi
      .root()
      .contents()
      .toArray()
      .some((node) => "x-name" in node && node["x-name"] === "html")
  );
};

/*
 * FRAGMENT OBFUSCATION
 */

const PAGE_RESOURCE_LINK_RELS: ReadonlySet<string | undefined> = new Set(["preload", "stylesheet"]);
const PAGE_RESOURCE_SCRIPT_TYPES: ReadonlySet<string | undefined> = new Set(["importmap", "module", "speculationrules"]);

export class InvalidFragmentContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidFragmentContentError";
  }
}

export interface FragmentObfuscationResult extends SharedObfuscationDiagnostics {
  readonly obfuscatedHtml: string;
}

export const obfuscateFragmentHtml = async (originalHtml: string, obfuscationConfig: ObfuscationConfig, cheerioModule: CheerioModule): Promise<FragmentObfuscationResult | null> => {
  const cheerioApi = parseFragmentHtml(originalHtml, cheerioModule);

  if (cheerioApi === undefined) {
    return null;
  }

  const targetElementSkipReasons = new Map<Element, TargetSkipReason>();
  const { firstObfuscatedScriptContainerElementLocalName, firstUnrestorableAttributeDiagnostic } = await obfuscateSupportedTargetElements(cheerioApi, obfuscationConfig, targetElementSkipReasons);
  const targetSkipDiagnostics = collectTargetSkipDiagnostics(cheerioApi, obfuscationConfig, targetElementSkipReasons);

  return {
    obfuscatedHtml: serializeHtmlPreservingStructureAndLineBreaks(cheerioApi, (serializedHtml) => cheerioModule.load(serializedHtml, {}, false).root()),
    firstSkippedCustomizedBuiltInElementLocalName: getFirstSkippedTargetElementLocalName(targetElementSkipReasons, "isCustomizedBuiltIn"),
    firstObfuscatedScriptContainerElementLocalName,
    firstUnrestorableAttributeDiagnostic,
    targetSkipDiagnostics,
  };
};

export const obfuscateFragmentHtmlWithCharacterReferences = (originalHtml: string, cheerioModule: CheerioModule): FragmentObfuscationResult | null => {
  const cheerioApi = parseFragmentHtml(originalHtml, cheerioModule);

  if (cheerioApi === undefined) {
    return null;
  }

  const { skippedNodes, targetSkipDiagnostics } = collectSkippedNodes(cheerioApi);

  return {
    obfuscatedHtml: serializeHtmlPreservingStructureAndLineBreaks(
      cheerioApi,
      (serializedHtml) => cheerioModule.load(serializedHtml, {}, false).root(),
      undefined,
      (node, attributeName) => shouldEncodeCharacterReferences(node, skippedNodes, attributeName),
    ),

    firstSkippedCustomizedBuiltInElementLocalName: null,
    firstObfuscatedScriptContainerElementLocalName: null,
    firstUnrestorableAttributeDiagnostic: null,
    targetSkipDiagnostics,
  };
};

const parseFragmentHtml = (originalHtml: string, cheerioModule: CheerioModule): CheerioAPI | undefined => {
  const cheerioApi = cheerioModule.load(originalHtml, { sourceCodeLocationInfo: true }, false);

  // Check before validating top-level nodes: Astro can prepend bootstrap resources when rendering a slot.
  if (hasHtmlElementDescendant(cheerioApi.root(), "astro-island")) {
    return undefined;
  }

  assertFragmentTopLevelNodesAreValid(cheerioApi.root().contents().toArray(), originalHtml);

  return cheerioApi;
};

const assertFragmentTopLevelNodesAreValid = (topLevelNodes: readonly AnyNode[], originalHtml: string): void => {
  // Page resources stay unobfuscated, so accept them only next to content that can be obfuscated.
  const hasSupportedTargetElement = topLevelNodes.some((topLevelNode) => "namespace" in topLevelNode && isSupportedTargetElement(topLevelNode));

  for (const topLevelNode of topLevelNodes) {
    if (topLevelNode.nodeType === COMMENT_NODE_TYPE || (topLevelNode.nodeType === TEXT_NODE_TYPE && "data" in topLevelNode && topLevelNode.data.trim().length === 0)) {
      continue;
    }

    if ("namespace" in topLevelNode && (isSupportedTargetElement(topLevelNode) || (hasSupportedTargetElement && isPageResourceElement(topLevelNode)))) {
      continue;
    }

    throw new InvalidFragmentContentError("The <Obfuscation> component requires its top-level content to consist only of supported HTML elements, whitespace, or comments. Wrap standalone text in a supported HTML element such as <span>.");
  }

  // Parsed top-level nodes alone cannot reveal markup discarded by the fragment parser.
  const discardedTopLevelMarkupErrorMessage = "The <Obfuscation> component requires its top-level content to exclude markup that the HTML parser discards, such as <!DOCTYPE html>, <html>, <head>, or <body>.";
  let consumedOffsetCodeUnits = 0;

  for (const topLevelNode of topLevelNodes) {
    const { sourceCodeLocation } = topLevelNode;

    if (sourceCodeLocation === null || sourceCodeLocation === undefined || originalHtml.slice(consumedOffsetCodeUnits, sourceCodeLocation.startOffset).trim().length > 0) {
      throw new InvalidFragmentContentError(discardedTopLevelMarkupErrorMessage);
    }

    consumedOffsetCodeUnits = Math.max(consumedOffsetCodeUnits, sourceCodeLocation.endOffset);
  }

  if (originalHtml.slice(consumedOffsetCodeUnits).trim().length > 0) {
    throw new InvalidFragmentContentError(discardedTopLevelMarkupErrorMessage);
  }
};

interface SkippedNodesCollectionResult {
  readonly skippedNodes: ReadonlySet<AnyNode>;
  readonly targetSkipDiagnostics: TargetSkipDiagnostics;
}

const collectSkippedNodes = (cheerioApi: CheerioAPI): SkippedNodesCollectionResult => {
  const skippedNodes = new Set<AnyNode>();
  const targetSkipDiagnostics = new Map<TargetSkipDiagnosticReason, string>();
  const nodesToVisit: AnyNode[] = [];

  for (const topLevelElement of cheerioApi.root().children().toArray()) {
    if (isPageResourceElement(topLevelElement)) {
      nodesToVisit.push(topLevelElement);
      continue;
    }

    // Match the <noscript> restriction of AES-GCM obfuscation so switching to it later is seamless.
    if (!hasHtmlElementDescendant(cheerioApi(topLevelElement), "noscript")) {
      continue;
    }

    if (!targetSkipDiagnostics.has("hasNoscriptDescendant")) {
      targetSkipDiagnostics.set("hasNoscriptDescendant", topLevelElement.name);
    }

    nodesToVisit.push(topLevelElement);
  }

  for (const node of nodesToVisit) {
    skippedNodes.add(node);

    if (!("children" in node)) {
      continue;
    }

    // Include template contents, which have their own root nodes.
    for (const childNode of node.children) {
      nodesToVisit.push(childNode);
    }
  }

  return { skippedNodes, targetSkipDiagnostics };
};

const shouldEncodeCharacterReferences = (node: Text | Element, skippedNodes: ReadonlySet<AnyNode>, attributeName?: string): boolean => {
  if (skippedNodes.has(node)) {
    return false;
  }

  if (attributeName !== undefined) {
    // Character references keep the attribute in place, so setAttribute() restrictions do not apply.
    return classifyAttributeName(attributeName) !== "preserved";
  }

  // Leave whitespace-only text nodes unencoded; they carry no protected content.
  if ("data" in node && node.data.trim().length === 0) {
    return false;
  }

  // Keep <script> and <style> text intact in foreign content such as inline SVG too.
  const { parent } = node;

  return parent === null || !("name" in parent) || (parent.name !== "script" && parent.name !== "style");
};

const isPageResourceElement = (element: Element): boolean => {
  const { attribs, name, namespace } = element;

  // Astro adds page resources to a rendered slot: head content if the page has no <head>, and scripts of components inside the slot.
  // Astro 5 and 6 write these scripts before the slot content; Astro 7 writes them where the component contains them.
  // Server Islands load their content later, so reject the module script they add.
  return (
    namespace === XHTML_NAMESPACE_URI &&
    (name === "style" || (name === "link" && PAGE_RESOURCE_LINK_RELS.has(attribs.rel)) || (name === "meta" && attribs["http-equiv"]?.toLowerCase() === "content-security-policy") || (name === "script" && PAGE_RESOURCE_SCRIPT_TYPES.has(attribs.type) && !Object.hasOwn(attribs, "data-island-id")))
  );
};

/*
 * SUPPORTED TARGET ELEMENTS
 */

interface SupportedTargetElementsObfuscationResult extends ElementObfuscationDiagnostics {
  readonly hasSupportedTargetElement: boolean;
}

const obfuscateSupportedTargetElements = async (cheerioApi: CheerioAPI, obfuscationConfig: ObfuscationConfig, targetElementSkipReasons: Map<Element, TargetSkipReason>): Promise<SupportedTargetElementsObfuscationResult> => {
  const supportedTargetElements = collectSupportedTargetElements(cheerioApi, obfuscationConfig, targetElementSkipReasons);
  let firstObfuscatedScriptContainerElementLocalName: string | null = null;
  let firstUnrestorableAttributeDiagnostic: UnrestorableAttributeDiagnostic | null = null;

  // Process targets in document order so diagnostics report the first affected target.
  for (const supportedTargetElement of supportedTargetElements) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Targets must be obfuscated sequentially so a failure stops later mutations.
    const elementObfuscationDiagnostics = await obfuscateSupportedTargetElement(cheerioApi, supportedTargetElement, obfuscationConfig);
    firstObfuscatedScriptContainerElementLocalName ??= elementObfuscationDiagnostics.firstObfuscatedScriptContainerElementLocalName;
    firstUnrestorableAttributeDiagnostic ??= elementObfuscationDiagnostics.firstUnrestorableAttributeDiagnostic;
  }

  // An empty target still needs its marker removed, so it differs from having no targets.
  return { hasSupportedTargetElement: supportedTargetElements.length > 0, firstObfuscatedScriptContainerElementLocalName, firstUnrestorableAttributeDiagnostic };
};

interface DeclarativeShadowRootIndex {
  readonly closedTemplateNodes: ReadonlySet<AnyNode>;
  readonly templateAndAncestorNodes: ReadonlySet<AnyNode>;
}

const collectSupportedTargetElements = (cheerioApi: CheerioAPI, obfuscationConfig: ObfuscationConfig, targetElementSkipReasons: Map<Element, TargetSkipReason>): readonly Element[] => {
  const { markerAttributeName, signedPayloadBase64CarrierAttributeName } = obfuscationConfig;
  const declarativeShadowRootIndex = createDeclarativeShadowRootIndex(cheerioApi);
  const candidateTargetElements = collectCandidateTargetElements(cheerioApi, markerAttributeName);
  const supportedTargetElements = new Set<Element>();

  for (const candidateTargetElement of candidateTargetElements) {
    // Ancestors are visited first so targets with a subtree skip reason retain their entire subtree and markers.
    if (hasSkippedSubtreeAncestor(candidateTargetElement, targetElementSkipReasons)) {
      continue;
    }

    const isSupportedTarget = isSupportedTargetElement(candidateTargetElement);

    if (isSupportedTarget && hasHtmlElementDescendant(cheerioApi(candidateTargetElement), "astro-island")) {
      targetElementSkipReasons.set(candidateTargetElement, "isAstroIslandContainer");
      continue;
    }

    // Check shadow root constraints before filtering unsupported target elements so unsupported targets such as marked hosts or shadow root templates still report diagnostics.
    const declarativeShadowRootSkipReason = getDeclarativeShadowRootSkipReason(candidateTargetElement, declarativeShadowRootIndex);

    if (declarativeShadowRootSkipReason !== undefined) {
      targetElementSkipReasons.set(candidateTargetElement, declarativeShadowRootSkipReason);
      continue;
    }

    if (!isSupportedTarget) {
      continue;
    }

    // Descendants, including customized built-ins, are recreated from the outer payload's HTML.
    // An ancestor that already carries a payload is not obfuscated again, so its descendants still need processing.
    if (hasMatchingAncestor(candidateTargetElement, (ancestorNode) => "attribs" in ancestorNode && supportedTargetElements.has(ancestorNode) && !Object.hasOwn(ancestorNode.attribs, signedPayloadBase64CarrierAttributeName))) {
      cheerioApi(candidateTargetElement).removeAttr(markerAttributeName);
      continue;
    }

    const supportedTargetElementSkipReason = getSupportedTargetElementSkipReason(cheerioApi, candidateTargetElement);

    if (supportedTargetElementSkipReason !== undefined) {
      targetElementSkipReasons.set(candidateTargetElement, supportedTargetElementSkipReason);
      continue;
    }

    normalizeOpenShadowRootAncestors(candidateTargetElement);
    supportedTargetElements.add(candidateTargetElement);
  }

  return [...supportedTargetElements];
};

const createDeclarativeShadowRootIndex = (cheerioApi: CheerioAPI): DeclarativeShadowRootIndex => {
  const declarativeShadowRootTemplateElements = collectMatchingElementsInDocumentOrder(cheerioApi, isDeclarativeShadowRootTemplateElement);
  const closedTemplateNodes = new Set<AnyNode>(declarativeShadowRootTemplateElements.filter((declarativeShadowRootTemplateElement) => declarativeShadowRootTemplateElement.attribs.shadowrootmode?.toLowerCase() === "closed"));

  // innerHTML restoration cannot recreate declarative shadow roots inside a payload.
  const templateAndAncestorNodes = new Set<AnyNode>(declarativeShadowRootTemplateElements);

  for (const declarativeShadowRootTemplateElement of declarativeShadowRootTemplateElements) {
    let { parent: ancestorNode } = declarativeShadowRootTemplateElement;

    while (ancestorNode !== null) {
      templateAndAncestorNodes.add(ancestorNode);
      ancestorNode = ancestorNode.parent;
    }
  }

  return { closedTemplateNodes, templateAndAncestorNodes };
};

const collectCandidateTargetElements = (cheerioApi: CheerioAPI, markerAttributeName: string): readonly Element[] => {
  const rootNode = cheerioApi.root().get(0);

  // Supported fragment top-level elements are implicit targets; a document root's only element child is <html>, which is not a supported target.
  return collectMatchingElementsInDocumentOrder(cheerioApi, (element) => Object.hasOwn(element.attribs, markerAttributeName) || (element.parent === rootNode && isSupportedTargetElement(element)));
};

const getDeclarativeShadowRootSkipReason = (targetElement: Element, declarativeShadowRootIndex: DeclarativeShadowRootIndex): TargetSkipDiagnosticReason | undefined => {
  if (hasMatchingAncestor(targetElement, (ancestorNode) => declarativeShadowRootIndex.closedTemplateNodes.has(ancestorNode))) {
    return "isInsideClosedShadowRoot";
  }

  if (declarativeShadowRootIndex.templateAndAncestorNodes.has(targetElement)) {
    return "hasDeclarativeShadowRoot";
  }

  return undefined;
};

const getSupportedTargetElementSkipReason = (cheerioApi: CheerioAPI, supportedTargetElement: Element): TargetSkipReason | undefined => {
  // An existing customized built-in can run its lifecycle callbacks before its own payload is restored.
  if (Object.hasOwn(supportedTargetElement.attribs, "is")) {
    return "isCustomizedBuiltIn";
  }

  if (hasHtmlElementDescendant(cheerioApi(supportedTargetElement), "noscript")) {
    return "hasNoscriptDescendant";
  }

  return undefined;
};

const normalizeOpenShadowRootAncestors = (targetElement: Element): void => {
  // Callers already skip targets inside closed shadow roots, so matching ancestors are open.
  // Astro's navigation activation expects the canonical lowercase "open" spelling.
  let { parent: ancestorNode } = targetElement;

  while (ancestorNode !== null) {
    if ("name" in ancestorNode && isDeclarativeShadowRootTemplateElement(ancestorNode)) {
      ancestorNode.attribs.shadowrootmode = "open";
    }

    ancestorNode = ancestorNode.parent;
  }
};

const isDeclarativeShadowRootTemplateElement = (element: Element): boolean => {
  const shadowRootMode = element.attribs.shadowrootmode?.toLowerCase();

  return element.namespace === XHTML_NAMESPACE_URI && element.name === "template" && (shadowRootMode === "open" || shadowRootMode === "closed");
};

/*
 * ELEMENT PAYLOADS
 */

const obfuscateSupportedTargetElement = async (cheerioApi: CheerioAPI, supportedTargetElement: Element, obfuscationConfig: ObfuscationConfig): Promise<ElementObfuscationDiagnostics> => {
  // Collect attribute diagnostics before returning early for already-obfuscated or empty targets.
  const { payloadAttributes, firstUnrestorableAttributeName } = collectTargetAttributes(supportedTargetElement, obfuscationConfig.markerAttributeName, obfuscationConfig.signedPayloadBase64CarrierAttributeName);

  const elementObfuscationDiagnostics: ElementObfuscationDiagnostics = {
    firstObfuscatedScriptContainerElementLocalName: null,
    firstUnrestorableAttributeDiagnostic: firstUnrestorableAttributeName === null ? null : { elementLocalName: supportedTargetElement.name, attributeName: firstUnrestorableAttributeName },
  };

  const elementSelection = cheerioApi(supportedTargetElement);
  elementSelection.removeAttr(obfuscationConfig.markerAttributeName);

  // A component may already have obfuscated this element before an outer component or middleware reaches it.
  if (elementSelection.attr(obfuscationConfig.signedPayloadBase64CarrierAttributeName) !== undefined) {
    return elementObfuscationDiagnostics;
  }

  // Reparse in the target element's context so table rows and cells are preserved.
  const childNodeSelection = elementSelection.contents();
  const htmlContent = serializeHtmlPreservingStructureAndLineBreaks(cheerioApi, (serializedHtml) => cheerioApi(supportedTargetElement.cloneNode(false)).html(serializedHtml).contents(), childNodeSelection);

  if (payloadAttributes.length === 0 && htmlContent.length === 0) {
    return elementObfuscationDiagnostics;
  }

  const hasScriptDescendantInSupportedTargetElement = hasScriptDescendant(elementSelection);
  const serializedElementPayload = serializeElementPayload(payloadAttributes, htmlContent);
  const signedPayloadBase64 = await encryptAndSignPayload(serializedElementPayload, obfuscationConfig.aesGcmKey, obfuscationConfig.ecdsaPrivateKey, createElementPayloadAssociatedData(supportedTargetElement.name));

  removePayloadAttributes(supportedTargetElement, payloadAttributes);
  elementSelection.empty();
  elementSelection.attr(obfuscationConfig.signedPayloadBase64CarrierAttributeName, signedPayloadBase64);

  return { ...elementObfuscationDiagnostics, firstObfuscatedScriptContainerElementLocalName: hasScriptDescendantInSupportedTargetElement ? supportedTargetElement.name : null };
};

const hasScriptDescendant = (elementSelection: Cheerio<Element>): boolean => {
  try {
    return hasMatchingDescendant(elementSelection, (descendantNode) => "name" in descendantNode && descendantNode.name === "script");
  } catch {
    // Diagnostics must not prevent content from being obfuscated.
    return false;
  }
};

const removePayloadAttributes = (targetElement: Element, payloadAttributes: readonly PayloadAttribute[]): void => {
  for (const [attributeName] of payloadAttributes) {
    // Cheerio's removeAttr() splits attribute names on whitespace; delete exact attribs keys directly.
    Reflect.deleteProperty(targetElement.attribs, attributeName);
  }
};

/*
 * OBFUSCATION DIAGNOSTICS
 */

const getFirstUnobfuscatedMarkedElementLocalName = (cheerioApi: CheerioAPI, obfuscationConfig: ObfuscationConfig, targetElementSkipReasons: ReadonlyMap<Element, TargetSkipReason>): string | null => {
  try {
    const markedElements = collectMatchingElementsInDocumentOrder(cheerioApi, (element) => Object.hasOwn(element.attribs, obfuscationConfig.markerAttributeName));
    const firstUnobfuscatedMarkedElement = markedElements.find((markedElement) => !targetElementSkipReasons.has(markedElement) && !hasSkippedSubtreeAncestor(markedElement, targetElementSkipReasons) && hasUnobfuscatedElementContent(cheerioApi, markedElement, obfuscationConfig));

    return firstUnobfuscatedMarkedElement?.name ?? null;
  } catch {
    // Diagnostics must not discard successfully obfuscated content.
    return null;
  }
};

const getFirstSkippedTargetElementLocalName = (targetElementSkipReasons: ReadonlyMap<Element, TargetSkipReason>, subtreeSkipReason: SubtreeSkipReason): string | null => {
  for (const [targetElement, targetSkipReason] of targetElementSkipReasons) {
    if (targetSkipReason === subtreeSkipReason) {
      return targetElement.name;
    }
  }

  return null;
};

const collectTargetSkipDiagnostics = (cheerioApi: CheerioAPI, obfuscationConfig: ObfuscationConfig, targetElementSkipReasons: ReadonlyMap<Element, TargetSkipReason>): TargetSkipDiagnostics => {
  const targetSkipDiagnostics = new Map<TargetSkipDiagnosticReason, string>();

  // Diagnostics must not discard successfully obfuscated content.
  try {
    for (const [targetElement, targetSkipReason] of targetElementSkipReasons) {
      // Report <noscript> skips even when <noscript> is empty and no other unobfuscated content remains.
      if (isSubtreeSkipReason(targetSkipReason) || targetSkipDiagnostics.has(targetSkipReason) || (targetSkipReason !== "hasNoscriptDescendant" && !hasUnobfuscatedElementContent(cheerioApi, targetElement, obfuscationConfig))) {
        continue;
      }

      targetSkipDiagnostics.set(targetSkipReason, targetElement.name);
    }
  } catch {
    // Preserve diagnostics already collected if inspecting a later target fails.
  }

  return targetSkipDiagnostics;
};

const hasUnobfuscatedElementContent = (cheerioApi: CheerioAPI, element: Element, obfuscationConfig: ObfuscationConfig): boolean => {
  const nodesToVisit: AnyNode[] = [element];

  for (const node of nodesToVisit) {
    // Existing payloads already cover their content.
    if ("namespace" in node && cheerioApi(node).attr(obfuscationConfig.signedPayloadBase64CarrierAttributeName) !== undefined) {
      continue;
    }

    if ("namespace" in node && Object.keys(node.attribs).some((attributeName) => attributeName !== obfuscationConfig.markerAttributeName && classifyAttributeName(attributeName) !== "preserved")) {
      return true;
    }

    // Empty markup and whitespace alone do not indicate missed content.
    if ((node.nodeType === TEXT_NODE_TYPE || node.nodeType === COMMENT_NODE_TYPE) && "data" in node && node.data.trim().length > 0) {
      return true;
    }

    if (!("children" in node)) {
      continue;
    }

    // Include template contents, which have their own root nodes.
    for (const childNode of node.children) {
      nodesToVisit.push(childNode);
    }
  }

  return false;
};

const hasSkippedSubtreeAncestor = (element: Element, targetElementSkipReasons: ReadonlyMap<Element, TargetSkipReason>): boolean => hasMatchingAncestor(element, (ancestorNode) => "attribs" in ancestorNode && isSubtreeSkipReason(targetElementSkipReasons.get(ancestorNode)));

const isSubtreeSkipReason = (targetSkipReason: TargetSkipReason | undefined): targetSkipReason is SubtreeSkipReason => targetSkipReason === "isAstroIslandContainer" || targetSkipReason === "isCustomizedBuiltIn";

/*
 * DOM INSPECTION
 */

const isSupportedTargetElement = (element: Element): boolean =>
  // SVG elements such as <a> share HTML local names but need different parsing and attribute semantics.
  element.namespace === XHTML_NAMESPACE_URI && SUPPORTED_TARGET_ELEMENT_LOCAL_NAMES.has(element.name);

const collectMatchingElementsInDocumentOrder = (cheerioApi: CheerioAPI, matches: (element: Element) => boolean): readonly Element[] => {
  // Avoid selector queries: cheerio@1.2.0 uses domutils 3.x, which searches deeply nested HTML in quadratic time.
  // https://github.com/advisories/GHSA-qx47-vpjg-465w
  const nodesToVisit: AnyNode[] = cheerioApi.root().toArray();
  const matchingElements: Element[] = [];

  for (let node = nodesToVisit.pop(); node !== undefined; node = nodesToVisit.pop()) {
    if ("attribs" in node && matches(node)) {
      matchingElements.push(node);
    }

    if (!("children" in node)) {
      continue;
    }

    // Include template contents, which have their own root nodes.
    // Push the last child first so the first child is visited next.
    let { lastChild: childNode } = node;

    while (childNode !== null) {
      nodesToVisit.push(childNode);
      childNode = childNode.prev;
    }
  }

  return matchingElements;
};

const hasMatchingAncestor = (element: Element, matches: (ancestorNode: AnyNode) => boolean): boolean => {
  let { parent: ancestorNode } = element;

  while (ancestorNode !== null) {
    if (matches(ancestorNode)) {
      return true;
    }

    ancestorNode = ancestorNode.parent;
  }

  return false;
};

const hasHtmlElementDescendant = (nodeSelection: Cheerio<AnyNode>, elementLocalName: string): boolean => hasMatchingDescendant(nodeSelection, (descendantNode) => "namespace" in descendantNode && descendantNode.namespace === XHTML_NAMESPACE_URI && descendantNode.name === elementLocalName);

const hasMatchingDescendant = (nodeSelection: Cheerio<AnyNode>, matches: (descendantNode: AnyNode) => boolean): boolean => {
  // Descendant selectors can miss template contents, which have their own root nodes.
  const descendantNodes = nodeSelection.contents().toArray();

  for (const descendantNode of descendantNodes) {
    if (matches(descendantNode)) {
      return true;
    }

    if (!("children" in descendantNode)) {
      continue;
    }

    for (const childNode of descendantNode.children) {
      descendantNodes.push(childNode);
    }
  }

  return false;
};
