"use client";

import { LineMarker } from "./line-marker";
import { memo, useId } from "react";
import { getOfficeShapeGeometry, getOfficeShapePathFill } from "../../model/core-office-shapes";
import type { SpreadsheetShapeDrawing } from "../../model/types";
import { getShapeDefinition, roundedRectangleRadius, shapeBodyFrame } from "../../model/shapes";

/** The insertion gallery and sheet use identical geometry, with unscaled outline widths. */
export const Shape = memo(function Shape({ drawing }: { drawing: SpreadsheetShapeDrawing }) {
  const marker = useId().replace(/:/g, "");
  const stroke = drawing.strokeWidth;
  const startArrow = drawing.startArrow ?? "none", endArrow = drawing.endArrow ?? (drawing.shape === "arrow" ? "triangle" : "none");
  const geometry = getShapeDefinition(drawing.shape).geometry;
  const frame = shapeBodyFrame(drawing.shape, drawing.width, drawing.height, stroke);
  const paint = { fill: drawing.fill, stroke: drawing.stroke, strokeWidth: stroke, strokeLinejoin: "round" as const };
  return <svg className="lxs-shape" width="100%" height="100%" viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden="true" overflow="visible"
    style={{ transform: `scale(${drawing.flipX ? -1 : 1}, ${drawing.flipY ? -1 : 1})`, transformOrigin: "center" }}>
    {geometry.type === "line" && <defs><LineMarker id={`${marker}-start`} kind={startArrow} color={drawing.stroke} /><LineMarker id={`${marker}-end`} kind={endArrow} color={drawing.stroke} /></defs>}
    {geometry.type === "rectangle" && <rect {...frame} rx={geometry.rounded ? roundedRectangleRadius(drawing) : undefined} {...paint} />}
    {geometry.type === "office" && <g transform={`translate(${frame.x} ${frame.y})`}>
      {getOfficeShapeGeometry(geometry.preset, frame.width, frame.height).paths.map((path, index) => <path key={index}
        d={path.d} {...paint} fill={getOfficeShapePathFill(path, drawing.fill)} stroke={path.stroke === false ? "none" : drawing.stroke} />)}
    </g>}
    {geometry.type === "ellipse" && <ellipse cx={drawing.width / 2} cy={drawing.height / 2} rx={frame.width / 2} ry={frame.height / 2} {...paint} />}
    {geometry.type === "polygon" && <polygon points={geometry.points.map(([x, y]) => `${frame.x + frame.width * x},${frame.y + frame.height * y}`).join(" ")} {...paint} />}
    {geometry.type === "line" && <line x1={Math.max(stroke, 4)} y1={Math.max(stroke, 4)}
      x2={Math.max(stroke, drawing.width - (geometry.arrow ? stroke * 7 : stroke))}
      y2={Math.max(stroke, drawing.height - (geometry.arrow ? stroke * 7 : stroke))}
      stroke={drawing.stroke} strokeWidth={stroke} markerStart={startArrow !== "none" ? `url(#${marker}-start)` : undefined} markerEnd={endArrow !== "none" ? `url(#${marker}-end)` : undefined} />}
  </svg>;
});
