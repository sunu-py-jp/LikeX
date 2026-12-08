import { entryExtension, nameKey, selectionRoots, validateDestination, normalizeEntryName } from "./entries";
import { getEntryIndex, subtreeEntries } from "./entry-index";
import { fileExtension } from "./text";
import { equalEntryAttributes, normalizeEntryAttributes, type ExplorerEntryAttributes } from "./attributes";
import { countFiles, totalFileCountRejection, uploadFileCountRejections } from "./file-count-limits";
import {
  createExplorerUploadSession, createUploadRejection, ExplorerUploadConflictError, ExplorerUploadValidationError, isExplorerUploadSession,
  resolveUploadOptions, validateUploadFiles, inspectUploadCandidates, requiresUploadContentInspection,
  type ExplorerUploadConflict, type ExplorerUploadDecision, type ExplorerUploadOptions, type ExplorerUploadRejection, type ExplorerUploadResult, type ExplorerUploadSession,
} from "./upload";

/** File content is owned by the host or retained as an in-memory browser File. */
export type ExplorerEntry = {
  id: string;
  parent: string;
  name: string;
  /** Derived from name, lowercase without a dot; normalized on every draft boundary. */
  readonly extension?: string;
  kind: "file" | "folder";
  size: number;
  mime: string;
  createdAt: string;
  /** Uploads inherit File.lastModified as UTC ISO; unavailable dates use the import time. */
  updatedAt: string;
  favorite: number;
  source:
    | { kind: "existing"; id: string }
    | { kind: "local"; file: File }
    | null;
  /** Host-owned JSON-compatible data. Kept through local edits and returned on save; never interpreted here. */
  attributes?: ExplorerEntryAttributes;
  /**
   * A folder whose contents live elsewhere and are shown on demand. The listing holds the link
   * itself and never what is inside it. Only `true` is stored; `false` is the same as omitting it.
   */
  linked?: boolean;
};

export type ExplorerSnapshot = { entries: ExplorerEntry[] };
export type ExplorerSavePayload = {
  entries: ExplorerEntry[];
  /** Lazy listings contain only the cache. Persist changes, never replace all server entries. */
  scope?: Readonly<{ kind: "partial"; loadedFolderIds: readonly string[] }>;
  changes: {
    created: ExplorerEntry[];
    updated: ExplorerEntry[];
    deleted: ExplorerEntry[];
  };
};
export type ExplorerAction = {
  action: "create" | "createFile" | "rename" | "move" | "copy" | "delete" | "favorite";
  ids?: string[];
  name?: string;
  parent?: string;
  /** Attributes of the entry made by create or createFile. Any other action rejects them. */
  attributes?: ExplorerEntryAttributes;
  /** Makes the folder created by `create` a linked folder. Any other action rejects it. */
  linked?: boolean;
};

/** Stored only as `true`, so that entries without a link keep their shape. */
function normalizeLinked(value: unknown): true | undefined {
  if (value === undefined || value === false) return undefined;
  if (value !== true) throw new Error("リンクの指定が正しくありません");
  return true;
}

function cloneEntry(entry: ExplorerEntry): ExplorerEntry {
  const cloned: ExplorerEntry = { ...entry, extension: entryExtension(entry), source: entry.source ? { ...entry.source } : null };
  // An explicit undefined is an omitted field: entries without attributes keep their shape.
  if (entry.attributes === undefined) delete cloned.attributes;
  else cloned.attributes = normalizeEntryAttributes(entry.attributes);
  if (normalizeLinked(entry.linked)) cloned.linked = true;
  else delete cloned.linked;
  return cloned;
}

const immutableSnapshots = new WeakSet<ExplorerSnapshot>();

function immutableSnapshot(entries: ExplorerEntry[]): ExplorerSnapshot {
  for (const entry of entries) {
    if (Object.isFrozen(entry)) continue;
    if (entry.source) Object.freeze(entry.source);
    Object.freeze(entry);
  }
  Object.freeze(entries);
  const snapshot = Object.freeze({ entries });
  immutableSnapshots.add(snapshot);
  return snapshot;
}

/** Internal committed state is immutable; boundary copies stay caller-owned. */
export function createDraftSnapshot(entries: readonly ExplorerEntry[]): ExplorerSnapshot {
  return immutableSnapshot(createSnapshot(entries).entries);
}

function editSnapshot(snapshot: ExplorerSnapshot): ExplorerSnapshot {
  return immutableSnapshots.has(snapshot) ? snapshot : createSnapshot(snapshot.entries);
}
function finishEdit(snapshot: ExplorerSnapshot, entries: ExplorerEntry[]): ExplorerSnapshot {
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    const extension = entryExtension(entry);
    if (entry.extension !== extension) entries[index] = { ...entry, extension };
  }
  return immutableSnapshots.has(snapshot) ? immutableSnapshot(entries) : { entries };
}

function assertDestination(entries: readonly ExplorerEntry[], parent: string) {
  validateDestination(entries, [], parent);
}

const suffixCounters = new WeakMap<ReadonlyMap<string, ExplorerEntry>, Map<string, number>>();
function availableName(names: ReadonlyMap<string, ExplorerEntry>, name: string): string {
  const key = nameKey(name);
  if (!names.has(key)) return name;
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot < 160 ? name.slice(dot) : "";
  const base = extension ? name.slice(0, dot) : name;
  const counters = suffixCounters.get(names) ?? new Map<string, number>();
  suffixCounters.set(names, counters);
  for (let index = counters.get(key) ?? 2; ; index++) {
    const suffix = ` (${index})`;
    const candidate = `${base.slice(0, 180 - suffix.length - extension.length)}${suffix}${extension}`;
    if (!names.has(nameKey(candidate))) {
      counters.set(key, index + 1);
      return normalizeEntryName(candidate);
    }
  }
}

/** Clone host-owned data and reject trees that local operations cannot safely edit. */
export function createSnapshot(
  entries: readonly ExplorerEntry[],
): ExplorerSnapshot {
  const cloned = entries.map((entry) => cloneEntry({ ...entry, name: normalizeEntryName(entry.name) }));
  const byId = new Map<string, ExplorerEntry>();
  const siblingNames = new Map<string, Set<string>>();
  for (const entry of cloned) {
    if (
      typeof entry.id !== "string" ||
      !entry.id ||
      entry.id === "root" ||
      byId.has(entry.id)
    ) {
      throw new Error("項目の ID が空、重複、または予約済みです");
    }
    if (entry.kind !== "file" && entry.kind !== "folder")
      throw new Error("項目の種類が正しくありません");
    if (entry.linked && entry.kind !== "folder") throw new Error("リンクにできるのはフォルダだけです");
    byId.set(entry.id, entry);
    const names = siblingNames.get(entry.parent) ?? new Set<string>();
    const key = nameKey(entry.name);
    if (names.has(key))
      throw new Error("同じフォルダに同じ名前の項目があります");
    names.add(key);
    siblingNames.set(entry.parent, names);
  }
  for (const entry of cloned) {
    if (entry.parent === "root") continue;
    const parent = byId.get(entry.parent);
    if (parent?.kind !== "folder") throw new Error("親フォルダが見つかりません");
    // What a link shows is loaded from its own source; it is never part of the listing.
    if (parent.linked) throw new Error("リンクされたフォルダの中の項目は、一覧に含められません");
  }
  const checked = new Set<string>();
  for (const entry of cloned) {
    let current = entry;
    const path = new Set<string>();
    while (!checked.has(current.id)) {
      if (path.has(current.id))
        throw new Error("フォルダの階層が循環しています");
      path.add(current.id);
      if (current.parent === "root") break;
      current = byId.get(current.parent)!;
    }
    for (const id of path) checked.add(id);
  }
  return { entries: cloned };
}

/** Selected descendants travel with their parent, so only roots can change location. */
export function isSameFolderMove(
  entries: readonly ExplorerEntry[], ids: readonly string[], parent: string,
): boolean {
  const { byId } = getEntryIndex(entries);
  if (!ids.length || ids.some(id => !byId.has(id))) return false;
  return selectionRoots(entries, ids).every(entry => entry.parent === parent);
}

function newFolder(parent: string, name: string, now: string, id: string = crypto.randomUUID(),
  attributes?: ExplorerEntryAttributes, linked?: true): ExplorerEntry {
  return {
    id,
    parent,
    name,
    extension: "",
    kind: "folder",
    size: 0,
    mime: "",
    createdAt: now,
    updatedAt: now,
    favorite: 0,
    source: null,
    ...(attributes ? { attributes } : {}),
    ...(linked ? { linked } : {}),
  };
}

/** Apply one atomic local operation. The supplied snapshot is never mutated. */
export function applyAction(
  snapshot: ExplorerSnapshot,
  action: ExplorerAction,
  upload?: ExplorerUploadOptions,
): ExplorerSnapshot {
  const source = editSnapshot(snapshot);
  const index = getEntryIndex(source.entries);
  const { byId, positions } = index;
  const ids = [...new Set(action.ids ?? [])];
  if (action.action !== "create" && action.action !== "createFile" && (!ids.length || ids.some(id => !byId.has(id))))
    throw new Error("操作する項目が見つかりません");
  const attributes = normalizeEntryAttributes(action.attributes);
  if (attributes && action.action !== "create" && action.action !== "createFile")
    throw new Error("項目の属性は、作成する項目にだけ指定できます");
  const linked = normalizeLinked(action.linked);
  if (linked && action.action !== "create") throw new Error("リンクの指定は、フォルダの作成にだけ使えます");
  const roots = selectionRoots(source.entries, ids);
  const now = new Date().toISOString();
  const parent = action.parent ?? "root";
  const entries = [...source.entries];
  const siblingNames = new Map<string, Map<string, ExplorerEntry>>();
  const namesAt = (id: string) => {
    let names = siblingNames.get(id);
    if (!names) {
      names = new Map(index.namesByParent.get(id));
      siblingNames.set(id, names);
    }
    return names;
  };
  let changed = false;
  const replace = (entry: ExplorerEntry) => {
    entries[positions.get(entry.id)!] = entry;
    changed = true;
  };
  const insert = (entry: ExplorerEntry) => {
    entries.push(entry);
    namesAt(entry.parent).set(nameKey(entry.name), entry);
    changed = true;
  };
  switch (action.action) {
    case "create": {
      assertDestination(source.entries, parent);
      const name = normalizeEntryName(action.name);
      if (namesAt(parent).has(nameKey(name))) throw new Error("同じ名前の項目がすでにあります");
      insert(newFolder(parent, name, now, undefined, attributes, linked));
      break;
    }
    case "createFile": {
      assertDestination(source.entries, parent);
      const name = normalizeEntryName(action.name === undefined ? "新しいファイル.txt" : action.name);
      if (namesAt(parent).has(nameKey(name))) throw new Error("同じ名前の項目がすでにあります");
      const mime = fileExtension(name) === "txt" ? "text/plain" : "application/octet-stream";
      const file = new File([], name, { type: mime, lastModified: Date.parse(now) });
      const options = resolveUploadOptions(upload);
      // A single named creation must either succeed or explain the rejection;
      // the batch-only skip policy must never report an uncreated file as success.
      validateUploadFiles([{ file, name, relativePath: name }], { ...options, invalidFileBehavior: "reject-batch" });
      const rejection = totalFileCountRejection(countFiles(source.entries), 1, options.maxTotalFiles);
      if (rejection) throw new ExplorerUploadValidationError([
        createUploadRejection({ file, name, relativePath: name }, [rejection]),
      ]);
      insert({
        id: crypto.randomUUID(), parent, name, kind: "file", size: 0, mime,
        createdAt: now, updatedAt: now, favorite: 0, source: { kind: "local", file },
        ...(attributes ? { attributes } : {}),
      });
      break;
    }
    case "rename": {
      if (ids.length !== 1) throw new Error("名前を変更する項目を1つ選択してください");
      const entry = byId.get(ids[0])!;
      const name = normalizeEntryName(action.name);
      if (entry.kind === "file" && fileExtension(entry.name) !== fileExtension(name))
        throw new Error("名前の変更で拡張子を変更することはできません");
      const duplicate = namesAt(entry.parent).get(nameKey(name));
      if (duplicate && duplicate.id !== entry.id) throw new Error("同じ名前の項目がすでにあります");
      if (entry.name !== name) replace({ ...entry, name, updatedAt: now });
      break;
    }
    case "move":
    case "copy": {
      validateDestination(source.entries, roots, parent);
      const copiedTrees = action.action === "copy"
        ? roots.map(root => subtreeEntries(source.entries, root.id)) : undefined;
      if (copiedTrees) {
        // A copy would be a second link to the same place, loaded and identified separately.
        if (copiedTrees.some(tree => tree.some(entry => entry.linked))) throw new Error("リンクされたフォルダはコピーできません");
        const options = resolveUploadOptions(upload);
        const addedCount = copiedTrees.reduce((count, tree) => count + countFiles(tree), 0);
        const rejection = totalFileCountRejection(countFiles(source.entries), addedCount, options.maxTotalFiles);
        if (rejection) throw new Error(rejection.message);
      }
      for (const [rootIndex, root] of roots.entries()) {
        if (action.action === "move") {
          if (root.parent === parent) continue;
          if (namesAt(parent).has(nameKey(root.name)))
            throw new Error(`「${root.name}」が移動先にすでにあります`);
          namesAt(root.parent).delete(nameKey(root.name));
          const moved = { ...root, parent };
          namesAt(parent).set(nameKey(root.name), moved);
          replace(moved);
        } else {
          const tree = copiedTrees![rootIndex];
          const copiedIds = new Map(tree.map(entry => [entry.id, crypto.randomUUID()]));
          const name = availableName(namesAt(parent), root.name);
          for (const entry of tree) insert({
            ...cloneEntry(entry), id: copiedIds.get(entry.id)!,
            parent: entry.id === root.id ? parent : copiedIds.get(entry.parent)!,
            name: entry.id === root.id ? name : entry.name,
            createdAt: now, updatedAt: now, favorite: 0,
          });
        }
      }
      break;
    }
    case "delete": {
      const removed = new Set(roots.flatMap(root => subtreeEntries(source.entries, root.id).map(entry => entry.id)));
      return finishEdit(source, entries.filter(entry => !removed.has(entry.id)));
    }
    case "favorite": {
      for (const id of ids) {
        const entry = byId.get(id)!;
        replace({ ...entry, favorite: entry.favorite ? 0 : 1, updatedAt: now });
      }
      break;
    }
    default: throw new Error("対応していない操作です");
  }
  return changed ? finishEdit(source, entries) : source;
}

/** Stage browser files and optional webkitRelativePath folders without reading or uploading bytes. */
export function addFiles(
  snapshot: ExplorerSnapshot,
  files: readonly File[],
  parent: string,
  upload?: ExplorerUploadOptions,
  decisions: readonly ExplorerUploadDecision[] = [],
  session?: ExplorerUploadSession,
): ExplorerSnapshot {
  return addFilesWithResult(snapshot, files, parent, upload, decisions, session).snapshot;
}

type UploadInput = Readonly<{
  file: File;
  fileIndex: number;
  parts: readonly string[];
  name: string;
  relativePath: string;
  updatedAt?: string;
}>;

function uploadedFileDate(value: number): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function* normalizeUploadInputs(files: readonly File[]): Generator<import("./upload").ExplorerImportProgress, UploadInput[]> {
  const prepared: UploadInput[] = [];
  yield { phase: "checking", completed: 0, total: files.length };
  for (const [fileIndex, file] of files.entries()) {
    prepared.push(normalizeUploadInput(file, fileIndex));
    yield { phase: "checking", completed: fileIndex + 1, total: files.length };
  }
  return prepared;
}
/** @internal A chosen file as an upload names it: its relative path, split into checked names. */
export function normalizeUploadInput(file: File, fileIndex: number): UploadInput {
  if (!file || typeof file.name !== "string" || !Number.isSafeInteger(file.size) || file.size < 0 ||
    typeof file.arrayBuffer !== "function" ||
    (file.webkitRelativePath !== undefined && typeof file.webkitRelativePath !== "string"))
    throw new Error("ファイルを選択してください");
  const parts = (file.webkitRelativePath || file.name).split("/").map(normalizeEntryName);
  return { file, fileIndex, parts, name: parts[parts.length - 1], relativePath: parts.join("/"), updatedAt: uploadedFileDate(file.lastModified) };
}
type UploadSessionState = {
  parent: string;
  inputs: readonly Readonly<{ file: File; relativePath: string; size: number; mime: string; updatedAt?: string }>[];
  now: string;
  allocations: Map<string, string>;
};
const uploadSessionStates = new WeakMap<ExplorerUploadSession, UploadSessionState>();
const preparedUploadTargets = new WeakMap<ExplorerUploadResult, readonly string[]>();
const noPreparedUploadTargets: readonly string[] = Object.freeze([]);

/** @internal Exact accepted writes, including unchanged overwrites; never infer these from File identity. */
export function getPreparedUploadTargets(result: ExplorerUploadResult): readonly string[] {
  return preparedUploadTargets.get(result) ?? noPreparedUploadTargets;
}

/** Retry metadata is scoped to an explicit batch token, never to committed entries. */
function uploadSessionState(session: ExplorerUploadSession, parent: string, inputs: readonly UploadInput[]) {
  if (!isExplorerUploadSession(session)) throw new Error("アップロードの確認セッションが正しくありません");
  const previous = uploadSessionStates.get(session);
  if (previous) {
    if (previous.parent !== parent || previous.inputs.length !== inputs.length ||
      previous.inputs.some((input, index) => {
        const next = inputs[index];
        return input.file !== next.file || input.relativePath !== next.relativePath ||
          input.size !== next.file.size || input.mime !== next.file.type || input.updatedAt !== next.updatedAt;
      })) throw new Error("アップロードの対象が変わりました。ファイルを選び直してください");
    return previous;
  }
  const state: UploadSessionState = {
    parent,
    inputs: inputs.map(({ file, relativePath, updatedAt }) => ({ file, relativePath, size: file.size, mime: file.type, updatedAt })),
    now: new Date().toISOString(),
    allocations: new Map(),
  };
  uploadSessionStates.set(session, state);
  return state;
}

/** Confirmation is valid only for the complete entry the caller actually saw. */
function matchesUploadDecision(existing: ExplorerEntry, expected: ExplorerEntry): boolean {
  return equalEntry(existing, expected) && existing.createdAt === expected.createdAt && existing.updatedAt === expected.updatedAt;
}

/** Commit accepted files together; skipped inputs never create folders or IDs. */
export function addFilesWithResult(
  ...args: Parameters<typeof prepareFilesWithProgress>
): { snapshot: ExplorerSnapshot; result: ExplorerUploadResult } {
  const operation = prepareFilesWithProgress(...args);
  for (;;) {
    const step = operation.next();
    if (step.done) return step.value;
  }
}

/** Inspect content before staging a single atomic batch; does not persist bytes. */
export async function addFilesWithResultAsync(...args: Parameters<typeof prepareFilesWithProgressAsync>): Promise<{
  snapshot: ExplorerSnapshot; result: ExplorerUploadResult;
}> {
  const operation = prepareFilesWithProgressAsync(...args);
  for (;;) {
    const step = await operation.next();
    if (step.done) return step.value;
  }
}

export async function addFilesAsync(...args: Parameters<typeof prepareFilesWithProgressAsync>): Promise<ExplorerSnapshot> {
  return (await addFilesWithResultAsync(...args)).snapshot;
}

/** Shared by headless callers and GUI/ref imports, including one-file batches. */
export async function* prepareFilesWithProgressAsync(
  snapshot: ExplorerSnapshot,
  files: readonly File[],
  parent: string,
  upload?: ExplorerUploadOptions,
  decisions: readonly ExplorerUploadDecision[] = [],
  session: ExplorerUploadSession = createExplorerUploadSession(),
  execution: Readonly<{ signal?: AbortSignal }> = {},
): AsyncGenerator<import("./upload").ExplorerImportProgress, { snapshot: ExplorerSnapshot; result: ExplorerUploadResult }> {
  const signal = execution.signal ?? new AbortController().signal;
  signal.throwIfAborted();
  const source = editSnapshot(snapshot);
  assertDestination(source.entries, parent);
  const captured = [...files], options = resolveUploadOptions(upload);
  if (!Array.isArray(decisions)) throw new Error("アップロードの確認結果を配列で指定してください");
  const answers = decisions.map(decision => decision && typeof decision === "object" ? {
    ...decision, existing: decision.existing ? cloneEntry(decision.existing) : decision.existing,
  } : decision);
  const normalization = normalizeUploadInputs(captured);
  let prepared: UploadInput[];
  for (;;) {
    signal.throwIfAborted();
    const step = normalization.next();
    if (step.done) { prepared = step.value; break; }
    yield step.value;
  }
  uploadSessionState(session, parent, prepared);
  if (requiresUploadContentInspection(captured, options))
    yield* inspectUploadCandidates(prepared, options, session, signal);
  signal.throwIfAborted();
  const operation = prepareFilesWithProgress(source, captured, parent, options, answers, session);
  for (;;) {
    signal.throwIfAborted();
    const step = operation.next();
    if (step.done) return step.value;
    // Normalization already reported progress before inspection.
    if (step.value.phase !== "checking") yield step.value;
  }
}

/** One private candidate shared by synchronous callers and cooperative UI imports. */
export function* prepareFilesWithProgress(
  snapshot: ExplorerSnapshot,
  files: readonly File[],
  parent: string,
  upload?: ExplorerUploadOptions,
  decisions: readonly ExplorerUploadDecision[] = [],
  session: ExplorerUploadSession = createExplorerUploadSession(),
): Generator<import("./upload").ExplorerImportProgress, { snapshot: ExplorerSnapshot; result: ExplorerUploadResult }> {
  const source = editSnapshot(snapshot);
  assertDestination(source.entries, parent);
  const options = resolveUploadOptions(upload);
  const prepared = yield* normalizeUploadInputs(files);
  const state = uploadSessionState(session, parent, prepared);
  if (!Array.isArray(decisions)) throw new Error("アップロードの確認結果を配列で指定してください");
  const decisionsByIndex = new Map<number, ExplorerUploadDecision>();
  for (const decision of decisions) {
    if (!decision || typeof decision !== "object" ||
      !Number.isSafeInteger(decision.fileIndex) || decision.fileIndex < 0 || decision.fileIndex >= files.length ||
      decisionsByIndex.has(decision.fileIndex) ||
      (decision.action !== "overwrite" && decision.action !== "skip") ||
      !decision.existing || typeof decision.existing !== "object")
      throw new Error("アップロードの確認結果が正しくありません");
    decisionsByIndex.set(decision.fileIndex, decision);
  }
  const { accepted, rejections } = validateUploadFiles(prepared, options, session);
  // Keep initial file validation and later quota rejections in original input order.
  const rejectionsByIndex = new Map<number, ExplorerUploadRejection>();
  if (rejections.length) {
    const acceptedInputs = new Set(accepted);
    let rejectionIndex = 0;
    for (const input of prepared) if (!acceptedInputs.has(input))
      rejectionsByIndex.set(input.fileIndex, rejections[rejectionIndex++]);
  }
  const orderedRejections = () => [...rejectionsByIndex].sort(([left], [right]) => left - right).map(([, rejection]) => rejection);
  let addedCount = 0;
  let overwrittenCount = 0;
  let skippedCount = 0;
  const acceptedTargetIds = new Set<string>();
  const result = (): ExplorerUploadResult => {
    const summary = { attemptedCount: files.length, addedCount, overwrittenCount, skippedCount, rejections: orderedRejections() };
    preparedUploadTargets.set(summary, Object.freeze([...acceptedTargetIds]));
    return summary;
  };
  if (!accepted.length) return { snapshot, result: result() };
  const entries = [...source.entries];
  const positions = new Map(entries.map((entry, index) => [entry.id, index]));
  const allocateId = (key: string) => {
    let id = state.allocations.get(key);
    if (!id || positions.has(id)) {
      id = crypto.randomUUID();
      state.allocations.set(key, id);
    }
    return id;
  };
  const insert = (entry: ExplorerEntry) => {
    positions.set(entry.id, entries.length);
    entries.push(entry);
  };
  const names = new Map<string, Map<string, ExplorerEntry>>();
  for (const entry of entries) {
    const siblings = names.get(entry.parent) ?? new Map<string, ExplorerEntry>();
    siblings.set(nameKey(entry.name), entry);
    names.set(entry.parent, siblings);
  }
  const namesAt = (id: string) => {
    const siblings = names.get(id) ?? new Map<string, ExplorerEntry>();
    names.set(id, siblings);
    return siblings;
  };
  const now = state.now;
  const initialFileCount = countFiles(source.entries);
  let changed = false;
  let conflictCount = 0;
  let firstConflictIndex = 0;
  const unresolved: ExplorerUploadConflict[] = [];
  let preparedCount = 0;
  for (const input of accepted) {
    const { file, fileIndex, parts, relativePath } = input;
    yield { phase: "preparing", completed: preparedCount++, total: accepted.length };
    let destination = parent;
    let missingFolderDepth = parts.length - 1;
    for (let depth = 0; depth < parts.length - 1; depth++) {
      const part = parts[depth];
      const existing = namesAt(destination).get(nameKey(part));
      if (existing) {
        if (existing.kind !== "folder")
          throw new Error(`「${part}」と同じ名前のファイルがすでにあります`);
        destination = existing.id;
      } else {
        missingFolderDepth = depth;
        break;
      }
    }
    const name = parts[parts.length - 1];
    const existing = missingFolderDepth === parts.length - 1 ? namesAt(destination).get(nameKey(name)) : undefined;
    if (existing) {
      if (existing.kind !== "file") throw new Error(`「${relativePath}」と同じ名前のフォルダがすでにあります`);
      conflictCount++;
      const decision = decisionsByIndex.get(fileIndex);
      if (!decision || !matchesUploadDecision(existing, decision.existing)) {
        firstConflictIndex ||= conflictCount;
        unresolved.push({ fileIndex, relativePath, file, existing });
        // Treat unanswered conflicts as skips while counting and validating the
        // rest. The entire candidate remains private until every conflict is resolved.
        continue;
      }
      if (decision.action === "skip") {
        skippedCount++;
        continue;
      }
      const reasons = uploadFileCountRejections(options, addedCount + overwrittenCount, initialFileCount + addedCount, false);
      if (reasons.length) {
        rejectionsByIndex.set(fileIndex, createUploadRejection(input, reasons));
        continue;
      }
      const overwritten: ExplorerEntry = {
        ...existing, size: file.size, mime: file.type || "application/octet-stream", source: { kind: "local", file },
        updatedAt: input.updatedAt ?? now,
      };
      if (!equalEntry(existing, overwritten)) {
        entries[positions.get(existing.id)!] = overwritten;
        namesAt(destination).set(nameKey(existing.name), overwritten);
        changed = true;
      }
      overwrittenCount++;
      acceptedTargetIds.add(existing.id);
      continue;
    }
    const reasons = uploadFileCountRejections(options, addedCount + overwrittenCount, initialFileCount + addedCount, true);
    if (reasons.length) {
      rejectionsByIndex.set(fileIndex, createUploadRejection(input, reasons));
      continue;
    }
    // Only accepted files materialize their missing ancestry. Quota-rejected
    // inputs cannot leave empty folders in an otherwise successful skip batch.
    for (let depth = missingFolderDepth; depth < parts.length - 1; depth++) {
      const folder = newFolder(destination, parts[depth], now, allocateId(`folder:${JSON.stringify(parts.slice(0, depth + 1).map(nameKey))}`));
      insert(folder);
      namesAt(destination).set(nameKey(folder.name), folder);
      destination = folder.id;
    }
    const added: ExplorerEntry = {
      id: allocateId(`file:${fileIndex}`),
      parent: destination,
      name,
      extension: entryExtension({ name, kind: "file" }),
      kind: "file",
      size: file.size,
      mime: file.type || "application/octet-stream",
      createdAt: now,
      updatedAt: input.updatedAt ?? now,
      favorite: 0,
      source: { kind: "local", file },
    };
    insert(added);
    namesAt(destination).set(nameKey(name), added);
    addedCount++;
    acceptedTargetIds.add(added.id);
    changed = true;
  }
  yield { phase: "preparing", completed: preparedCount, total: accepted.length };
  // Unanswered conflicts may still be skipped, so they do not consume capacity.
  // A failure among the known imports cannot be rescued by those answers and
  // must reject the batch before presenting any unnecessary conflict dialogs.
  if (rejectionsByIndex.size && options.invalidFileBehavior !== "skip")
    throw new ExplorerUploadValidationError(orderedRejections());
  if (unresolved.length)
    throw new ExplorerUploadConflictError(unresolved[0], session, firstConflictIndex, conflictCount, unresolved);
  return { snapshot: changed ? finishEdit(source, entries) : snapshot, result: result() };
}

function equalEntry(left: ExplorerEntry, right: ExplorerEntry): boolean {
  const leftSource = left.source;
  const rightSource = right.source;
  const sameSource =
    leftSource === rightSource ||
    (leftSource?.kind === "existing" &&
      rightSource?.kind === "existing" &&
      leftSource.id === rightSource.id) ||
    (leftSource?.kind === "local" &&
      rightSource?.kind === "local" &&
      leftSource.file === rightSource.file);
  // Timestamps alone do not leave a draft dirty after an operation is reversed.
  return (
    left.id === right.id &&
    left.parent === right.parent &&
    left.name === right.name &&
    left.kind === right.kind &&
    left.size === right.size &&
    left.mime === right.mime &&
    left.favorite === right.favorite &&
    !!left.linked === !!right.linked &&
    sameSource &&
    equalEntryAttributes(left.attributes, right.attributes)
  );
}

type SnapshotChanges = ExplorerSavePayload["changes"];
const snapshotChanges = new WeakMap<ExplorerSnapshot, WeakMap<ExplorerSnapshot, SnapshotChanges>>();
function compareSnapshots(baseline: ExplorerSnapshot, draft: ExplorerSnapshot) {
  const cached = snapshotChanges.get(baseline)?.get(draft);
  if (cached) return cached;
  const original = getEntryIndex(baseline.entries).byId;
  const current = getEntryIndex(draft.entries).byId;
  const changes = {
    created: draft.entries.filter((entry) => !original.has(entry.id)),
    updated: draft.entries.filter((entry) => {
      const previous = original.get(entry.id);
      return previous !== undefined && previous !== entry && !equalEntry(previous, entry);
    }),
    deleted: baseline.entries.filter((entry) => !current.has(entry.id)),
  };
  if (immutableSnapshots.has(baseline) && immutableSnapshots.has(draft)) {
    const drafts = snapshotChanges.get(baseline) ?? new WeakMap<ExplorerSnapshot, SnapshotChanges>();
    drafts.set(draft, changes);
    snapshotChanges.set(baseline, drafts);
  }
  return changes;
}

/** The host receives the final tree plus net changes, never a storage operation log. */
export function getSavePayload(
  baseline: ExplorerSnapshot,
  draft: ExplorerSnapshot,
): ExplorerSavePayload {
  const changes = compareSnapshots(baseline, draft);
  return {
    entries: draft.entries.map(cloneEntry),
    changes: {
      created: changes.created.map(cloneEntry),
      updated: changes.updated.map(cloneEntry),
      deleted: changes.deleted.map(cloneEntry),
    },
  };
}

export function hasChanges(
  baseline: ExplorerSnapshot,
  draft: ExplorerSnapshot,
): boolean {
  if (baseline === draft) return false;
  const { created, updated, deleted } = compareSnapshots(baseline, draft);
  return created.length > 0 || updated.length > 0 || deleted.length > 0;
}
