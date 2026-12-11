import { CONNECTOR_PORTS, getConnectorBounds, type ConnectorBinding, type ConnectorArrowhead } from "../core";
import { createOfficeConnectorGeometry, createOfficeBentConnector, createOfficeElbowConnectorGeometry } from "../ooxml";
import { getSlideConnectorOutline, getSlideLineEndpoints, getSlideLineRoute } from "../model/lines";
import type { SlideElement, SlideShapeElement } from "../model/types";
import { emu, fill, xml } from "./pptx-xml";

export function pptxConnectorTargetGeometry(element: SlideElement): string {
  return createOfficeConnectorGeometry(element.type === "shape" ? element.shape : element.type, getSlideConnectorOutline(element),
    element.type === "shape" && element.shape === "roundRect" ? { cornerRadiusRatio: element.cornerRadiusRatio ?? .12 } : undefined);
}
export function pptxLineArrowheads(element: SlideShapeElement): string {
  const marker = (kind: "headEnd" | "tailEnd", value: ConnectorArrowhead | undefined) =>
    `<a:${kind} type="${value === "openArrow" ? "arrow" : value ?? "none"}" w="med" len="med"/>`;
  return marker("headEnd", element.startArrow) + marker("tailEnd", element.endArrow);
}
export function pptxConnectorXml(element: SlideShapeElement, id: number, shapeIds: ReadonlyMap<string, number>, nonVisualProperties = "<p:nvPr/>", elements: readonly SlideElement[] = []): string {
  const { start, end } = getSlideLineEndpoints(element), route = element.routing === "elbow" ? getSlideLineRoute(element, elements) : undefined;
  // Fixed corners are native PowerPoint connectors; an automatic route is written as its current path.
  const bent = route?.bends && createOfficeBentConnector(start, end, route.bends), bounds = bent?.box ?? route?.bounds ?? getConnectorBounds(start, end);
  const connection = (tag: "stCxn" | "endCxn", binding: ConnectorBinding | undefined) => {
    if (!binding) return "";
    const targetId = shapeIds.get(binding.targetId);
    if (targetId === undefined) throw new Error("PowerPointの線の接続先を解決できません");
    return `<a:${tag} id="${targetId}" idx="${CONNECTOR_PORTS.indexOf(binding.port)}"/>`;
  };
  const locks = element.locked ? '<a:cxnSpLocks noMove="1" noResize="1" noRot="1"/>' : "";
  const flipX = bent ? bent.flipX : !route && end.x < start.x, flipY = bent ? bent.flipY : !route && end.y < start.y;
  const transform = `<a:xfrm${bent?.rotation ? ` rot="${bent.rotation * 60_000}"` : ""}${flipX ? ' flipH="1"' : ""}${flipY ? ' flipV="1"' : ""}><a:off x="${emu(bounds.x)}" y="${emu(bounds.y)}"/><a:ext cx="${emu(bounds.width)}" cy="${emu(bounds.height)}"/></a:xfrm>`;
  return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${xml(element.name)}"/><p:cNvCxnSpPr>${locks}${connection("stCxn", start.binding)}${connection("endCxn", end.binding)}</p:cNvCxnSpPr>${nonVisualProperties}</p:nvCxnSpPr><p:spPr>${transform}${bent ? bent.geometry : route ? createOfficeElbowConnectorGeometry(route.points, bounds) : '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>'}${fill(element.fill, element.opacity)}<a:ln w="${emu(element.strokeWidth)}">${fill(element.stroke, element.opacity)}<a:prstDash val="solid"/>${pptxLineArrowheads(element)}</a:ln></p:spPr></p:cxnSp>`;
}
