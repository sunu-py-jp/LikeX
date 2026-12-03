import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
const demos = {
  mobile: lazy(() => import("./mobile-demo")),
  texteditor: lazy(() => import("./texteditor-demo")),
  "texteditor/large": lazy(() => import("./texteditor-large-demo")),
  "external-search": lazy(() => import("./external-search-demo")),
  thumbnails: lazy(() => import("./thumbnails-demo")),
  explorer: lazy(() => import("./explorer-demo")),
  "explorer/search": lazy(() => import("./explorer-search-demo")),
  "explorer/lazy-loading": lazy(() => import("./explorer-lazy-loading-demo")),
  "explorer/picker": lazy(() => import("./explorer-picker-demo")),
  "explorer/host-extensions": lazy(() => import("./explorer-host-demo")),
  "explorer-preview": lazy(() => import("./explorer-preview-demo")),
  spreadsheet: lazy(() => import("./spreadsheet-demo")),
  "spreadsheet/search": lazy(() => import("./spreadsheet-search-demo")),
  "spreadsheet/ribbon": lazy(() => import("./spreadsheet-ribbon-demo")),
  "spreadsheet/rendering": lazy(() => import("./spreadsheet-rendering-demo")),
  "spreadsheet/print": lazy(() => import("./spreadsheet-print-demo")),
  "spreadsheet/ai": lazy(() => import("./spreadsheet-ai-demo")),
  slide: lazy(() => import("./slide-demo")),
  "slide/pdf": lazy(() => import("./slide-pdf-demo")),
  "slide/ribbon": lazy(() => import("./office-ribbon-demo").then(module => ({ default: module.SlideRibbonDemo }))),
  "slide/ai": lazy(() => import("./slide-ai-demo")),
  document: lazy(() => import("./document-demo")),
  "document/ribbon": lazy(() => import("./office-ribbon-demo").then(module => ({ default: module.DocumentRibbonDemo }))),
  board: lazy(() => import("./board-demo")),
  diagram: lazy(() => import("./diagram-demo")),
  calendar: lazy(() => import("./calendar-demo")),
  whiteboard: lazy(() => import("./whiteboard-demo")),
  aichat: lazy(() => import("./aichat-demo")),
  chat: lazy(() => import("./chat-demo")),
  dataview: lazy(() => import("./dataview-demo")),
  form: lazy(() => import("./form-demo")),
};
const pathname = window.location.pathname.replace(/^\/+|\/+$/g, ""), key = pathname === "slides" ? "slide" : pathname === "like-slide/ai" || pathname === "slides/ai" ? "slide/ai" : pathname;
const name = Object.hasOwn(demos, key) ? key as keyof typeof demos : "explorer";
const Demo = demos[name];
document.title = `LikeX — ${name}`;
const root = document.getElementById("root");
if (!root) throw new Error("Playgroundの表示先が見つかりません");
createRoot(root).render(<StrictMode><Suspense fallback={<p role="status">読み込み中…</p>}><Demo /></Suspense></StrictMode>);
