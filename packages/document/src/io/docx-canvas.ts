import { createOfficeBentConnector, createOfficeConnectorGeometry, createOfficeElbowConnectorGeometry, readOfficeBentConnector, readOfficeElbowConnectorEndpoints, readOfficeConnectorShapeTag, getOfficePresetConnectorPort } from "../ooxml";
import { CONNECTOR_PORTS, connectorLocalToWorld, isConnectorArrowhead, type ConnectorEndpoint, type ConnectorPort } from "../model/core-connectors";
import { getDocumentCanvasConnectorRoute, normalizeCanvasAttributes } from "../model/canvas";
import { getOfficeShapeOutline } from "../model/core-office-shapes";
import type { DocumentBlockPosition, DocumentCanvasAttributes, DocumentCanvasShape, DocumentCanvasConnector } from "../model/types";
import { child, children, attr, localName, descendants, type XmlNode, type Node } from "./docx-reader";
import { writeDocxShape, readDocxColor, readDocxShape } from "./docx-shapes";
import { WPG } from "./docx-xml";
const emu = (value: number) => Math.round(value * 9525);
const rgb = (value: string) => value.replace(/^#/, "").toUpperCase();
const bool = (value: string | undefined) => value === "1" || value === "true";
export function writeDocxCanvas(input: DocumentCanvasAttributes, nextId: () => number): string {
  const canvas = normalizeCanvasAttributes(input), id = nextId(), width = emu(canvas.width), height = emu(canvas.height);
  const ids = new Map(canvas.shapes.map(shape => [shape.id, nextId()]));
  const shapes = canvas.shapes.map(shape => {
    const output = writeDocxShape(shape, ids.get(shape.id)!), wsp = /<wps:wsp>.*<\/wps:wsp>/s.exec(output)![0];
    return wsp.replace('<wps:cNvSpPr/>', `<wps:cNvPr id="${ids.get(shape.id)}" name="Shape ${ids.get(shape.id)}"/><wps:cNvSpPr/>`)
      .replace('<a:off x="0" y="0"/>', `<a:off x="${emu(shape.x)}" y="${emu(shape.y)}"/>`)
      .replace(/<a:prstGeom[^>]*>.*?<\/a:prstGeom>/s, createOfficeConnectorGeometry(shape.preset, getOfficeShapeOutline(shape.preset, shape.width!, shape.height!)));
  }).join("");
  const lines = canvas.connectors.map(line => {
    const id = nextId(), route = getDocumentCanvasConnectorRoute(canvas, line), start = route.points[0], end = route.points.at(-1)!;
    // Fixed corners are native Word connectors; an automatic route is written as its current path.
    const bent = route.bends && createOfficeBentConnector(start, end, route.bends), bounds = bent?.box ?? route.bounds;
    const connection = (point: ConnectorEndpoint, end: "st" | "end") => point.binding ? `<a:${end}Cxn id="${ids.get(point.binding.targetId)}" idx="${CONNECTOR_PORTS.indexOf(point.binding.port)}"/>` : "";
    const geometry = bent ? bent.geometry : line.routing === "elbow" ? createOfficeElbowConnectorGeometry(route.points, bounds) : '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>';
    const flip = bent ? ` rot="${bent.rotation * 60_000}" flipH="${bent.flipX ? 1 : 0}" flipV="${bent.flipY ? 1 : 0}"` : line.routing === "straight" ? ` flipH="${start.x > end.x ? 1 : 0}" flipV="${start.y > end.y ? 1 : 0}"` : "";
    const head = (value: DocumentCanvasConnector["startArrow"]) => value === "openArrow" ? "arrow" : value ?? "none";
    return `<wps:wsp><wps:cNvPr id="${id}" name="Connector ${id}"/><wps:cNvCnPr>${connection(line.start, "st")}${connection(line.end, "end")}</wps:cNvCnPr><wps:spPr><a:xfrm${flip}><a:off x="${emu(bounds.x)}" y="${emu(bounds.y)}"/><a:ext cx="${emu(bounds.width)}" cy="${emu(bounds.height)}"/></a:xfrm>${geometry}<a:noFill/><a:ln w="${emu(line.strokeWidth!)}"><a:solidFill><a:srgbClr val="${rgb(line.stroke!)}"/></a:solidFill><a:prstDash val="solid"/><a:headEnd type="${head(line.startArrow)}"/><a:tailEnd type="${head(line.endArrow)}"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`;
  }).join("");
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${width}" cy="${height}"/><wp:docPr id="${id}" name="Drawing canvas ${id}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${WPG}"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/><a:chOff x="0" y="0"/><a:chExt cx="${width}" cy="${height}"/></a:xfrm></wpg:grpSpPr>${lines}${shapes}</wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

type Place = (source: XmlNode, width: number, height: number) => DocumentBlockPosition | undefined;
type Warn = (message: string) => void;
/** Maps the child coordinates (EMU) of a drawing to canvas pixels. */
type Space = { scaleX: number; scaleY: number; originX: number; originY: number };
type Target = { id: string; preset: string; tagged: boolean; adjusted: boolean };
const toCanvas = ({ scaleX, scaleY, originX, originY }: Space, x: number, y: number) => ({ x: (x - originX) * scaleX / 9525, y: (y - originY) * scaleY / 9525 });
const CONNECTOR_PRESETS = ["line", "straightConnector1", "bentConnector2", "bentConnector3", "bentConnector4", "bentConnector5"];
/** Room around a line of its own for its width and arrowheads. */
const LINE_MARGIN = 8;

/** Lines are connectors also where a producer writes them as ordinary shapes. */
export function isDocxConnector(shape: XmlNode): boolean {
  return !!child(shape, "cNvCnPr") || CONNECTOR_PRESETS.includes(attr(child(child(shape, "spPr"), "prstGeom"), "prst") ?? "");
}

function readConnector(source: XmlNode, id: string, space: Space, targets: ReadonlyMap<string, Target>, warn: Warn, theme: ReadonlyMap<string, string>): DocumentCanvasConnector | undefined {
  const { scaleX, scaleY } = space, connection = child(source, "cNvCnPr");
  const props = child(source, "spPr"), xfrm = child(props, "xfrm"), off = child(xfrm, "off"), ext = child(xfrm, "ext"), p = toCanvas(space, Number(attr(off, "x") ?? 0), Number(attr(off, "y") ?? 0));
  const box = { ...p, width: Number(attr(ext, "cx")) * scaleX / 9525, height: Number(attr(ext, "cy")) * scaleY / 9525, rotation: Number(attr(xfrm, "rot") ?? 0) / 60000, flipX: bool(attr(xfrm, "flipH")), flipY: bool(attr(xfrm, "flipV")) };
  if (![box.x, box.y, box.width, box.height, box.rotation].every(Number.isFinite) || box.width < 0 || box.height < 0 || box.width > 32768 || box.height > 32768) { warn("不正な寸法の接続線を省略しました"); return; }
  const geometry = child(props, "prstGeom"), preset = attr(geometry, "prst"), custom = readOfficeElbowConnectorEndpoints(child(props, "custGeom"));
  if (!custom && !CONNECTOR_PRESETS.includes(preset ?? "")) { warn("未対応の接続線の形状を省略しました"); return; }
  const routing = custom || preset?.startsWith("bentConnector") ? "elbow" : "straight";
  const bind = (end: "st" | "end", local: { x: number; y: number }): ConnectorEndpoint => {
    const localBox = { ...box, x: Number(attr(off, "x") ?? 0) / 9525, y: Number(attr(off, "y") ?? 0) / 9525, width: box.width / scaleX, height: box.height / scaleY };
    // DrawingML transforms a child first, then maps it through the group.
    // Scaling the child box before rotation is wrong for non-uniform groups.
    const transformed = connectorLocalToWorld({ x: local.x * localBox.width, y: local.y * localBox.height }, localBox);
    const point = toCanvas(space, transformed.x * 9525, transformed.y * 9525), binding = child(connection, `${end}Cxn`), target = targets.get(attr(binding, "id") ?? ""), site = Number(attr(binding, "idx"));
    const port: ConnectorPort | undefined = target && !target.adjusted ? target.tagged ? CONNECTOR_PORTS[site] : getOfficePresetConnectorPort(target.preset, site) : undefined;
    if (target && port) return { ...point, binding: { targetId: target.id, port } };
    if (binding) warn("対応できない接続先・接続点の関連を解除し、線端の位置を保持しました");
    return point;
  };
  const line = child(props, "ln"), solid = child(line, "solidFill") ?? child(child(source, "style"), "lnRef"), { value: stroke, adjusted } = readDocxColor(solid, theme);
  if (adjusted) warn("接続線の色の透明度・未対応の調整を省略しました");
  if (solid && !stroke) warn("解決できない接続線の色を既定色へ変換しました");
  const arrow = (end: "head" | "tail") => {
    const node = child(line, `${end}End`), value = attr(node, "type") ?? "none", kind = value === "arrow" ? "openArrow" : value;
    if (["w", "len"].some(key => attr(node, key) !== undefined && attr(node, key) !== "med")) warn("接続線の矢印の幅・長さを標準サイズへ変換しました");
    if (isConnectorArrowhead(kind)) return kind; warn("未対応の線端を装飾なしで読み込みました"); return "none";
  };
  if (child(line, "prstDash") && attr(child(line, "prstDash"), "val") !== "solid" || child(line, "custDash") || ["gradFill", "pattFill", "blipFill", "noFill"].some(key => child(line, key))) warn("接続線の特殊な書式は単色実線へ変換しました");
  if (attr(line, "cmpd") && attr(line, "cmpd") !== "sng" || attr(line, "cap") && attr(line, "cap") !== "flat" || child(line, "round") || child(line, "bevel")) warn("接続線の複合線・端・角の書式を標準形状へ変換しました");
  if (child(props, "effectDag") || child(props, "scene3d") || child(props, "sp3d") || child(props, "effectLst")?.children.length) warn("接続線の影・立体・視覚効果を省略しました");
  if (child(source, "txbx")) warn("接続線内のテキストは未対応のため省略しました");
  const strokeWidth = Number(attr(line, "w") ?? 19050) / 9525;
  if (!Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > 100) warn("接続線の線幅を既定値に変換しました");
  const start = bind("st", custom?.start ?? { x: 0, y: 0 }), end = bind("end", custom?.end ?? { x: 1, y: 1 });
  if (![start.x, start.y, end.x, end.y].every(value => Number.isFinite(value) && Math.abs(value) <= 1_000_000)) { warn("座標範囲を超える接続線を省略しました"); return; }
  const bends = routing === "elbow" && !custom ? readOfficeBentConnector(geometry, start, end, box.rotation) : undefined;
  if (routing === "elbow" && !custom && !bends) warn("Officeの折れ線コネクタは接続先に合わせて自動直交ルートを再計算しました");
  return { id, start, end, routing, ...(bends ? { bends } : {}), stroke: stroke ?? "#334155", strokeWidth: Number.isFinite(strokeWidth) && strokeWidth >= 0 && strokeWidth <= 100 ? strokeWidth : 2, startArrow: arrow("head"), endArrow: arrow("tail") };
}

/** A line drawn straight on the page becomes a canvas around this connector, at the place of the line. */
export function readDocxLine(source: XmlNode, warn: Warn, theme: ReadonlyMap<string, string>, place: Place): Node | undefined {
  const shape = descendants(source, "wsp")[0], transform = child(child(shape, "spPr"), "xfrm"), off = child(transform, "off"), ext = child(transform, "ext");
  const line = readConnector(shape, "canvas-connector-1", { scaleX: 1, scaleY: 1, originX: Number(attr(off, "x") ?? 0), originY: Number(attr(off, "y") ?? 0) }, new Map(), warn, theme);
  if (!line) return;
  const { bounds } = getDocumentCanvasConnectorRoute({}, line), margin = Math.max(LINE_MARGIN, line.strokeWidth!);
  const width = bounds.width + margin * 2, height = bounds.height + margin * 2, left = bounds.x - margin, top = bounds.y - margin;
  if (width > 16384 || height > 16384) { warn("寸法が不正または大きすぎる図形を省略しました"); return; }
  const placed = place(source, Number(attr(ext, "cx")) / 9525, Number(attr(ext, "cy")) / 9525);
  if (!placed && descendants(source, "anchor").length) warn("浮動配置の線は本文中の描画キャンバスとして読み込みました（重なり・回り込み・ページ上の位置は保持しません）");
  // The canvas is larger than the frame of the line, so it starts further up and to the left.
  const moved = (offset: number, pixels: number) => Math.max(-1200, Math.min(1200, Math.round((offset + pixels * 25.4 / 96) * 1000) / 1000));
  const position = placed && { horizontal: { ...placed.horizontal, offset: moved(placed.horizontal.offset, left) }, vertical: { ...placed.vertical, offset: moved(placed.vertical.offset, top) } };
  const shifted = (point: ConnectorEndpoint) => ({ ...point, x: point.x - left, y: point.y - top });
  return { type: "drawing_canvas", attrs: normalizeCanvasAttributes({ width, height, shapes: [], connectors: [{ ...line, start: shifted(line.start), end: shifted(line.end) }], position }) };
}

/** One Word drawing canvas or group is one editable document canvas; no private JSON payload is required. */
export function readDocxCanvas(source: XmlNode, warn: Warn, theme: ReadonlyMap<string, string>, place: Place): Node | undefined {
  // A drawing canvas measures its content in its own coordinates; a group scales them.
  const sheet = descendants(source, "wpc").find(item => children(item, "wsp").length), group = sheet ?? descendants(source, "wgp")[0]; if (!group) return;
  const transform = child(child(group, "grpSpPr"), "xfrm"), extent = descendants(source, "extent")[0] ?? child(transform, "ext"), childExtent = child(transform, "chExt") ?? extent, offset = child(transform, "chOff");
  const width = Number(attr(extent, "cx")) / 9525, height = Number(attr(extent, "cy")) / 9525, sx = width * 9525 / Number(attr(childExtent, "cx")), sy = height * 9525 / Number(attr(childExtent, "cy")), ox = Number(attr(offset, "x") ?? 0), oy = Number(attr(offset, "y") ?? 0);
  if (![width, height].every(value => Number.isFinite(value) && value >= 1 && value <= 16384) || ![sx, sy, ox, oy].every(Number.isFinite) || sx <= 0 || sy <= 0) { warn("寸法や座標系が不正な描画キャンバスを省略しました"); return; }
  const position = place(source, width, height), space: Space = { scaleX: sx, scaleY: sy, originX: ox, originY: oy };
  if (!position && descendants(source, "anchor").length) warn("浮動配置の描画キャンバスは本文中に配置しました（回り込み・ページ上の位置は保持しません）");
  if (Number(attr(transform, "rot") ?? 0) || bool(attr(transform, "flipH")) || bool(attr(transform, "flipV"))) warn("描画グループ全体の回転・反転は省略しました。各図形の回転・反転は保持します");
  if (child(sheet, "bg")?.children.some(item => localName(item.name) !== "noFill") || child(sheet, "whole")?.children.some(item => localName(item.name) === "ln" && !child(item, "noFill"))) warn("描画キャンバスの背景・枠線を標準の表示へ変更しました");
  const sources = children(group, "wsp"), shapes: DocumentCanvasShape[] = [], connectors: DocumentCanvasConnector[] = [], duplicateIds = new Set<string>(), targets = new Map<string, Target>();
  for (const item of group.children) if (!["cNvPr", "cNvGrpSpPr", "grpSpPr", "bg", "whole", "wsp", "extLst"].includes(localName(item.name))) warn("描画キャンバス内の入れ子グループ・画像・未対応要素を省略しました");
  if (sources.some((item, index) => isDocxConnector(item) && sources.slice(0, index).some(previous => !isDocxConnector(previous)))) warn("キャンバスの接続線は図形の背面に配置しました");
  for (const [index, source] of sources.entries()) {
    if (isDocxConnector(source)) continue;
    const imported = readDocxShape(source, warn, theme); if (!imported) continue;
    const attrs = imported.attrs!, props = child(source, "spPr"), xfrm = child(props, "xfrm"), off = child(xfrm, "off"), point = toCanvas(space, Number(attr(off, "x") ?? 0), Number(attr(off, "y") ?? 0));
    const id = `canvas-shape-${index + 1}`, shape = { ...attrs, id, ...point, width: Number(attrs.width) * sx, height: Number(attrs.height) * sy } as DocumentCanvasShape;
    if (![shape.x, shape.y, shape.width, shape.height].every(value => Number.isFinite(value)) || shape.width! < 1 || shape.height! < 1 || shape.width! > 16384 || shape.height! > 16384 || shape.x < -16384 || shape.y < -16384 || shape.x > 32768 || shape.y > 32768) { warn("キャンバスの座標範囲を超える図形を省略しました"); continue; }
    if (sx !== sy && shape.rotation) warn("縦横比の異なるグループ内の回転図形は近似した寸法で読み込みました");
    shapes.push(shape);
    const officeId = attr(child(source, "cNvPr"), "id");
    // The radius of roundRect and the rim of can leave their outer connection sites in place.
    if (officeId && !targets.has(officeId) && !duplicateIds.has(officeId)) targets.set(officeId, { id, preset: shape.preset, tagged: !!readOfficeConnectorShapeTag(child(props, "custGeom")), adjusted: !["roundRect", "can"].includes(shape.preset) && !!children(child(child(props, "prstGeom"), "avLst"), "gd").length });
    else if (officeId) { targets.delete(officeId); duplicateIds.add(officeId); warn("重複するOffice図形IDへの接続を解除しました"); }
  }
  for (const [index, source] of sources.entries()) {
    const line = isDocxConnector(source) && readConnector(source, `canvas-connector-${index + 1}`, space, targets, warn, theme);
    if (line) connectors.push(line);
  }
  const attrs = normalizeCanvasAttributes({ width, height, shapes, connectors, position });
  if (attrs.connectors.some(line => line.bends && !getDocumentCanvasConnectorRoute(attrs, line).bends)) warn("接続先の図形を横切る折れ線を、図形を避ける自動直交ルートへ変更しました");
  return { type: "drawing_canvas", attrs };
}
