"use client";
import { resolveSlideAppearance } from "../model/index";

import { useState, type ReactNode } from "react";
import { Lock, Unlock, X } from "lucide-react";
import type { SlideCommand, SlideElement, SlideElementPatch } from "../model/types";
import type { SlideEditor } from "../state/use-slide-editor";
import { CONNECTOR_ARROWHEADS, type ConnectorArrowhead } from "../core";
import { getSlideLineEndpoints, isSlideLine } from "../model/lines";
import { SlideAnimations } from "./slide-animations";

function NumericField({ label, value, min, max, onCommit, disabled }: { label: string; value: number; min?: number; max?: number; disabled: boolean; onCommit(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { if (draft !== null && draft.trim()) { const parsed = Number(draft); if (Number.isFinite(parsed)) onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed))); } setDraft(null); };
  return <label className="lxp-field"><span>{label}</span><input type="number" value={draft ?? Number(value.toFixed(1))} min={min} max={max} disabled={disabled}
    onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setDraft(null); }} /></label>;
}

export function ColorField({ label, value, onChange, disabled, transparent = false }: { label: string; value: string; onChange(value: string): void; disabled: boolean; transparent?: boolean }) {
  return <div className="lxp-color-field"><label><span>{label}</span><input type="color" value={/^#[\da-f]{6}$/i.test(value) ? value : "#ffffff"}
    aria-label={label} disabled={disabled} onChange={event => onChange(event.target.value)} /></label>
    {transparent && <label className="lxp-checkbox-label"><input type="checkbox" checked={value === "transparent"} disabled={disabled} onChange={event => onChange(event.target.checked ? "transparent" : "#ffffff")} />塗りつぶしなし</label>}
  </div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="lxp-property-section"><h3>{title}</h3>{children}</section>;
}

function TextValue({ value, label, disabled, onCommit }: { value: string; label: string; disabled: boolean; onCommit(value: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className="lxp-field lxp-text-field"><span>{label}</span><textarea value={draft ?? value} disabled={disabled} rows={3}
    onChange={event => setDraft(event.target.value)} onBlur={() => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); }} /></label>;
}

export function SlideProperties({ editor, onClose }: { editor: SlideEditor; onClose(): void }) {
  const slide = editor.deck.slides.find(item => item.id === editor.selection.slideId);
  const elements = slide?.elements.filter(item => editor.selection.elementIds.includes(item.id)) ?? [];
  const first = elements[0];
  const disabled = !editor.editable;
  const update = (patch: SlideElementPatch, targets: SlideElement[] = elements) => {
    if (slide) void editor.execute(targets.map((element): SlideCommand => ({ type: "element.update", slideId: slide.id, elementId: element.id, patch })));
  };
  return <aside className="lxp-properties" aria-label="書式設定">
    <div className="lxp-properties-heading"><h2>{first ? "オブジェクトの書式" : "スライドの書式"}</h2><button type="button" aria-label="書式設定を閉じる" onClick={onClose}><X size={16} /></button></div>
    <div className="lxp-properties-body">
      {!slide ? <p className="lxp-muted">スライドを選択してください。</p> : !first ? <>
        <Section title="スライド"><label className="lxp-field"><span>名前</span><input key={`${slide.id}:${slide.name}`} defaultValue={slide.name} disabled={disabled}
          onBlur={event => {
            const name = event.target.value;
            if (name.trim() && name !== slide.name) void editor.execute({ type: "slide.update", slideId: slide.id, patch: { name } });
            event.target.value = slide.name;
          }} /></label>
          {editor.features.formatting && <ColorField label="背景の色" value={resolveSlideAppearance(editor.deck, slide).background} disabled={disabled} onChange={background => void editor.execute({ type: "slide.update", slideId: slide.id, patch: { background } })} />}
        </Section>
        <Section title="ページサイズ"><p className="lxp-muted">{Number(editor.deck.width.toFixed(1))} × {Number(editor.deck.height.toFixed(1))} px</p>
          {editor.features.formatting && <div className="lxp-preset-buttons">
            <button type="button" disabled={disabled} onClick={() => void editor.execute({ type: "deck.resize", width: 1280, height: 720 })}>ワイド 16:9</button>
            <button type="button" disabled={disabled} onClick={() => void editor.execute({ type: "deck.resize", width: 960, height: 720 })}>標準 4:3</button>
          </div>}
        </Section>
      </> : <>
        <p className="lxp-properties-selection">{elements.length > 1 ? `${elements.length} 個のオブジェクトを選択` : first.name}</p>
        {editor.features.formatting && <Section title="サイズと位置">
          <div className="lxp-property-grid">
            {isSlideLine(first) ? (["start", "end"] as const).flatMap(end => (["x", "y"] as const).map(axis => <NumericField key={`${first.id}:${end}:${axis}`} label={`${end === "start" ? "始点" : "終点"} ${axis.toUpperCase()}`} value={getSlideLineEndpoints(first)[end][axis]} disabled={disabled || first.locked} onCommit={value => {
              const point = getSlideLineEndpoints(first)[end];
              void editor.execute({ type: "line.update", slideId: slide.id, elementId: first.id, [end]: { x: point.x, y: point.y, [axis]: value } });
            }} />)) : (["x", "y", "width", "height", "rotation"] as const).map(key => <NumericField key={`${first.id}:${key}`} label={{ x: "横位置", y: "縦位置", width: "幅", height: "高さ", rotation: "回転 (°)" }[key]}
              value={first[key]} min={key === "width" || key === "height" ? 1 : undefined} disabled={disabled || first.locked} onCommit={value => update({ [key]: value })} />)}
          </div>
          <label className="lxp-field"><span>不透明度</span><input type="range" min={0} max={100} value={Math.round(first.opacity * 100)} disabled={disabled} aria-label="不透明度"
            onChange={event => update({ opacity: Number(event.target.value) / 100 })} /></label>
          <button type="button" className="lxp-property-button" disabled={disabled} aria-pressed={first.locked} onClick={() => update({ locked: !first.locked })}>
            {first.locked ? <Lock size={14} /> : <Unlock size={14} />}{first.locked ? "ロックを解除" : "位置をロック"}</button>
        </Section>}
        {isSlideLine(first) && editor.features.formatting && <Section title="線">
          <label className="lxp-field"><span>経路</span><select aria-label="線の経路" value={first.bends ? "fixed" : first.routing ?? "straight"} disabled={disabled || first.locked} onChange={event => {
            const routing = event.target.value;
            if (slide && (routing === "straight" || routing === "elbow")) void editor.execute(elements.filter(isSlideLine).map(element => ({ type: "line.update", slideId: slide.id, elementId: element.id, routing, ...(element.bends ? { bends: null } : {}) })));
          }}><option value="straight">直線</option><option value="elbow">自動の折れ線</option>{first.bends && <option value="fixed">折れ線（折れ位置を保持）</option>}</select></label>
          {(["startArrow", "endArrow"] as const).map(key => <label className="lxp-field" key={key}><span>{key === "startArrow" ? "始点の矢印" : "終点の矢印"}</span><select aria-label={key === "startArrow" ? "始点の矢印" : "終点の矢印"} value={first[key] ?? "none"} disabled={disabled || first.locked} onChange={event => { if (slide) void editor.execute(elements.filter(isSlideLine).map(element => ({ type: "line.update", slideId: slide.id, elementId: element.id, [key]: event.target.value as ConnectorArrowhead }))); }}>{CONNECTOR_ARROWHEADS.map(value => <option key={value} value={value}>{{ none: "なし", triangle: "三角", openArrow: "開いた矢印", diamond: "ひし形", oval: "丸", stealth: "ステルス" }[value]}</option>)}</select></label>)}
          <ColorField label="線の色" value={first.stroke} disabled={disabled || first.locked} onChange={stroke => update({ stroke }, elements.filter(isSlideLine))} />
          <NumericField label="線の太さ" value={first.strokeWidth} min={0} max={100} disabled={disabled || first.locked} onCommit={strokeWidth => update({ strokeWidth }, elements.filter(isSlideLine))} />
          <p className="lxp-muted">始点・終点を図形の接続点へドラッグすると追従します。自動の折れ線は接続先を避けて直角に曲がります。離して動かすと接続を解除します。</p>
        </Section>}
        {first.type !== "image" && !isSlideLine(first) && <>
          {first.type === "shape" && first.shape === "roundRect" && editor.features.formatting && <Section title="図形">
            <NumericField key={`${first.id}:cornerRadiusRatio`} label="角の丸み（%）" value={(first.cornerRadiusRatio ?? .12) * 200} min={0} max={100}
              disabled={disabled || elements.some(item => item.type === "shape" && item.shape === "roundRect" && item.locked)}
              onCommit={value => update({ cornerRadiusRatio: value / 200 }, elements.filter(item => item.type === "shape" && item.shape === "roundRect"))} />
          </Section>}
          {editor.features.text && <Section title="テキスト"><TextValue key={first.id} label="内容" value={first.text} disabled={disabled || first.locked}
            onCommit={text => update({ text }, elements.filter(item => item.type !== "image"))} /></Section>}
          {editor.features.formatting && <Section title="文字と塗りつぶし">
            <NumericField label="文字サイズ" value={first.fontSize} min={1} max={400} disabled={disabled} onCommit={fontSize => update({ fontSize }, elements.filter(item => item.type !== "image"))} />
            <ColorField label="文字の色" value={first.type === "text" ? first.color : first.textColor} disabled={disabled}
              onChange={color => { if (slide) void editor.execute(elements.filter(item => item.type !== "image").map((element): SlideCommand => ({ type: "element.update", slideId: slide.id, elementId: element.id, patch: element.type === "text" ? { color } : { textColor: color } }))); }} />
            <ColorField label="塗りつぶし" value={first.fill} disabled={disabled} transparent onChange={fill => update({ fill }, elements.filter(item => item.type !== "image"))} />
            {first.type === "shape" && <><ColorField label="枠線の色" value={first.stroke} disabled={disabled} transparent onChange={stroke => update({ stroke }, elements.filter(item => item.type === "shape"))} />
              <NumericField label="枠線の太さ" value={first.strokeWidth} min={0} max={32} disabled={disabled} onCommit={strokeWidth => update({ strokeWidth }, elements.filter(item => item.type === "shape"))} /></>}
          </Section>}
        </>}
        {first.type === "image" && <Section title="画像"><TextValue key={first.id} label="代替テキスト" value={first.alt} disabled={disabled} onCommit={alt => update({ alt }, elements.filter(item => item.type === "image"))} />
          <p className="lxp-muted">角をドラッグすると縦横比を保ってサイズを変更できます。</p></Section>}
      </>}
      <SlideAnimations editor={editor} />
    </div>
  </aside>;
}
