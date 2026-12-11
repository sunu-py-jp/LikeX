import { DRAWING_TEXT_STYLE_KEYS, pickDrawingTextStyle } from "../model/drawing-text";
import type { SpreadsheetCommand, SpreadsheetCommandAnchor } from "./types";
import type { SpreadsheetCommandBaseReceipt } from "./internal-types";
import { addDrawing, deleteDrawing, insertImage, updateDrawing } from "../model/workbook";
import type { SpreadsheetDrawingAnchor, SpreadsheetDrawingPatch, SpreadsheetWorkbook } from "../model/types";
import { getImageDisplaySize, normalizeImageResource } from "../model/image-resources";
import { getShapeDefinition, isSpreadsheetShapeKind } from "../model/shapes";
import { normalizeDrawingRotation } from "../model/drawing-transform";
import { getSpreadsheetLinePoints, isSpreadsheetLine, withLinePoints } from "../model/lines";
import { updateLineEndpoints } from "../model/workbook/lines";
import type { SpreadsheetFeatureSettings } from "../api/resolve-features";
import { commandKeys, commandRecord, rejectCommand, requireCommandFeature, requireCommandSheet } from "./validation";

type DrawingCommand = Extract<SpreadsheetCommand, { type: "images.insert" | "shapes.insert" | "textBoxes.insert" |
  "drawings.delete" | "images.update" | "shapes.update" | "textBoxes.update" | "lines.insert" | "lines.update" }>;

function drawingAnchor(input: SpreadsheetCommandAnchor): SpreadsheetDrawingAnchor {
  const anchor = commandRecord(input, "描画位置");
  commandKeys(anchor, ["row", "column", "offsetX", "offsetY"], "描画位置");
  for (const key of ["offsetX", "offsetY"])
    if (anchor[key] !== undefined && typeof anchor[key] !== "number") return rejectCommand("INVALID_COMMAND", `${key}は数値で指定してください`);
  return { row: input.row, column: input.column, offsetX: input.offsetX ?? 0, offsetY: input.offsetY ?? 0 };
}

function validateImageFit(value: unknown): void {
  if (value !== undefined && value !== "contain" && value !== "fill")
    rejectCommand("INVALID_COMMAND", "画像の表示方法はcontainまたはfillで指定してください");
}

/** Construct typed drawing operations without coupling their defaults or ID creation to a toolbar. */
export function applyDrawingCommand(workbook: SpreadsheetWorkbook, command: DrawingCommand,
  features: SpreadsheetFeatureSettings, nextId: () => string): { workbook: SpreadsheetWorkbook; receipt: SpreadsheetCommandBaseReceipt } {
  const sheet = requireCommandSheet(workbook, command.sheetId);
  const receipt = (next: SpreadsheetWorkbook, drawingId: string, resourceId?: string) => ({ workbook: next,
    receipt: { type: command.type, sheetId: sheet.id, drawingId, ...(resourceId ? { resourceId } : {}) } });
  switch (command.type) {
    case "lines.insert": {
      requireCommandFeature(features, "shapes");
      if (command.shape !== undefined && command.shape !== "line" && command.shape !== "arrow") return rejectCommand("INVALID_COMMAND", "直線または矢印付き直線を指定してください");
      const id = nextId();
      return receipt(addDrawing(workbook, sheet.id, withLinePoints(sheet, { id, type: "shape", shape: command.shape ?? "line",
        anchor: { row: 0, column: 0, offsetX: 0, offsetY: 0 }, width: 1, height: 1, fill: "transparent",
        stroke: command.stroke ?? "#217346", strokeWidth: command.strokeWidth ?? 2, startArrow: command.startArrow, endArrow: command.endArrow, routing: command.routing, bends: command.bends }, command)), id);
    }
    case "lines.update": {
      requireCommandFeature(features, "shapes");
      const previous = getSpreadsheetLinePoints(sheet, command.drawingId);
      const translated = command.start && command.end && !command.start.binding && !command.end.binding &&
        command.start.x - previous.start.x === command.end.x - previous.end.x && command.start.y - previous.start.y === command.end.y - previous.end.y;
      if ((command.start || command.end) && !translated) requireCommandFeature(features, "resize");
      return receipt(updateLineEndpoints(workbook, sheet.id, command.drawingId, command), command.drawingId);
    }
    case "images.insert": {
      requireCommandFeature(features, "images");
      validateImageFit(command.fit);
      commandRecord(command.resource, "画像リソース");
      const resource = normalizeImageResource(command.resource), size = getImageDisplaySize(resource);
      const anchor = drawingAnchor(command.anchor), resourceId = nextId(), drawingId = nextId();
      const scale = command.width !== undefined ? command.width / size.width
        : command.height !== undefined ? command.height / size.height : Math.min(1, 320 / size.width, 240 / size.height);
      const width = command.width ?? size.width * scale;
      const height = command.height ?? size.height * scale;
      return receipt(insertImage(workbook, sheet.id, resourceId, resource,
        { id: drawingId, type: "image", resourceId, anchor, width, height, alt: command.alt ?? resource.name, fit: command.fit,
          flipX: command.flipX, flipY: command.flipY, rotation: command.rotation }), drawingId, resourceId);
    }
    case "shapes.insert": {
      requireCommandFeature(features, "shapes");
      if (!isSpreadsheetShapeKind(command.shape)) return rejectCommand("INVALID_COMMAND", "図形の種類が正しくありません");
      const anchor = drawingAnchor(command.anchor), drawingId = nextId();
      const line = getShapeDefinition(command.shape).geometry.type === "line";
      return receipt(addDrawing(workbook, sheet.id, { ...pickDrawingTextStyle(command), id: drawingId, type: "shape", shape: command.shape, anchor,
        width: command.width ?? 160, height: command.height ?? (line ? 72 : 100), flipX: command.flipX, flipY: command.flipY, rotation: command.rotation,
        ...(command.cornerRadiusRatio !== undefined ? { cornerRadiusRatio: command.cornerRadiusRatio } : {}),
        fill: command.fill ?? (line ? "transparent" : "#e8f3ec"), stroke: command.stroke ?? "#217346", strokeWidth: command.strokeWidth ?? 2,
        ...(command.text !== undefined ? { text: command.text } : {}), ...(command.fontSize !== undefined ? { fontSize: command.fontSize } : {}),
        ...(command.color !== undefined ? { color: command.color } : {}), ...(command.bold !== undefined ? { bold: command.bold } : {}) }), drawingId);
    }
    case "textBoxes.insert": {
      requireCommandFeature(features, "textBoxes");
      const anchor = drawingAnchor(command.anchor), drawingId = nextId();
      return receipt(addDrawing(workbook, sheet.id, { ...pickDrawingTextStyle(command), id: drawingId, type: "text", anchor,
        text: command.text ?? "テキスト", width: command.width ?? 200, height: command.height ?? 80,
        flipX: command.flipX, flipY: command.flipY, rotation: command.rotation,
        fontSize: command.fontSize ?? 16, color: command.color ?? "currentColor", background: command.background ?? "transparent",
        ...(command.bold !== undefined ? { bold: command.bold } : {}) }), drawingId);
    }
    default: {
      if (typeof command.drawingId !== "string" || !command.drawingId) return rejectCommand("INVALID_COMMAND", "drawingIdを指定してください");
      const drawing = sheet.drawings?.find(item => item.id === command.drawingId);
      if (!drawing) return rejectCommand("INVALID_TARGET", "指定された描画オブジェクトが見つかりません");
      const feature = drawing.type === "image" ? "images" : drawing.type === "shape" ? "shapes" : "textBoxes";
      requireCommandFeature(features, feature);
      if (command.type === "drawings.delete") return receipt(deleteDrawing(workbook, sheet.id, drawing.id), drawing.id,
        drawing.type === "image" ? drawing.resourceId : undefined);
      if ((command.type === "images.update" && drawing.type !== "image") || (command.type === "shapes.update" && drawing.type !== "shape") ||
        (command.type === "textBoxes.update" && drawing.type !== "text")) return rejectCommand("INVALID_TARGET", "描画オブジェクトの種類がコマンドと一致しません");
      const patch = commandRecord(command.patch, "更新内容");
      const specific = drawing.type === "image" ? ["resourceId", "alt", "fit"] : drawing.type === "shape" ? ["shape", "fill", "stroke", "strokeWidth", "cornerRadiusRatio", "text", "fontSize", "color", "bold", "startArrow", "endArrow", "routing", "bends"]
        : ["text", "fontSize", "color", "background", "bold"];
      commandKeys(patch, ["anchor", "width", "height", "flipX", "flipY", "rotation", ...specific, ...(drawing.type === "image" ? [] : DRAWING_TEXT_STYLE_KEYS)], "更新内容");
      if (drawing.type === "image") validateImageFit(patch.fit);
      if (drawing.type === "shape" && Object.hasOwn(patch, "shape") && !isSpreadsheetShapeKind(patch.shape))
        return rejectCommand("INVALID_COMMAND", "図形の種類が正しくありません");
      for (const key of ["flipX", "flipY"] as const)
        if (patch[key] !== undefined && typeof patch[key] !== "boolean") return rejectCommand("INVALID_COMMAND", `${key}はtrueまたはfalseで指定してください`);
      if (patch.rotation !== undefined && (typeof patch.rotation !== "number" || !Number.isFinite(patch.rotation)))
        return rejectCommand("INVALID_COMMAND", "rotationは有限の数値で指定してください");
      if (patch.textRotation !== undefined && (typeof patch.textRotation !== "number" || !Number.isFinite(patch.textRotation)))
        return rejectCommand("INVALID_COMMAND", "textRotationは有限の数値で指定してください");
      if (patch.textUpright !== undefined && typeof patch.textUpright !== "boolean")
        return rejectCommand("INVALID_COMMAND", "textUprightはtrueまたはfalseで指定してください");
      if ((patch.width !== undefined && patch.width !== drawing.width) || (patch.height !== undefined && patch.height !== drawing.height) ||
        (drawing.type === "image" && Object.hasOwn(patch, "fit") && (patch.fit ?? "contain") !== (drawing.fit ?? "contain")) ||
        (Object.hasOwn(patch, "rotation") && normalizeDrawingRotation(patch.rotation) !== normalizeDrawingRotation(drawing.rotation)) ||
        (["flipX", "flipY"] as const).some(key => Object.hasOwn(patch, key) && !!patch[key] !== !!drawing[key]))
        requireCommandFeature(features, "resize");
      if (isSpreadsheetLine(drawing) && drawing.line && ["anchor", "width", "height", "rotation", "flipX", "flipY"].some(key => Object.hasOwn(patch, key)))
        return rejectCommand("INVALID_COMMAND", "線の位置・向きはlines.updateの始点・終点で指定してください");
      const normalized: SpreadsheetDrawingPatch = { ...patch,
        ...(patch.anchor !== undefined ? { anchor: drawingAnchor(patch.anchor as SpreadsheetCommandAnchor) } : {}) };
      const next = updateDrawing(workbook, sheet.id, drawing.id, normalized);
      const updated = next.sheets.find(item => item.id === sheet.id)!.drawings!.find(item => item.id === drawing.id)!;
      return receipt(next, drawing.id, updated.type === "image" ? updated.resourceId : undefined);
    }
  }
}
