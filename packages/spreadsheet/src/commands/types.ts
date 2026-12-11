import type { SpreadsheetDrawingTextStyle } from "../model/types";
import type { SpreadsheetDrawingPastePayload } from "../model/editing/copy-drawing";
import type { SpreadsheetCellFormat, SpreadsheetImageDrawing, SpreadsheetImageResource, SpreadsheetMergedRange,
  SpreadsheetShapeDrawing, SpreadsheetTextDrawing, SpreadsheetWorkbook } from "../model/types";
import type { SpreadsheetFormattingCommand } from "../api/formatting-commands";
import type { SpreadsheetEditingCommand } from "../api/editing-commands";
import type { SpreadsheetDataValidationCommand } from "../api/data-validation-commands";
import type { SpreadsheetGridLayout, SpreadsheetTableCommand } from "../api/table-commands";
import type { SpreadsheetPrintCommand } from "../api/print-commands";
import type { SpreadsheetFilterCommand } from "../api/filter-commands";
import type { SpreadsheetNamedRangeCommand } from "../api/named-range-commands";
import type { SpreadsheetLookupCommand, SpreadsheetLookupWriteReport } from "../api/lookup-commands";
import type { SpreadsheetClearMode, SpreadsheetCellRangeInput } from "../model/workbook/clear";
import type { SpreadsheetWriteConflictPolicy } from "../model/workbook/write-conflicts";
import type { SpreadsheetLineEndpoint } from "../model/types";
import type { ConditionalEditConflict } from "../json";
export type { ConditionalEditConflict as SpreadsheetConditionalEditConflict } from "../json";

// A mapped type preserves tuple lengths as well as making ordinary arrays readonly.
type DeepReadonly<T> = T extends object ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> } : T;

/** The immutable, committed local draft; unfinished editor text is not included. */
export type SpreadsheetWorkbookSnapshot = DeepReadonly<SpreadsheetWorkbook>;
/** Ephemeral identity and monotonic structure epoch; never written into SPON or XLSX. */
export type SpreadsheetMutationToken = Readonly<{ sessionId: string; structureRevision: number }>;
/** Captured before the agent plans its edit, including an ABA-safe session token. */
export type SpreadsheetMutationSnapshot = Readonly<{ workbook: SpreadsheetWorkbookSnapshot; token: SpreadsheetMutationToken }>;
/** Pure model callers may omit the token and must enforce their own structural revision. */
export type SpreadsheetExpectedWorkbook = Readonly<{ workbook: SpreadsheetWorkbookSnapshot; token?: SpreadsheetMutationToken;
  /** Use workbook when output depends on values the agent read beyond the native command's targets. */
  scope?: "targets" | "workbook" }>;
export type SpreadsheetCommandOptions = Readonly<{ expected?: SpreadsheetExpectedWorkbook }>;
/** Zero-based sheet position, with optional pixel offsets defaulting to zero. */
export type SpreadsheetCommandAnchor = Readonly<{ row: number; column: number; offsetX?: number; offsetY?: number }>;
export type SpreadsheetImageCommandPatch = DeepReadonly<Partial<Omit<SpreadsheetImageDrawing, "id" | "type" | "anchor">> & { anchor?: SpreadsheetCommandAnchor }>;
export type SpreadsheetShapeCommandPatch = DeepReadonly<Partial<Omit<SpreadsheetShapeDrawing, "id" | "type" | "anchor" | "bends">> & { anchor?: SpreadsheetCommandAnchor;
  /** null returns an elbow to its automatic route. */
  bends?: SpreadsheetShapeDrawing["bends"] | null }>;
export type SpreadsheetTextBoxCommandPatch = DeepReadonly<Partial<Omit<SpreadsheetTextDrawing, "id" | "type" | "anchor">> & { anchor?: SpreadsheetCommandAnchor }>;
/** Values accepted by row/column insertion; the stored workbook still uses string cell values. */
export type SpreadsheetInsertValue = string | number | boolean | null;

/** Explicit targets make commands independent of the currently selected sheet or cells. */
export type SpreadsheetCommand = DeepReadonly<
  | SpreadsheetPrintCommand | SpreadsheetFormattingCommand | SpreadsheetEditingCommand | SpreadsheetDataValidationCommand | SpreadsheetTableCommand | SpreadsheetNamedRangeCommand | SpreadsheetFilterCommand | SpreadsheetLookupCommand
  | { type: "cells.set"; sheetId: string; values: Record<string, string>; onConflict?: SpreadsheetWriteConflictPolicy }
  | { type: "cells.clear"; sheetId: string; range: SpreadsheetCellRangeInput; mode?: SpreadsheetClearMode }
  /** Open a rectangular gap, shifting only cells in the selected columns or rows. */
  | { type: "cells.insert"; sheetId: string; range: SpreadsheetCellRangeInput; shift: "down" | "right" }
  /** Omit shift to retain the legacy clear-all operation without moving surrounding cells. */
  | { type: "cells.delete"; sheetId: string; range: SpreadsheetCellRangeInput; shift?: "up" | "left" }
  | { type: "cells.format"; sheetId: string;
      /** Same-sheet A1 cells/ranges; range-containing lists expand to at most 10,000 unique cells. */
      addresses: readonly string[]; format: SpreadsheetCellFormat }
  /** Each outer item is one inserted row; values start at column A. Omitted count uses values.length or 1. */
  | { type: "rows.insert"; sheetId: string; index: number; count?: number; values?: readonly (readonly SpreadsheetInsertValue[])[] }
  /** Each outer item is one inserted column; values start at row 1. Omitted count uses values.length or 1. */
  | { type: "columns.insert"; sheetId: string; index: number; count?: number; values?: readonly (readonly SpreadsheetInsertValue[])[] }
  | { type: "rows.delete" | "columns.delete"; sheetId: string; index: number; count?: number }
  | { type: "columns.resize"; sheetId: string; column: number; width: number }
  | { type: "cells.merge"; sheetId: string; range: SpreadsheetMergedRange; discardContent?: boolean }
  | { type: "cells.unmerge"; sheetId: string; range: SpreadsheetMergedRange }
  | { type: "images.insert"; sheetId: string; resource: SpreadsheetImageResource; anchor: SpreadsheetCommandAnchor;
      width?: number; height?: number; alt?: string; fit?: SpreadsheetImageDrawing["fit"]; flipX?: boolean; flipY?: boolean; rotation?: number }
  | (SpreadsheetDrawingTextStyle & { type: "shapes.insert"; sheetId: string; shape: SpreadsheetShapeDrawing["shape"]; anchor: SpreadsheetCommandAnchor;
      width?: number; height?: number; flipX?: boolean; flipY?: boolean; rotation?: number; fill?: string; stroke?: string; strokeWidth?: number;
      text?: string;
      /** Rounded rectangle radius as a fraction of its shorter side. Omitted uses 0.16667.
       * @minimum 0
       * @maximum 0.5
       */
      cornerRadiusRatio?: number;
      /** @minimum 1
       * @maximum 400
       */
      fontSize?: number; color?: string; bold?: boolean })
  | (SpreadsheetDrawingTextStyle & { type: "textBoxes.insert"; sheetId: string; anchor: SpreadsheetCommandAnchor; text?: string; width?: number; height?: number;
      /** @minimum 1
       * @maximum 400
       */
      fontSize?: number; color?: string; background?: string; bold?: boolean; flipX?: boolean; flipY?: boolean; rotation?: number })
  | { type: "drawings.paste"; sheetId: string; payload: SpreadsheetDrawingPastePayload; anchor?: SpreadsheetCommandAnchor }
  | { type: "drawings.delete"; sheetId: string; drawingId: string }
  /** Coordinates are CSS pixels from A1, excluding the row/column headers. */
  | { type: "lines.insert"; sheetId: string; start: SpreadsheetLineEndpoint; end: SpreadsheetLineEndpoint;
      shape?: "line" | "arrow"; routing?: SpreadsheetShapeDrawing["routing"];
      /** Fixed corners of an elbow; omitted uses the automatic route. */
      bends?: SpreadsheetShapeDrawing["bends"]; stroke?: string; strokeWidth?: number; startArrow?: SpreadsheetShapeDrawing["startArrow"]; endArrow?: SpreadsheetShapeDrawing["endArrow"] }
  /** Supplying an endpoint without binding explicitly detaches it. bends: null returns an elbow to its automatic route. */
  | { type: "lines.update"; sheetId: string; drawingId: string; start?: SpreadsheetLineEndpoint; end?: SpreadsheetLineEndpoint; routing?: SpreadsheetShapeDrawing["routing"]; bends?: SpreadsheetShapeDrawing["bends"] | null; startArrow?: SpreadsheetShapeDrawing["startArrow"]; endArrow?: SpreadsheetShapeDrawing["endArrow"] }
  | { type: "images.update"; sheetId: string; drawingId: string; patch: SpreadsheetImageCommandPatch }
  | { type: "shapes.update"; sheetId: string; drawingId: string; patch: SpreadsheetShapeCommandPatch }
  | { type: "textBoxes.update"; sheetId: string; drawingId: string; patch: SpreadsheetTextBoxCommandPatch }
  | { type: "comments.set"; sheetId: string; address: string; comment: null | { text: string; author?: string } }
  | { type: "sheets.add"; name?: string }
  | { type: "sheets.rename"; sheetId: string; name: string }
  | { type: "sheets.delete"; sheetId: string }
  /** Move a sheet to its final zero-based position within the workbook. */
  | { type: "sheets.move"; sheetId: string; index: number }
>;

/** Zero-based positions immediately below/right of the command target, not an empty-cell search. */
export type SpreadsheetCommandPlacement = Readonly<{ nextRow: number; nextColumn: number }>;

type DrawingPlacementCommand = "drawings.paste" | "images.insert" | "images.update" | "shapes.insert" | "shapes.update" | "textBoxes.insert" | "textBoxes.update" | "lines.insert" | "lines.update";
/** Actual raw-value changes across affected sheets; skipped addresses belong to the destination sheet. */
export type SpreadsheetWriteReport = Readonly<{ changedCount: number; skippedCount: number; skippedAddresses: readonly string[] }>;

type CommandReceiptPlacement<Type extends SpreadsheetCommand["type"]> =
  Type extends DrawingPlacementCommand | "cells.fill" | "cells.move" | "cells.insert" | "tables.insert" | "cells.writeGrid" ? { placement: SpreadsheetCommandPlacement }
    : Type extends "cells.set" | "cells.paste" ? { placement?: SpreadsheetCommandPlacement }
      : Type extends "rows.insert" ? { placement: Readonly<{ nextRow: number; nextColumn?: never }> }
        : Type extends "columns.insert" ? { placement: Readonly<{ nextRow?: never; nextColumn: number }> }
          : { placement?: never };

/**
 * Coordinates describe the state immediately after this command. Later commands do not revise them.
 * Empty cells.set/cells.paste targets have no placement; non-positional commands omit it entirely.
 */
export type SpreadsheetCommandReceipt = {
  [Type in SpreadsheetCommand["type"]]: Readonly<{
    type: Type;
    sheetId: string;
    drawingId?: string;
    resourceId?: string;
    commentId?: string;
    namedRangeId?: string;
    tableId?: string;
    range?: SpreadsheetMergedRange;
    write?: SpreadsheetWriteReport;
  } & CommandReceiptPlacement<Type> & (Type extends DrawingPlacementCommand ? { drawingId: string } : object)
    & (Type extends "images.insert" | "images.update" ? { resourceId: string } : object)
    & (Type extends SpreadsheetNamedRangeCommand["type"] ? { namedRangeId: string } : object)
    & (Type extends "tables.insert" | "tables.delete" ? { tableId: string } : object)
    & (Type extends "tables.insert" | "tables.delete" | "cells.writeGrid" ? { range: SpreadsheetMergedRange } : object)
    & (Type extends "cells.writeGrid" ? { layout: SpreadsheetGridLayout } : object)
    & (Type extends "cells.setByLookup" ? { lookup: SpreadsheetLookupWriteReport } : object)
    & (Type extends "cells.insert" ? { range: SpreadsheetMergedRange } : object)
    & (Type extends "cells.set" | "cells.setByLookup" | "cells.paste" | "cells.fill" | "cells.move" | "cells.replace" | "cells.clear" | "cells.insert" | "cells.delete" | "tables.insert" | "cells.writeGrid"
      ? { write: SpreadsheetWriteReport } : object)>;
}[SpreadsheetCommand["type"]];

export type SpreadsheetCommandErrorCode = "NOT_MOUNTED" | "READ_ONLY" | "SAVING" | "PENDING_EDIT" | "BUSY"
  | "FEATURE_DISABLED" | "INVALID_COMMAND" | "INVALID_TARGET" | "VALIDATION_FAILED"
  | "WRITE_CONFLICT" | "PRECONDITION_FAILED"
  | "REFRESHING" | "EDIT_REQUIRED" | "EDIT_PENDING" | "EDIT_DENIED" | "EDIT_CANCELLED" | "STALE_TARGET";
export type SpreadsheetCommandFailure = Readonly<{
  ok: false;
  code: SpreadsheetCommandErrorCode;
  message: string;
  /** Zero-based index of the rejected command, when failure belongs to a particular command. */
  commandIndex?: number;
  /** Conflicting cell addresses in the failed command. */
  conflicts?: readonly string[];
  /** Expected and live values when a conditional batch is rejected; no command was applied. */
  editConflicts?: readonly ConditionalEditConflict[];
}>;
export type SpreadsheetCommandSuccess = Readonly<{
  ok: true;
  changed: boolean;
  results: readonly SpreadsheetCommandReceipt[];
}>;
export type SpreadsheetCommandResult = SpreadsheetCommandSuccess | SpreadsheetCommandFailure;
