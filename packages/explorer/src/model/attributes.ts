/** A JSON-compatible value. Dates, classes, functions, undefined and non-finite numbers are not accepted. */
export type ExplorerAttributeValue =
  | string | number | boolean | null
  | readonly ExplorerAttributeValue[]
  | { readonly [key: string]: ExplorerAttributeValue };

/** Host-owned data of one entry. The Explorer keeps and returns it, and never reads its meaning. */
export type ExplorerEntryAttributes = { readonly [key: string]: ExplorerAttributeValue };

/** Nested objects and arrays below the attributes object itself. */
export const EXPLORER_ATTRIBUTES_MAX_DEPTH = 8;
/** Every value counts, including each array item and nested object. */
export const EXPLORER_ATTRIBUTES_MAX_VALUES = 1_000;
/** Total length of all keys and string values, in UTF-16 code units. */
export const EXPLORER_ATTRIBUTES_MAX_TEXT_LENGTH = 16_384;

const invalid = () => new Error("項目の属性はJSON互換のオブジェクトで指定してください");
const tooLarge = () => new Error("項目の属性が大きすぎます。階層・件数・文字数を減らしてください");

// Normalized copies are deeply frozen, so one copy is shared by every later snapshot and callback.
const normalized = new WeakSet<object>();
type Budget = { values: number; text: number };

function spend(budget: Budget, text: number) {
  budget.values++;
  budget.text += text;
  if (budget.values > EXPLORER_ATTRIBUTES_MAX_VALUES || budget.text > EXPLORER_ATTRIBUTES_MAX_TEXT_LENGTH) throw tooLarge();
}

function copyValue(value: unknown, depth: number, budget: Budget): ExplorerAttributeValue {
  if (value === null || typeof value === "boolean") { spend(budget, 0); return value; }
  if (typeof value === "string") { spend(budget, value.length); return value; }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw invalid();
    spend(budget, 0);
    return value;
  }
  if (typeof value !== "object") throw invalid();
  // The depth limit also ends a cyclic structure.
  if (depth > EXPLORER_ATTRIBUTES_MAX_DEPTH) throw tooLarge();
  spend(budget, 0);
  if (Array.isArray(value)) {
    const items: ExplorerAttributeValue[] = [];
    for (let index = 0; index < value.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      // A hole or an accessor has no JSON value of its own.
      if (!descriptor || !("value" in descriptor)) throw invalid();
      items.push(copyValue(descriptor.value, depth + 1, budget));
    }
    return Object.freeze(items);
  }
  return copyObject(value, depth, budget);
}

function copyObject(value: object, depth: number, budget: Budget): ExplorerEntryAttributes {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw invalid();
  const copied: Record<string, ExplorerAttributeValue> = {};
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (!descriptor.enumerable) continue;
    // Assigning this key would replace the copy's prototype instead of storing a value.
    if (typeof key !== "string" || key === "__proto__" || !("value" in descriptor)) throw invalid();
    budget.text += key.length;
    copied[key] = copyValue(descriptor.value, depth + 1, budget);
  }
  return Object.freeze(copied);
}

/** Validate host input and return an isolated, deeply frozen copy. Undefined means no attributes. */
export function normalizeEntryAttributes(value: unknown): ExplorerEntryAttributes | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  if (normalized.has(value)) return value as ExplorerEntryAttributes;
  const budget: Budget = { values: 0, text: 0 };
  spend(budget, 0);
  const copied = copyObject(value, 0, budget);
  normalized.add(copied);
  return copied;
}

function equalValue(left: ExplorerAttributeValue, right: ExplorerAttributeValue): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  const leftArray = Array.isArray(left), rightArray = Array.isArray(right);
  if (leftArray || rightArray) {
    if (!leftArray || !rightArray || left.length !== right.length) return false;
    return left.every((item, index) => equalValue(item, right[index]));
  }
  const leftObject = left as ExplorerEntryAttributes, rightObject = right as ExplorerEntryAttributes;
  const keys = Object.keys(leftObject);
  return keys.length === Object.keys(rightObject).length &&
    keys.every(key => Object.hasOwn(rightObject, key) && equalValue(leftObject[key], rightObject[key]));
}

const none: ExplorerEntryAttributes = Object.freeze({});

/** Key order is presentation only, and an empty object means the same as no attributes. */
export function equalEntryAttributes(left: ExplorerEntryAttributes | undefined, right: ExplorerEntryAttributes | undefined): boolean {
  return left === right || equalValue(left ?? none, right ?? none);
}
