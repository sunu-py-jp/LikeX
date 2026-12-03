import type { MaybePromise, OperationContext } from "../core";
import type { ExplorerLocationInfo } from "./events";

/** What a host drag source dropped, and where. Captured at the drop; it does not follow later navigation. */
export type ExplorerExternalDropContext = Readonly<{
  /** The registered types found in the drop, each with the string its drag source stored. */
  data: Readonly<Record<string, string>>;
  /** Destination folder: "root" or a folder ID. */
  parentId: string;
  /** The listing that was displayed, which is not always the destination folder. */
  location: ExplorerLocationInfo;
  tabId: string;
  windowId: string;
  /** Originating view; useful for a host dialog, also in detached windows. */
  container: HTMLElement | null;
}>;

/** Accept drags that the host application starts from its own elements. */
export type ExplorerExternalDropOptions = Readonly<{
  /** DataTransfer types set by the host's drag source, for example "application/x-myapp-attachment".
   * Browsers expose only these names while dragging, so they are what the Explorer detects. */
  types: readonly string[];
  /** Return the files to add to `parentId`, or nothing. They pass the same checks as any upload. */
  onDrop: (context: ExplorerExternalDropContext, operation: OperationContext) => MaybePromise<readonly File[] | void>;
}>;

/** Drag payloads the Explorer handles itself. A host cannot take them over. */
const builtIn = new Set(["files", "application/x-explorer"]);

/** Lowercase and deduplicate like DataTransfer stores them; unusable names are left out. */
export function resolveExplorerExternalDropTypes(options: Pick<ExplorerExternalDropOptions, "types"> | null | undefined): readonly string[] {
  const types: unknown = options?.types;
  if (!Array.isArray(types)) return [];
  const resolved = new Set<string>();
  for (const value of types as unknown[]) {
    if (typeof value !== "string") continue;
    const type = value.trim().toLowerCase();
    if (type && !builtIn.has(type)) resolved.add(type);
  }
  return [...resolved];
}

/** The registered types carried by a drag, in registration order. A drag from inside the Explorer never matches. */
export function matchExplorerExternalDropTypes(registered: readonly string[], transferTypes: Iterable<string>): string[] {
  if (!registered.length) return [];
  const carried = new Set<string>();
  for (const type of transferTypes) carried.add(type.toLowerCase());
  if (carried.has("application/x-explorer")) return [];
  return registered.filter(type => carried.has(type));
}
