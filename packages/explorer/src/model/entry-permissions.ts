import type { ExplorerAction, ExplorerEntry } from "./draft";
import { getEntryIndex } from "./entry-index";
import { describeEntry, type ExplorerItemInfo } from "./item-info";

/** Operations that the host can allow or deny for one entry or destination. */
export type ExplorerEntryOperation =
  | "preview" | "download" | "copy" | "move" | "rename" | "delete" | "favorite"
  | "overwrite" | "createFile" | "createFolder" | "upload" | "save";

/**
 * The uses of an entry that a denial covers: the entry is operated on itself, whether the
 * operation names it or takes it along with a folder above it ("self"), or only when the
 * operation names it ("direct"); it directly receives created, uploaded, moved or copied
 * entries; or the operated entry or receiving folder is somewhere below it.
 */
export type ExplorerEntryPermissionScope = "self" | "direct" | "destination" | "descendants";
export type ExplorerEntryPermission = boolean | Readonly<{
  allowed: boolean;
  message?: string;
  /**
   * Limits a denial to these uses. Omitted: all of them, so a folder's denial covers everything
   * below it. "direct" alone leaves the entry free to go along with a folder that is renamed,
   * moved, copied, deleted or downloaded as a whole.
   */
  appliesTo?: readonly ExplorerEntryPermissionScope[];
}>;
/** Omitted operations are allowed. A denial can supply the host's own message. */
export type ExplorerEntryPermissions = Readonly<Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>>>;
/** The virtual root is a destination, not a synthetic file or folder. */
export type ExplorerEntryPermissionTarget = ExplorerItemInfo | Readonly<{ id: "root"; kind: "root"; path: "/" }>;
/** Synchronous: read current host state on each execution; promises are rejected. */
export type ExplorerEntryPermissionsResolver = (target: ExplorerEntryPermissionTarget) => ExplorerEntryPermissions | undefined;
export type ExplorerEntryPermissionCheck = Readonly<{
  id: string;
  operation: ExplorerEntryOperation;
  recursive?: boolean;
  /** The entry receives moved or copied entries instead of being moved or copied itself. */
  destination?: boolean;
}>;

/** One refusal: the entry whose answer refused the operation, and the message to show. */
export type ExplorerEntryPermissionDenial = Readonly<{ entryId: string; operation: ExplorerEntryOperation; message: string }>;
/** The first refusal of each refused operation. Allowed operations are omitted. */
export type ExplorerEntryPermissionDenials = Readonly<Partial<Record<ExplorerEntryOperation, ExplorerEntryPermissionDenial>>>;
export type ExplorerEntryPermissionDenialOptions = Readonly<{
  /**
   * Look at no more than this many entries below the checked folders, to bound the work while
   * a large folder is displayed. Refusals found are still certain; what lies beyond is left to
   * the operation. Omitted: everything is looked at.
   */
  maxEntriesBelow?: number;
}>;

export class ExplorerOperationDeniedError extends Error {
  readonly entryId: string;
  readonly operation: ExplorerEntryOperation;

  constructor(entryId: string, operation: ExplorerEntryOperation, message: string) {
    super(message);
    this.name = "ExplorerOperationDeniedError";
    this.entryId = entryId;
    this.operation = operation;
  }
}

const operationLabels: Record<ExplorerEntryOperation, string> = {
  preview: "プレビュー", download: "ダウンロード", copy: "コピー", move: "移動", rename: "名前の変更",
  delete: "削除", favorite: "お気に入りの変更", overwrite: "上書き", createFile: "ファイルの作成",
  createFolder: "フォルダの作成", upload: "アップロード", save: "保存",
};

const permissionScopes: readonly ExplorerEntryPermissionScope[] = ["self", "direct", "destination", "descendants"];
/** How one operation uses an entry. Going along with an operated folder is only ever part of "self". */
type Use = "direct" | "carried" | "destination" | "descendants";
const covers = (scope: ExplorerEntryPermissionScope, uses: ReadonlySet<Use>): boolean =>
  scope === "self" ? uses.has("direct") || uses.has("carried") : uses.has(scope);
/** Creating and uploading always act on the folder that receives the new entries. */
const additions: ReadonlySet<ExplorerEntryOperation> = new Set(["createFile", "createFolder", "upload"]);
/** Operating on a folder in these ways reaches everything below it. */
const subtreeOperations: ReadonlySet<ExplorerEntryOperation> = new Set(["download", "copy", "move", "rename", "delete"]);

function readPermissions(value: unknown): ExplorerEntryPermissions | undefined {
  if (value === undefined) return undefined;
  if (value instanceof Promise) void value.catch(() => {});
  if (!value || typeof value !== "object" || Array.isArray(value) || "then" in value) throw new Error("Invalid permissions");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) throw new Error("Invalid permissions");
  const result: Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>> = {};
  for (const [key, permission] of Object.entries(value)) {
    if (!Object.hasOwn(operationLabels, key)) throw new Error("Invalid operation");
    const operation = key as ExplorerEntryOperation;
    if (permission === undefined) continue;
    if (typeof permission === "boolean") { result[operation] = permission; continue; }
    if (!permission || typeof permission !== "object" || Array.isArray(permission) || "then" in permission) throw new Error("Invalid permission");
    const { allowed, message, appliesTo } = permission as { allowed?: unknown; message?: unknown; appliesTo?: unknown };
    if (typeof allowed !== "boolean" || (message !== undefined && typeof message !== "string")) throw new Error("Invalid permission");
    if (appliesTo === undefined) { result[operation] = { allowed, message }; continue; }
    // Validate a copy: an empty or unknown list would silently allow the operation.
    const scopes: unknown[] = Array.isArray(appliesTo) ? [...appliesTo] : [];
    if (!scopes.length || !scopes.every(scope => permissionScopes.includes(scope as ExplorerEntryPermissionScope)))
      throw new Error("Invalid permission");
    result[operation] = { allowed, message, appliesTo: scopes as ExplorerEntryPermissionScope[] };
  }
  return result;
}

// A registered symbol, so that copies of this module in separate bundles recognize each other's resolvers.
const LAYERS = Symbol.for("likex.explorer.entry-permission-layers");
type LayeredResolver = ExplorerEntryPermissionsResolver & { readonly [LAYERS]?: readonly ExplorerEntryPermissionsResolver[] };
const layersOf = (resolver: ExplorerEntryPermissionsResolver): readonly ExplorerEntryPermissionsResolver[] =>
  (resolver as LayeredResolver)[LAYERS] ?? [resolver];
const refuses = (permission: ExplorerEntryPermission | undefined): permission is false | Exclude<ExplorerEntryPermission, boolean> =>
  permission === false || (typeof permission === "object" && !permission.allowed);

/**
 * @internal Several resolvers consulted as one, in the given order. An operation is refused
 * when any of them refuses it, and each refusal keeps its own message and reach.
 */
export function layerExplorerEntryPermissions(
  ...resolvers: readonly (ExplorerEntryPermissionsResolver | undefined)[]
): ExplorerEntryPermissionsResolver {
  const layers = resolvers.flatMap(resolver => resolver ? layersOf(resolver) : []);
  // Asked directly, one answer has to stand for all: the first message, and the widest reach.
  const combined: ExplorerEntryPermissionsResolver = target => {
    const result: Partial<Record<ExplorerEntryOperation, ExplorerEntryPermission>> = {};
    for (const layer of layers) {
      for (const [key, permission] of Object.entries(readPermissions(layer(target)) ?? {})) {
        const operation = key as ExplorerEntryOperation, previous = result[operation];
        if (!refuses(permission)) continue;
        if (previous === undefined) { result[operation] = permission; continue; }
        const first = typeof previous === "object" ? previous : undefined, next = typeof permission === "object" ? permission : undefined;
        result[operation] = { allowed: false, message: first?.message ?? next?.message,
          ...(first?.appliesTo && next?.appliesTo ? { appliesTo: [...new Set([...first.appliesTo, ...next.appliesTo])] } : {}) };
      }
    }
    return result;
  };
  return Object.defineProperty(combined, LAYERS, { value: layers });
}

/**
 * Refusals in the order an operation reports them. Each entry is resolved once; resolver
 * payloads cannot mutate entries. A denial applies wherever its entry is consulted unless
 * appliesTo limits it to some of those uses. Operations in `settled` are no longer examined,
 * and no more than `below` entries are added from below the checked folders.
 */
function* refusals(
  entries: readonly ExplorerEntry[],
  checks: readonly ExplorerEntryPermissionCheck[],
  resolver?: ExplorerEntryPermissionsResolver,
  settled?: ReadonlySet<ExplorerEntryOperation>,
  below = Infinity,
): Generator<ExplorerEntryPermissionDenial, void, void> {
  const index = getEntryIndex(entries);
  // For each entry: the operations to check, and the uses in which the entry is consulted for them.
  const pending = new Map<string, Map<ExplorerEntryOperation, Set<Use>>>();
  const expanded = new Map<string, Set<string>>();
  const asked = new Set<ExplorerEntryOperation>();
  let added = 0;
  const add = (id: string, operation: ExplorerEntryOperation, scope: Use) => {
    const path = new Set<string>();
    let current = id;
    for (;;) {
      if (path.has(current)) throw new Error("フォルダの階層が循環しています");
      path.add(current);
      const entry = index.byId.get(current);
      if (current !== "root" && !entry) throw new Error("操作する項目が見つかりません");
      const operations = pending.get(current) ?? new Map<ExplorerEntryOperation, Set<Use>>();
      const scopes = operations.get(operation) ?? new Set<Use>();
      // An entry consulted in a scope already has all its ancestors consulted for what is below them.
      if (scopes.has(scope)) return;
      scopes.add(scope);
      operations.set(operation, scopes);
      pending.set(current, operations);
      if (current === "root") return;
      current = entry!.parent;
      scope = "descendants";
    }
  };
  for (const check of checks) {
    if (!Object.hasOwn(operationLabels, check.operation)) throw new Error("対応していない操作です");
    if (check.destination !== undefined && typeof check.destination !== "boolean") throw new Error("対応していない操作です");
    const addition = additions.has(check.operation);
    if (check.destination && !addition && check.operation !== "move" && check.operation !== "copy")
      throw new Error("対応していない操作です");
    const scope: Use = addition || check.destination ? "destination" : "direct";
    asked.add(check.operation);
    add(check.id, check.operation, scope);
    if (check.recursive) {
      const key = `${scope}:${check.operation}`;
      const visited = expanded.get(key) ?? new Set<string>();
      expanded.set(key, visited);
      const descendants = [check.id];
      while (descendants.length) {
        const id = descendants.pop()!;
        if (visited.has(id)) continue;
        const linked = id !== "root" && index.byId.get(id)?.linked === true;
        // A ZIP of a folder leaves out the links it holds.
        if (linked && id !== check.id && check.operation === "download") continue;
        // Every operation walks a folder in the same order, so each stops at the same entry.
        if (!pending.has(id) && ++added > below) break;
        visited.add(id);
        // Below the entry that the check names, entries are operated on because it is.
        add(id, check.operation, scope === "direct" && id !== check.id ? "carried" : scope);
        // What a link shows is not part of the listing: operating on the link does not reach into it.
        if (linked) continue;
        for (const child of index.childrenByParent.get(id) ?? []) descendants.push(child.id);
      }
    }
  }
  if (!resolver) return;
  const layers = layersOf(resolver);
  const open = (operation: ExplorerEntryOperation) => !settled?.has(operation);
  for (const [id, operations] of pending) {
    if (settled) {
      if (settled.size >= asked.size) return;
      let relevant = false;
      for (const operation of operations.keys()) if (open(operation)) { relevant = true; break; }
      if (!relevant) continue;
    }
    const entry = index.byId.get(id);
    const target: ExplorerEntryPermissionTarget = entry ? describeEntry(entries, entry, index) : { id: "root", kind: "root", path: "/" };
    const label = entry ? `「${entry.name}」` : "ルートフォルダ";
    for (const layer of layers) {
      let permissions: ExplorerEntryPermissions | undefined;
      let invalid = false;
      try {
        permissions = readPermissions(layer(target));
      } catch {
        invalid = true;
      }
      for (const [operation, scopes] of operations) {
        if (!open(operation)) continue;
        if (invalid) {
          yield { entryId: id, operation, message: `${label}の${operationLabels[operation]}の許可を確認できません` };
          continue;
        }
        const permission = permissions?.[operation];
        if (!refuses(permission)) continue;
        const appliesTo = typeof permission === "object" ? permission.appliesTo : undefined;
        if (appliesTo && !appliesTo.some(scope => covers(scope, scopes))) continue;
        const message = typeof permission === "object" && permission.message?.trim()
          ? permission.message : `${label}の${operationLabels[operation]}は許可されていません`;
        yield { entryId: id, operation, message };
      }
    }
  }
}

/**
 * Check targets, their ancestors, and optionally their descendants atomically.
 * This is a local operation guard, not server-side authorization or a lock service.
 */
export function assertExplorerEntryPermissions(
  entries: readonly ExplorerEntry[],
  checks: readonly ExplorerEntryPermissionCheck[],
  resolver?: ExplorerEntryPermissionsResolver,
): void {
  for (const refusal of refusals(entries, checks, resolver))
    throw new ExplorerOperationDeniedError(refusal.entryId, refusal.operation, refusal.message);
}

/**
 * Ask without throwing, for example to disable a button: which of the checked operations
 * would be refused, each with the refusal that assertExplorerEntryPermissions reports for it.
 * One pass serves every operation. Targets that do not exist still throw.
 */
export function findExplorerEntryPermissionDenials(
  entries: readonly ExplorerEntry[],
  checks: readonly ExplorerEntryPermissionCheck[],
  resolver?: ExplorerEntryPermissionsResolver,
  options: ExplorerEntryPermissionDenialOptions = {},
): ExplorerEntryPermissionDenials {
  const below = options.maxEntriesBelow ?? Infinity;
  if (typeof below !== "number" || !(below >= 0) || (below !== Infinity && !Number.isInteger(below)))
    throw new Error("maxEntriesBelowには0以上の整数を指定してください");
  const found: Partial<Record<ExplorerEntryOperation, ExplorerEntryPermissionDenial>> = {};
  const settled = new Set<ExplorerEntryOperation>();
  for (const refusal of refusals(entries, checks, resolver, settled, below)) {
    found[refusal.operation] = refusal;
    settled.add(refusal.operation);
  }
  return found;
}

/** Checks for operating on entries themselves, with the same reach as the operation has when it runs. */
export function checksForExplorerEntries(
  ids: readonly string[], operation: ExplorerEntryOperation,
): ExplorerEntryPermissionCheck[] {
  return ids.map(id => ({ id, operation, recursive: subtreeOperations.has(operation) }));
}

/** Map GUI and command actions onto the same permission operations. */
export function checksForExplorerAction(
  entries: readonly ExplorerEntry[], action: ExplorerAction,
): ExplorerEntryPermissionCheck[] {
  const parent = action.parent ?? "root";
  if (action.action === "create" || action.action === "createFile") {
    return [{ id: parent, operation: action.action === "create" ? "createFolder" : "createFile" }];
  }
  const ids = [...new Set(action.ids ?? [])];
  const checks = checksForExplorerEntries(ids, action.action);
  if (action.action === "copy" || action.action === "move") checks.push({ id: parent, operation: action.action, destination: true });
  // Resolve missing selected IDs even when the caller uses this helper separately.
  const { byId } = getEntryIndex(entries);
  if (!ids.length || ids.some(id => !byId.has(id))) throw new Error("操作する項目が見つかりません");
  return checks;
}

function sameContent(before: ExplorerEntry, after: ExplorerEntry): boolean {
  if (before.kind !== after.kind || before.size !== after.size || before.mime !== after.mime) return false;
  const left = before.source, right = after.source;
  return left === right
    || (left?.kind === "existing" && right?.kind === "existing" && left.id === right.id)
    || (left?.kind === "local" && right?.kind === "local" && left.file === right.file);
}

/**
 * Derive checks against the before tree for net changes (including upload results).
 * Creation inside new folders checks the nearest pre-existing destination. A deleted
 * folder is one check, which takes along what the before tree holds below it.
 * Copy sources and upload intent require their action checks as well: net changes
 * alone cannot distinguish a copied entry from another newly created entry.
 */
export function checksForExplorerChanges(
  before: readonly ExplorerEntry[], after: readonly ExplorerEntry[],
): ExplorerEntryPermissionCheck[] {
  const previous = getEntryIndex(before).byId;
  const current = getEntryIndex(after).byId;
  const checks: ExplorerEntryPermissionCheck[] = [];
  const existingParent = (id: string): string => {
    const visited = new Set<string>();
    let parent = id;
    while (parent !== "root" && !previous.has(parent)) {
      if (visited.has(parent)) throw new Error("フォルダの階層が循環しています");
      visited.add(parent);
      const entry = current.get(parent);
      if (!entry) throw new Error("親フォルダが見つかりません");
      parent = entry.parent;
    }
    return parent;
  };
  // A deleted folder takes along what was in it: its check reaches those entries, and what a
  // link holds is not reached. A chain that does not end is left to each entry's own check.
  const deletedParent = (entry: ExplorerEntry): ExplorerEntry | undefined => {
    const parent = previous.get(entry.parent);
    return parent && !current.has(parent.id) && parent.linked !== true ? parent : undefined;
  };
  const ends = new Map<string, boolean>();
  const chainEnds = (entry: ExplorerEntry): boolean => {
    const trail = new Set<string>();
    let result = true;
    for (let at: ExplorerEntry | undefined = entry; at; at = deletedParent(at)) {
      const known = ends.get(at.id);
      if (known !== undefined) { result = known; break; }
      if (trail.has(at.id)) { result = false; break; }
      trail.add(at.id);
    }
    for (const id of trail) ends.set(id, result);
    return result;
  };
  for (const entry of before) {
    if (current.has(entry.id) || (deletedParent(entry) && chainEnds(entry))) continue;
    checks.push({ id: entry.id, operation: "delete", recursive: true });
  }
  for (const entry of after) {
    const original = previous.get(entry.id);
    if (!original) {
      checks.push({ id: existingParent(entry.parent), operation: entry.kind === "folder" ? "createFolder" : "createFile" });
      continue;
    }
    if (entry.name !== original.name) checks.push({ id: entry.id, operation: "rename", recursive: true });
    if (entry.parent !== original.parent) {
      checks.push({ id: entry.id, operation: "move", recursive: true },
        { id: existingParent(entry.parent), operation: "move", destination: true });
    }
    if (entry.favorite !== original.favorite) checks.push({ id: entry.id, operation: "favorite" });
    if (!sameContent(original, entry)) checks.push({ id: entry.id, operation: "overwrite" });
  }
  return checks;
}
