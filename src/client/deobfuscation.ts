/*
 * Astro Mail Obfuscation (CLIENT)
 *
 * SPDX-FileCopyrightText: 2024 Andreas Brunner
 * SPDX-License-Identifier: MIT
 *
 * Silent errors are intentional.
 */

import type { PayloadAttribute } from "../shared/payload.ts";
import { deserializeElementPayload, XHTML_NAMESPACE_URI } from "../shared/payload.ts";
import { verifyAndDecryptPayload } from "./crypto.ts";
import { isElementNode } from "./nodes.ts";

declare const ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME: string;
declare const ASTRO_MAIL_OBFUSCATION_TRUSTED_TYPES_POLICY_NAME: string;

type ShadowRootVisitor = (shadowRoot: ShadowRoot) => void;

// Includes template contents, open shadow roots, and payloads revealed during restoration.
// Individual failures are ignored so other payloads can still be restored.
export const deobfuscateDocument = async (targetDocument: Document, visitShadowRoot?: ShadowRootVisitor): Promise<void> => {
  const searchRootOwnerElements = new Map<Node, Element>();
  const payloadElements = collectPayloadElements(targetDocument, searchRootOwnerElements, visitShadowRoot);
  await deobfuscatePayloadElements(payloadElements, targetDocument, searchRootOwnerElements, visitShadowRoot);
};

/*
 * PAYLOAD SEARCH
 */

const PAYLOAD_ELEMENT_SELECTOR = `[${ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME}]`;
const DOCUMENT_FRAGMENT_NODE_TYPE = 11;

type PayloadSearchRoot = Document | DocumentFragment | Element;

// Includes template contents and open shadow roots, which querySelectorAll() does not reach.
// Payload validity is checked during deobfuscation.
export const hasPayloadElement = (searchRoot: Document | Element, visitShadowRoot?: ShadowRootVisitor): boolean => {
  // An element search root can itself be a payload element.
  if (isElementNode(searchRoot) && hasSignedPayloadBase64CarrierAttribute(searchRoot)) {
    return true;
  }

  return findPayloadElements(searchRoot, undefined, visitShadowRoot).next().done !== true;
};

// Named form controls can mask hasAttribute() and getAttribute().
export const hasSignedPayloadBase64CarrierAttribute = (element: Element): boolean => Element.prototype.hasAttribute.call(element, ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME);
const getSignedPayloadBase64CarrierAttribute = (element: Element): string | null => Element.prototype.getAttribute.call(element, ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME);

const collectPayloadElements = (initialSearchRoot: PayloadSearchRoot, searchRootOwnerElements: Map<Node, Element>, visitShadowRoot?: ShadowRootVisitor): Element[] => [...findPayloadElements(initialSearchRoot, searchRootOwnerElements, visitShadowRoot)];

const findPayloadElements = function* findPayloadElements(initialSearchRoot: PayloadSearchRoot, searchRootOwnerElements?: Map<Node, Element>, visitShadowRoot?: ShadowRootVisitor): Generator<Element> {
  const searchRoots: PayloadSearchRoot[] = [initialSearchRoot];

  if ("shadowRoot" in initialSearchRoot) {
    appendElementSearchRoot(initialSearchRoot, searchRoots, searchRootOwnerElements, visitShadowRoot);
  }

  for (const searchRoot of searchRoots) {
    // Named form controls can mask querySelectorAll() on inserted form roots.
    // oxlint-disable-next-line typescript/no-deprecated -- Only the overload for deprecated HTML tag names is deprecated.
    const queryElements = (selector: string): NodeListOf<Element> => (isElementNode(searchRoot) ? Element.prototype.querySelectorAll.call(searchRoot, selector) : searchRoot.querySelectorAll(selector));

    yield* queryElements(PAYLOAD_ELEMENT_SELECTOR);

    for (const element of queryElements("*")) {
      appendElementSearchRoot(element, searchRoots, searchRootOwnerElements, visitShadowRoot);
    }
  }
};

const appendElementSearchRoot = (element: Element, searchRoots: PayloadSearchRoot[], searchRootOwnerElements?: Map<Node, Element>, visitShadowRoot?: ShadowRootVisitor): void => {
  const { shadowRoot } = element;
  let searchRoot: DocumentFragment | null = shadowRoot;

  if (isHtmlTemplateElement(element)) {
    if (element.getAttribute("shadowrootmode")?.toLowerCase() === "closed") {
      return;
    }

    searchRoot = element.content;
  }

  // Named form controls can also mask shadowRoot.
  if (searchRoot?.nodeType !== DOCUMENT_FRAGMENT_NODE_TYPE) {
    return;
  }

  searchRoots.push(searchRoot);
  searchRootOwnerElements?.set(searchRoot, element);

  if (searchRoot !== shadowRoot) {
    return;
  }

  visitShadowRoot?.(shadowRoot);
};

const isHtmlTemplateElement = (element: Element): element is HTMLTemplateElement => element.namespaceURI === XHTML_NAMESPACE_URI && element.localName === "template";

/*
 * PAYLOAD DEOBFUSCATION
 */

const MAXIMUM_CONCURRENT_PAYLOAD_ELEMENT_DEOBFUSCATION_PREPARATION_COUNT = 4;

interface PreparedPayloadElementDeobfuscation {
  readonly payloadElement: Element;
  readonly signedPayloadBase64: string;
  readonly payloadAttributes: readonly PayloadAttribute[];
  readonly htmlContent: string;
}

const deobfuscatePayloadElements = async (payloadElements: Element[], targetDocument: Document, searchRootOwnerElements: Map<Node, Element>, visitShadowRoot?: ShadowRootVisitor): Promise<void> => {
  const queuedPayloadElements = new WeakSet(payloadElements);
  let batchStartIndex = 0;

  // Read the growing queue after the previous batch's DOM mutations have completed.
  while (batchStartIndex < payloadElements.length) {
    const batchPayloadElements = payloadElements.slice(batchStartIndex, batchStartIndex + MAXIMUM_CONCURRENT_PAYLOAD_ELEMENT_DEOBFUSCATION_PREPARATION_COUNT);
    batchStartIndex += batchPayloadElements.length;

    // oxlint-disable-next-line eslint/no-await-in-loop -- Later batches can depend on DOM mutations from earlier batches.
    const preparedPayloadElementDeobfuscations = await preparePayloadElementDeobfuscationBatch(batchPayloadElements, targetDocument, searchRootOwnerElements);

    // Keep DOM mutations in queue order so an ancestor's restoration can invalidate queued descendants.
    for (const preparedPayloadElementDeobfuscation of preparedPayloadElementDeobfuscations) {
      if (preparedPayloadElementDeobfuscation === undefined || !applyPreparedPayloadElementDeobfuscation(preparedPayloadElementDeobfuscation, targetDocument, searchRootOwnerElements)) {
        continue;
      }

      enqueueRevealedPayloadElements(preparedPayloadElementDeobfuscation.payloadElement, payloadElements, queuedPayloadElements, searchRootOwnerElements, visitShadowRoot);
    }
  }
};

const preparePayloadElementDeobfuscationBatch = async (batchPayloadElements: readonly Element[], targetDocument: Document, searchRootOwnerElements: ReadonlyMap<Node, Element>): Promise<readonly (PreparedPayloadElementDeobfuscation | undefined)[]> =>
  // oxlint-disable-next-line anti-slop/no-array-filter-map -- Finish all membership checks before preparation can run page code.
  await Promise.all(batchPayloadElements.filter((payloadElement) => isPayloadElementInDocument(payloadElement, targetDocument, searchRootOwnerElements)).map(preparePayloadElementDeobfuscation));

const preparePayloadElementDeobfuscation = async (payloadElement: Element): Promise<PreparedPayloadElementDeobfuscation | undefined> => {
  if (payloadElement.namespaceURI !== XHTML_NAMESPACE_URI) {
    return undefined;
  }

  const signedPayloadBase64 = getSignedPayloadBase64CarrierAttribute(payloadElement);

  if (signedPayloadBase64 === null) {
    return undefined;
  }

  try {
    const serializedElementPayload = await verifyAndDecryptPayload(signedPayloadBase64, payloadElement.localName);
    const [payloadAttributes, htmlContent] = deserializeElementPayload(serializedElementPayload);

    return { payloadElement, signedPayloadBase64, payloadAttributes, htmlContent };
  } catch {
    return undefined;
  }
};

const applyPreparedPayloadElementDeobfuscation = (preparedPayloadElementDeobfuscation: PreparedPayloadElementDeobfuscation, targetDocument: Document, searchRootOwnerElements: ReadonlyMap<Node, Element>): boolean => {
  const { payloadElement, signedPayloadBase64, payloadAttributes, htmlContent } = preparedPayloadElementDeobfuscation;
  const isPayloadElementCurrent = (): boolean => isPayloadElementInDocument(payloadElement, targetDocument, searchRootOwnerElements) && getSignedPayloadBase64CarrierAttribute(payloadElement) === signedPayloadBase64;

  try {
    // While preparation runs, page code may replace the payload, remove the element, or move it.
    // An earlier restoration in the same batch can also invalidate the prepared payload element.
    if (!isPayloadElementCurrent()) {
      return false;
    }

    const stagingElement = stagePayloadElementRestoration(payloadElement, payloadAttributes, htmlContent);

    // Parsing can run custom element constructors before returning.
    if (!isPayloadElementCurrent()) {
      return false;
    }

    return commitPayloadElementRestoration(payloadElement, stagingElement, payloadAttributes, isPayloadElementCurrent) && isPayloadElementInDocument(payloadElement, targetDocument, searchRootOwnerElements);
  } catch {
    return false;
  }
};

const enqueueRevealedPayloadElements = (restoredElement: Element, payloadElements: Element[], queuedPayloadElements: WeakSet<Element>, searchRootOwnerElements: Map<Node, Element>, visitShadowRoot?: ShadowRootVisitor): void => {
  for (const payloadElement of findPayloadElements(restoredElement, searchRootOwnerElements, visitShadowRoot)) {
    if (queuedPayloadElements.has(payloadElement)) {
      continue;
    }

    queuedPayloadElements.add(payloadElement);
    payloadElements.push(payloadElement);
  }
};

const isPayloadElementInDocument = (payloadElement: Element, targetDocument: Document, searchRootOwnerElements: ReadonlyMap<Node, Element>): boolean => {
  // isConnected can be true in another document, so check membership in targetDocument.
  // Template contents and shadow roots have no parent link to their owning element.
  // Named form controls can mask getRootNode().
  let searchRoot = Node.prototype.getRootNode.call(payloadElement);

  while (searchRoot !== targetDocument) {
    const searchRootOwnerElement = searchRootOwnerElements.get(searchRoot);

    if (searchRootOwnerElement === undefined) {
      return false;
    }

    searchRoot = Node.prototype.getRootNode.call(searchRootOwnerElement);
  }

  return true;
};

/*
 * PAYLOAD RESTORATION
 */

const SELECT_STAGING_ATTRIBUTE_NAMES = ["multiple", "size"] as const;

const stagePayloadElementRestoration = (payloadElement: Element, payloadAttributes: readonly PayloadAttribute[], htmlContent: string): Element => {
  // Use a separate element so attribute or HTML assignment errors leave the target untouched.
  // Match the target's parsing context; a generic container would discard table rows and cells.
  // https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-element-innerhtml
  const stagingElement = createPayloadStagingElement(payloadElement);
  setPayloadAttributes(stagingElement, payloadAttributes);
  copySelectStagingAttributes(payloadElement, stagingElement);
  stagingElement.innerHTML = TRUSTED_TYPES_POLICY?.createHTML(htmlContent) ?? htmlContent;

  return stagingElement;
};

const createPayloadStagingElement = (payloadElement: Element): Element => {
  const { ownerDocument, namespaceURI, localName, customElementRegistry } = payloadElement;

  try {
    // Fragment parsing also uses the context element's custom element registry.
    return ownerDocument.createElementNS(namespaceURI, localName, { customElementRegistry });
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "NotSupportedError") {
      throw error;
    }
  }

  // Adopted iframe shadow roots can expose a global registry from their old document.
  // createElementNS() rejects that registry; retain the document-default behavior there.
  return ownerDocument.createElementNS(namespaceURI, localName);
};

const copySelectStagingAttributes = (payloadElement: Element, stagingElement: Element): void => {
  if (payloadElement.localName !== "select") {
    return;
  }

  // Copy selection mode and display size before parsing.
  // This preserves multiple selections and leaves an unselected list box unselected.
  for (const attributeName of SELECT_STAGING_ATTRIBUTE_NAMES) {
    const attributeValue = payloadElement.getAttribute(attributeName);

    if (attributeValue === null) {
      continue;
    }

    stagingElement.setAttribute(attributeName, attributeValue);
  }
};

const commitPayloadElementRestoration = (payloadElement: Element, stagingElement: Element, payloadAttributes: readonly PayloadAttribute[], isPayloadElementCurrent: () => boolean): boolean => {
  const { ownerDocument } = payloadElement;
  const childFragment = ownerDocument.createDocumentFragment();

  // Removing options from the front can change the selection as the staging <select> element empties.
  // https://html.spec.whatwg.org/multipage/form-elements.html#selectedness-setting-algorithm
  while (stagingElement.lastChild !== null) {
    childFragment.prepend(stagingElement.lastChild);
  }

  if (!isPayloadElementCurrent() || !setPayloadAttributes(payloadElement, payloadAttributes, isPayloadElementCurrent)) {
    return false;
  }

  payloadElement.replaceChildren(childFragment);

  // connectedCallback() can install a new payload during insertion.
  if (!isPayloadElementCurrent()) {
    return false;
  }

  payloadElement.removeAttribute(ASTRO_MAIL_OBFUSCATION_SIGNED_PAYLOAD_BASE64_CARRIER_ATTRIBUTE_NAME);

  return getSignedPayloadBase64CarrierAttribute(payloadElement) === null;
};

const setPayloadAttributes = (element: Element, payloadAttributes: readonly PayloadAttribute[], isPayloadElementCurrent?: () => boolean): boolean => {
  for (const [attributeName, attributeValue] of payloadAttributes) {
    const resolvedAttributeValue = resolvePayloadAttributeValue(element, attributeName, attributeValue);

    if (isPayloadElementCurrent?.() === false) {
      return false;
    }

    element.setAttribute(attributeName, resolvedAttributeValue);

    if (isPayloadElementCurrent?.() === false) {
      return false;
    }
  }

  return true;
};

const resolvePayloadAttributeValue = (element: Element, attributeName: string, attributeValue: string): string => {
  const trustedTypesFactory = getTrustedTypesFactory();

  // Omit the namespace because Chrome versions before 110 return null when it is passed, even for HTML elements.
  // Only HTML elements reach this function, so the default HTML namespace is always correct.
  // https://w3c.github.io/trusted-types/dist/spec/#dom-trustedtypepolicyfactory-getattributetype
  if (trustedTypesFactory?.getAttributeType?.(element.localName, attributeName) !== "TrustedScript") {
    return attributeValue;
  }

  return TRUSTED_TYPES_POLICY?.createScript(attributeValue) ?? attributeValue;
};

/*
 * TRUSTED TYPES
 */

type CreateHtmlRule = (htmlContent: string) => string;

type CreateScriptRule = (scriptCode: string) => string;

interface TrustedTypesPolicy {
  readonly createHTML: CreateHtmlRule;
  readonly createScript: CreateScriptRule;
}

interface TrustedTypesFactory {
  readonly createPolicy: (trustedTypesPolicyName: string, rules: TrustedTypesPolicy) => TrustedTypesPolicy;
  readonly getAttributeType?: (elementLocalName: string, attributeName: string, elementNamespaceUri?: string | null, attributeNamespaceUri?: string | null) => string | null;
}

const createTrustedTypesPolicy = (): TrustedTypesPolicy | undefined => {
  const trustedTypesFactory = getTrustedTypesFactory();

  try {
    // Only payloads with verified signatures reach these rules, so preserve their HTML and event handlers.
    return trustedTypesFactory?.createPolicy(ASTRO_MAIL_OBFUSCATION_TRUSTED_TYPES_POLICY_NAME, {
      createHTML(htmlContent) {
        return htmlContent;
      },

      createScript(scriptCode) {
        return scriptCode;
      },
    });
  } catch {
    return undefined;
  }
};

const getTrustedTypesFactory = (): TrustedTypesFactory | undefined =>
  // SAFETY: trustedTypes is an optional browser API; callers handle undefined.
  (globalThis as typeof globalThis & { trustedTypes?: TrustedTypesFactory }).trustedTypes;

const TRUSTED_TYPES_POLICY = createTrustedTypesPolicy();
