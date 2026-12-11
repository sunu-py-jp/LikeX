import { DRAWING_TEXT_STYLE_KEYS } from "../drawing-text";
import type { SpreadsheetFeatures } from "../../api/features";
import { resolveSpreadsheetFeatures } from "../../api/resolve-features";
import { validateSpreadsheetFeatures } from "../../api/validate-features";
import type { SpreadsheetWorkbookSnapshot } from "../../commands/types";
import { normalizeDrawing } from "../annotations";
import { anchorPoint, detachLineTargets, getSpreadsheetLinePoints, isSpreadsheetLine, sheetDrawingGeometry } from "../lines";
import { normalizeImageResource } from "../image-resources";
import { normalizeWorkbook } from "../workbook/normalize";
import { SPREADSHEET_LIMITS, type SpreadsheetDrawing, type SpreadsheetImageResource, type SpreadsheetWorkbook, type SpreadsheetLinePoints } from "../types";

type DrawingSnapshot = SpreadsheetDrawing extends infer Drawing ? Drawing extends SpreadsheetDrawing
  ? Readonly<Omit<Drawing, "anchor"> & { anchor: Readonly<Drawing["anchor"]> }> : never : never;
/** JSON-serializable copy captured independently of the current source object or browser clipboard. */
export type SpreadsheetDrawingPastePayload = Readonly<{
  drawing: DrawingSnapshot;
  /** Required for images, so the copy survives deletion of the original resource. */
  resource?: Readonly<SpreadsheetImageResource>;
  /** Free endpoints relative to the copied frame, so different sheet dimensions preserve its shape. */
  linePoints?: SpreadsheetLinePoints;
}>;
export type SpreadsheetDrawingCopyOptions = Readonly<{ features?: SpreadsheetFeatures }>;

/** Validate and isolate a caller-owned snapshot before it is used by a paste command. */
export function normalizeDrawingPastePayload(input: SpreadsheetDrawingPastePayload): SpreadsheetDrawingPastePayload {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => key !== "drawing" && key !== "resource" && key !== "linePoints"))
    throw new Error("図形のコピー内容が正しくありません");
  const drawing = input.drawing;
  if (!drawing || typeof drawing !== "object" || Array.isArray(drawing)) throw new Error("図形のコピー内容が正しくありません");
  const common = ["id", "type", "anchor", "width", "height", "flipX", "flipY", "rotation"];
  const specific = drawing.type === "image" ? ["resourceId", "alt", "fit"] : drawing.type === "shape"
    ? ["shape", "fill", "stroke", "strokeWidth", "cornerRadiusRatio", "text", "fontSize", "color", "bold", "line", "startArrow", "endArrow", "routing", "bends"] : ["text", "fontSize", "color", "background", "bold"];
  if (Object.keys(drawing).some(key => !common.includes(key) && !specific.includes(key) && !(drawing.type !== "image" && (DRAWING_TEXT_STYLE_KEYS as readonly string[]).includes(key))) || !drawing.anchor ||
    Object.keys(drawing.anchor).some(key => !["row", "column", "offsetX", "offsetY"].includes(key)))
    throw new Error("図形のコピー内容に未対応のプロパティがあります");
  const resource = drawing.type === "image" ? normalizeImageResource(input.resource!) : undefined;
  if (drawing.type !== "image" && input.resource !== undefined) throw new Error("画像以外には画像リソースを指定できません");
  const normalized = normalizeDrawing(drawing, { rowCount: SPREADSHEET_LIMITS.rows, columnCount: SPREADSHEET_LIMITS.columns },
    resource && drawing.type === "image" ? { images: { [drawing.resourceId]: resource } } : undefined);
  let linePoints: SpreadsheetLinePoints | undefined;
  if (input.linePoints) {
    if (!isSpreadsheetLine(normalized) || Object.keys(input.linePoints).some(key => key !== "start" && key !== "end")) throw new Error("線のコピー内容が正しくありません");
    const point = (value: SpreadsheetLinePoints["start"]) => {
      if (!value || Object.keys(value).some(key => key !== "x" && key !== "y") || ![value.x, value.y].every(n => Number.isFinite(n) && Math.abs(n) <= 20_000)) throw new Error("線のコピー端点が正しくありません");
      return Object.freeze({ x: value.x, y: value.y });
    };
    linePoints = Object.freeze({ start: point(input.linePoints.start), end: point(input.linePoints.end) });
  }
  return Object.freeze({ drawing: normalized, ...(resource ? { resource } : {}), ...(linePoints ? { linePoints } : {}) });
}

/** Read a shape, image or text box without rendering UI or mutating the workbook. */
export function copySpreadsheetDrawing(input: SpreadsheetWorkbookSnapshot, sheetId: string, drawingId: string,
  options: SpreadsheetDrawingCopyOptions = {}): SpreadsheetDrawingPastePayload {
  if (!options || typeof options !== "object" || Array.isArray(options) || Object.keys(options).some(key => key !== "features"))
    throw new Error("コピーの設定が正しくありません");
  validateSpreadsheetFeatures(options.features);
  const features = resolveSpreadsheetFeatures(options.features);
  if (!features.copy) throw new Error("コピーは無効です");
  const workbook = normalizeWorkbook(input as SpreadsheetWorkbook);
  const sheet = workbook.sheets.find(sheet => sheet.id === sheetId);
  const drawing = sheet?.drawings?.find(item => item.id === drawingId);
  if (!drawing) throw new Error("コピーする描画オブジェクトが見つかりません");
  const feature = drawing.type === "image" ? "images" : drawing.type === "shape" ? "shapes" : "textBoxes";
  if (!features[feature]) throw new Error(`機能「${feature}」は無効です`);
  let linePoints: SpreadsheetLinePoints | undefined;
  const detached = detachLineTargets(sheet!, drawing);
  if (isSpreadsheetLine(drawing) && drawing.line) {
    const points = getSpreadsheetLinePoints(sheet!, drawing.id), origin = anchorPoint(detached.anchor, sheetDrawingGeometry(sheet!));
    linePoints = { start: { x: points.start.x - origin.x, y: points.start.y - origin.y }, end: { x: points.end.x - origin.x, y: points.end.y - origin.y } };
  }
  return normalizeDrawingPastePayload({ drawing: detached, ...(linePoints ? { linePoints } : {}), ...(drawing.type === "image" ? { resource: workbook.resources?.images?.[drawing.resourceId] } : {}) });
}
