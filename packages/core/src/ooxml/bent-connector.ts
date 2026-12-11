import type { ConnectorBend, ConnectorBends, ConnectorBox, ConnectorPoint } from "../connectors";
import { child, children, localName, type XmlNode } from "./xml";

const SCALE = 100000, MAX_ADJUSTMENT = 2147483647;
/** Farthest supported distance of a corner from both ends; the same limit as normalizeConnectorBends. */
const MAX_OFFSET = 1_000_000;
const finite = (point: ConnectorPoint) => Number.isFinite(point?.x) && Number.isFinite(point?.y);

/** Corners of an Office bent connector whose ends were already read through its frame.
 * Ratios do not depend on flips; a quarter turn makes the first segment vertical.
 * Returns undefined for tilted connectors and for anything but literal adjustments,
 * so that the caller can fall back to an automatic route and report it. */
export function readOfficeBentConnector(geometry: XmlNode | undefined, start: ConnectorPoint, end: ConnectorPoint, rotation = 0): ConnectorBends | undefined {
  const preset = geometry && localName(geometry.name) === "prstGeom" ? /^bentConnector([2-5])$/.exec(geometry.attributes.prst ?? "") : null;
  const turns = Math.round(rotation / 90);
  if (!preset || !finite(start) || !finite(end) || !(Math.abs(rotation - turns * 90) < 0.001)) return;
  const guides = children(child(geometry, "avLst"), "gd"), positions: ConnectorBend[] = [];
  const axis = turns % 2 ? "vertical" as const : "horizontal" as const;
  for (let index = 0; index < Number(preset[1]) - 2; index++) {
    const matches = guides.filter(node => node.attributes.name === `adj${index + 1}`);
    const value = matches.length ? /^val (-?\d+)$/.exec(matches[0].attributes.fmla ?? "") : ["", "50000"];
    if (!value || matches.length > 1) return;
    const share = Number(value[1]) / SCALE, ratio = Math.max(0, Math.min(1, share));
    const span = (axis === "horizontal") === (index % 2 === 0) ? end.x - start.x : end.y - start.y;
    const offset = Math.round((share - ratio) * span * 1000) / 1000;
    if (!(Math.abs(offset) <= MAX_OFFSET)) return;
    positions.push({ ratio, ...(offset ? { offset } : {}) });
  }
  return { axis, positions };
}

export type OfficeBentConnector = Readonly<{
  /** prstGeom element with its adjustments. */
  geometry: string;
  /** Frame before rotation, as DrawingML stores it. */
  box: ConnectorBox;
  rotation: 0 | 90 | 270;
  flipX: boolean;
  flipY: boolean;
}>;

/** Native Office connector drawing the same corners. The caller writes the frame, the line and its connections. */
export function createOfficeBentConnector(start: ConnectorPoint, end: ConnectorPoint, bends: ConnectorBends): OfficeBentConnector {
  if (!finite(start) || !finite(end)) throw new TypeError("Office bent connectors require finite ends");
  const horizontal = bends.axis === "horizontal", dx = end.x - start.x, dy = end.y - start.y;
  // Adjustments are shares of the frame. Level ends leave it without an extent, so Office widens it slightly too.
  const size = (span: number, crossing: number) => bends.positions.some((bend, index) => index % 2 === crossing && bend.offset)
    ? Math.max(1, Math.abs(span)) : Math.abs(span);
  const along = horizontal ? dx : dy, across = horizontal ? dy : dx;
  const width = size(along, 0), height = size(across, 1);
  const adjustments = bends.positions.map(({ ratio, offset = 0 }, index) => {
    const span = index % 2 ? across : along, extent = index % 2 ? height : width;
    const distance = (ratio * span + offset) * (span < 0 ? -1 : 1);
    const value = Math.round((extent ? distance / extent : ratio) * SCALE);
    return `<a:gd name="adj${index + 1}" fmla="val ${Math.max(-MAX_ADJUSTMENT, Math.min(MAX_ADJUSTMENT, value))}"/>`;
  }).join("");
  const geometry = `<a:prstGeom prst="bentConnector${bends.positions.length + 2}"><a:avLst>${adjustments}</a:avLst></a:prstGeom>`;
  if (horizontal) return { geometry, rotation: 0, flipX: dx < 0, flipY: dy < 0,
    box: { x: dx < 0 ? start.x - width : start.x, y: dy < 0 ? start.y - height : start.y, width, height } };
  // The preset always starts sideways, so a vertical start is a quarter turn about the centre of the frame.
  const centerX = start.x + (dx < 0 ? -height : height) / 2, centerY = start.y + (dy < 0 ? -width : width) / 2;
  const rotation = dx > 0 ? 270 : 90;
  return { geometry, rotation, flipX: rotation === 270 ? dy >= 0 : dy < 0, flipY: false,
    box: { x: centerX - width / 2, y: centerY - height / 2, width, height } };
}
