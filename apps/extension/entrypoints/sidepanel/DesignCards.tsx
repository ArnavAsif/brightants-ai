import React, { useState } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns3,
  Grid3x3,
  LayoutGrid,
  Move,
  RotateCcw,
  Rows3,
  Scaling,
  Shapes,
  Square,
  WandSparkles,
} from "lucide-react";
import type { EditOperation, ElementInspection } from "@webmorph/shared-schema";
import { WmButton } from "@webmorph/ui";
import { Card } from "./Card.js";
import { ChoiceRow, SliderField } from "./controls.js";
import { DownloadButton } from "./DownloadButton.js";
import { FillField } from "./FillPicker.js";
import {
  alignCss,
  arrangeCss,
  borderWidthCss,
  filterCss,
  FILTERS,
  insideCss,
  readArrangement,
  readBorder,
  readFilter,
  readInside,
  readMove,
  readShadow,
  SHADOWS,
  shadowCss,
  toPx,
  widthCss,
  widthPercent,
  type Shadow,
  type ShadowKind,
  type Styles,
} from "./looks.js";

export interface DesignCardProps {
  sel: ElementInspection;
  /** Changes with every edit, undo and redo. */
  revision: string;
  setStyles: (properties: Styles) => Promise<void>;
  /** Shows styles while something is being dragged, without saving them. */
  tryStyles: (properties: Styles) => void;
  applyOps: (operations: EditOperation[], label: string) => Promise<unknown>;
}

const BORDER_STYLES = [
  { id: "none", label: "None" },
  { id: "solid", label: "Line" },
  { id: "dashed", label: "Dashed" },
  { id: "dotted", label: "Dotted" },
] as const;

export function BorderCard({ sel, revision, setStyles, tryStyles }: DesignCardProps): React.JSX.Element {
  const styles = sel.computedStyles;
  const border = readBorder(styles);
  const hasLine = border.width > 0 && border.style !== "none";
  const radius = styles["border-radius"] ?? "";
  const { width, height } = sel.boundingBox;
  const radiusPx = /^[\d.]+%/.test(radius) ? (toPx(radius) / 100) * Math.min(width, height) : toPx(radius);
  const widthStyles = (px: number) => ({ "border-width": borderWidthCss(styles, px) });

  return (
    <Card title="Border" Icon={Square} tone="violet" defaultOpen>
      <ChoiceRow
        label="Border line"
        value={(hasLine ? border.style : "none") as (typeof BORDER_STYLES)[number]["id"]}
        options={BORDER_STYLES}
        onPick={(style) =>
          void setStyles(
            style === "none"
              ? { "border-style": "none" }
              : { "border-style": style, ...(hasLine ? {} : { "border-width": "2px" }) },
          )
        }
      />
      {hasLine && (
        <>
          <SliderField
            label="Thickness"
            value={Math.round(border.width)}
            min={1}
            max={20}
            unit="px"
            onTry={(px) => tryStyles(widthStyles(px))}
            onCommit={(px) => setStyles(widthStyles(px))}
          />
          <FillField
            key={sel.editorId}
            label="Border color"
            kind="color"
            prop="border-color"
            styles={{ "border-color": border.color }}
            revision={revision}
            onTry={tryStyles}
            onCommit={(properties) => void setStyles(properties)}
          />
        </>
      )}
      <SliderField
        label="Rounded corners"
        value={Math.round(radiusPx)}
        unit="px"
        onTry={(px) => tryStyles({ "border-radius": `${px}px` })}
        onCommit={(px) => setStyles({ "border-radius": `${px}px` })}
      />
    </Card>
  );
}

const SHADOW_CHOICES = [
  { id: "none", label: "None" },
  ...(Object.keys(SHADOWS) as ShadowKind[]).map((id) => ({ id, label: SHADOWS[id].label })),
];

export function EffectsCard({ sel, revision, setStyles, tryStyles }: DesignCardProps): React.JSX.Element {
  const shadow = readShadow(sel.computedStyles["box-shadow"] ?? "");
  const filter = sel.computedStyles["filter"] ?? "none";
  const own = shadow !== "custom" ? shadow : null;
  const withShadow = (next: Partial<Shadow>) => ({ "box-shadow": shadowCss({ ...own!, ...next }) });

  return (
    <Card title="Effects" Icon={WandSparkles} tone="orange" defaultOpen>
      <ChoiceRow
        label="Shadow"
        value={shadow === "custom" ? null : (own?.kind ?? "none")}
        options={SHADOW_CHOICES}
        onPick={(id) => {
          if (id === "none") return void setStyles({ "box-shadow": "none" });
          const kind = id as ShadowKind;
          void setStyles({
            "box-shadow": shadowCss({ kind, strength: own?.strength ?? 40, color: SHADOWS[kind].color }),
          });
        }}
      />
      {shadow === "custom" && (
        <p className="wm-muted">This element has a shadow of its own. Picking one here takes its place.</p>
      )}
      {own && (
        <>
          <SliderField
            label="Shadow intensity"
            value={own.strength}
            min={1}
            onTry={(strength) => tryStyles(withShadow({ strength: Math.min(100, strength) }))}
            onCommit={(strength) => setStyles(withShadow({ strength: Math.min(100, strength) }))}
          />
          <FillField
            key={sel.editorId}
            label="Shadow color"
            kind="color"
            prop="color"
            styles={{ color: own.color }}
            revision={revision}
            onTry={({ color }) => tryStyles(withShadow({ color }))}
            onCommit={({ color }) => void setStyles(withShadow({ color }))}
          />
        </>
      )}
      {FILTERS.map((entry) => (
        <SliderField
          key={entry.name}
          label={entry.label}
          value={readFilter(filter, entry)}
          max={entry.max}
          onTry={(value) => tryStyles({ filter: filterCss(filter, entry, value) })}
          onCommit={(value) => setStyles({ filter: filterCss(filter, entry, value) })}
        />
      ))}
    </Card>
  );
}

const ALIGN_X = [
  { id: "start", label: "Left", Icon: AlignStartVertical },
  { id: "center", label: "Center", Icon: AlignCenterVertical },
  { id: "end", label: "Right", Icon: AlignEndVertical },
] as const;
const ALIGN_Y = [
  { id: "start", label: "Top", Icon: AlignStartHorizontal },
  { id: "center", label: "Middle", Icon: AlignCenterHorizontal },
  { id: "end", label: "Bottom", Icon: AlignEndHorizontal },
] as const;
const MOVES = [
  { label: "Move left", Icon: ArrowLeft, x: -1, y: 0 },
  { label: "Move up", Icon: ArrowUp, x: 0, y: -1 },
  { label: "Move down", Icon: ArrowDown, x: 0, y: 1 },
  { label: "Move right", Icon: ArrowRight, x: 1, y: 0 },
];
const STEPS = [
  { id: "1", label: "1 px" },
  { id: "10", label: "10 px" },
  { id: "50", label: "50 px" },
] as const;

export function PlaceCard({ sel, setStyles, applyOps }: DesignCardProps): React.JSX.Element {
  const [step, setStep] = useState<(typeof STEPS)[number]["id"]>("10");
  const { alignX, alignY, isFlexChild, isGridChild, position, parentIsRow, previousId, nextId } = sel.layoutContext;
  const moved = readMove(sel.computedStyles["translate"]);
  // Elsewhere the height of the space simply follows what is in it
  const canAlignY = isFlexChild || isGridChild || position === "absolute" || position === "fixed";
  const pressed = (align: typeof alignX) => (align === "fill" ? null : align);
  const sideways = parentIsRow || isGridChild;
  const swap = (destination: string, side: "before" | "after") =>
    void applyOps([{ type: "moveElement", target: "selected-element", destination, position: side }], "Change order");

  return (
    <Card title="Move" Icon={Move} tone="blue" defaultOpen>
      <ChoiceRow
        label="Place on the page"
        value={pressed(alignX)}
        options={ALIGN_X}
        disabled={alignX === "fill"}
        onPick={(to) => void setStyles(alignCss(sel, "x", to))}
      />
      {alignX === "fill" && (
        <p className="wm-muted">It fills the whole width, so there is no room to move. Make it narrower under Size first.</p>
      )}
      {canAlignY && alignY !== "fill" && (
        <ChoiceRow
          label="Height on the page"
          value={pressed(alignY)}
          options={ALIGN_Y}
          onPick={(to) => void setStyles(alignCss(sel, "y", to))}
        />
      )}
      <div className="space-y-1">
        <span className="wm-label">Move a little</span>
        <div className="flex items-center gap-1.5">
          {MOVES.map(({ label, Icon, x, y }) => (
            <button
              key={label}
              type="button"
              className="wm-iconbtn h-8! w-8! rounded-[10px]!"
              title={label}
              aria-label={label}
              onClick={() =>
                void setStyles({ translate: `${moved.x + x * Number(step)}px ${moved.y + y * Number(step)}px` })
              }
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
          <select
            aria-label="How far to move"
            value={step}
            onChange={(e) => setStep(e.target.value as typeof step)}
            className="wm-input flex-1"
          >
            {STEPS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          {(moved.x !== 0 || moved.y !== 0) && (
            <button
              type="button"
              className="wm-action"
              title="Back to its own place"
              aria-label="Back to its own place"
              onClick={() => void setStyles({ translate: "none" })}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      {(previousId || nextId) && (
        <div className="space-y-1">
          <span className="wm-label">Change places with its neighbour</span>
          <div className="flex gap-1.5">
            <WmButton size="xs" className="flex-1" disabled={!previousId} onClick={() => swap(previousId!, "before")}>
              {sideways ? <ArrowLeft className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />} Earlier
            </WmButton>
            <WmButton size="xs" className="flex-1" disabled={!nextId} onClick={() => swap(nextId!, "after")}>
              Later {sideways ? <ArrowRight className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
            </WmButton>
          </div>
        </div>
      )}
    </Card>
  );
}

const WIDTHS = [
  { id: "fit", label: "Fit content" },
  { id: "50", label: "Half" },
  { id: "100", label: "Full" },
] as const;

export function SizeCard({ sel, setStyles, tryStyles }: DesignCardProps): React.JSX.Element {
  const percent = widthPercent(sel);
  const height = Math.round(sel.boundingBox.height);
  return (
    <Card title="Size" Icon={Scaling} tone="cyan" defaultOpen>
      <SliderField
        label="Width"
        value={percent}
        min={5}
        onTry={(value) => tryStyles(widthCss(sel, value))}
        onCommit={(value) => setStyles(widthCss(sel, Math.min(100, value)))}
      />
      <ChoiceRow
        label="Quick widths"
        value={percent === 100 ? "100" : percent === 50 ? "50" : null}
        options={WIDTHS}
        onPick={(id) => void setStyles(widthCss(sel, id === "fit" ? "fit" : Number(id)))}
      />
      <SliderField
        label="Height"
        value={height}
        min={1}
        max={800}
        unit="px"
        onTry={(px) => tryStyles({ height: `${px}px` })}
        onCommit={(px) => setStyles({ height: `${px}px`, "box-sizing": "border-box" })}
      />
      <WmButton size="xs" onClick={() => void setStyles({ height: "auto", "min-height": "0px" })}>
        Height follows the content
      </WmButton>
    </Card>
  );
}

const ARRANGEMENTS = [
  { id: "column", label: "Stacked", Icon: Rows3 },
  { id: "row", label: "Side by side", Icon: Columns3 },
  { id: "grid", label: "Grid", Icon: Grid3x3 },
] as const;

export function ArrangeCard({ sel, setStyles, tryStyles }: DesignCardProps): React.JSX.Element {
  const styles = sel.computedStyles;
  const now = readArrangement(styles);
  const gap = Math.round(toPx(styles["gap"]));
  const columns = now === "grid" ? (styles["grid-template-columns"] ?? "").split(" ").length : 2;
  const base = now === "normal" ? arrangeCss("column") : {};
  const isRow = now === "row";

  return (
    <Card title="What is inside" Icon={LayoutGrid} tone="violet" defaultOpen>
      <ChoiceRow
        label="Arrange"
        value={now === "normal" ? "column" : now}
        options={ARRANGEMENTS}
        onPick={(to) => {
          const spread = to === "grid" ? Math.min(3, Math.max(1, sel.childCount)) : undefined;
          void setStyles({ ...arrangeCss(to, spread), ...(gap === 0 && to !== "column" ? { gap: "16px" } : {}) });
        }}
      />
      {now === "grid" ? (
        <SliderField
          label="Columns"
          value={columns}
          min={1}
          max={8}
          unit=""
          onTry={(count) => tryStyles(arrangeCss("grid", Math.round(count)))}
          onCommit={(count) => setStyles(arrangeCss("grid", Math.round(count)))}
        />
      ) : (
        <>
          <ChoiceRow
            label="Left to right"
            value={readInside(styles, now, "x")}
            options={[
              { id: "start", label: "Left" },
              { id: "center", label: "Center" },
              { id: "end", label: "Right" },
              isRow ? { id: "between", label: "Spread" } : { id: "stretch", label: "Fill" },
            ]}
            onPick={(to) => void setStyles(insideCss(now, "x", to))}
          />
          <ChoiceRow
            label="Top to bottom"
            value={readInside(styles, now, "y")}
            options={[
              { id: "start", label: "Top" },
              { id: "center", label: "Middle" },
              { id: "end", label: "Bottom" },
              isRow ? { id: "stretch", label: "Fill" } : { id: "between", label: "Spread" },
            ]}
            onPick={(to) => void setStyles(insideCss(now, "y", to))}
          />
        </>
      )}
      <SliderField
        label="Space between"
        value={gap}
        unit="px"
        onTry={(px) => tryStyles({ ...base, gap: `${px}px` })}
        onCommit={(px) => setStyles({ ...base, gap: `${px}px` })}
      />
    </Card>
  );
}

/** Colors, line and size of an SVG. Each color is changed on every shape that uses it. */
export function IconCard({
  sel,
  revision,
  setStyles,
  tryStyles,
  applyOps,
  onSelect,
}: DesignCardProps & { onSelect: (editorId: string) => void }): React.JSX.Element {
  const whole = sel.breadcrumbs.find(({ tagName }) => tagName === "svg");
  const lines = sel.paints.flatMap(({ uses }) => uses.filter(({ prop }) => prop === "stroke"));
  const { width, height } = sel.boundingBox;
  const sizeStyles = (px: number) => ({
    width: `${px}px`,
    height: `${Math.round((px * height) / (width || 1))}px`,
    "max-width": "none",
  });
  const setOn = (uses: ElementInspection["paints"][number]["uses"], css: string, label: string, only?: string) =>
    applyOps(
      uses.map(({ editorId, prop }) => ({
        type: "setStyle",
        target: editorId,
        properties: { [only ?? prop]: css },
        important: false,
      })),
      label,
    );

  return (
    <Card title="Icon" Icon={Shapes} tone="pink" defaultOpen>
      {whole && whole.editorId !== sel.editorId && (
        <div className="flex items-center justify-between gap-2">
          <p className="wm-muted">This is one part of an icon.</p>
          <WmButton size="xs" variant="primary" className="shrink-0" onClick={() => onSelect(whole.editorId)}>
            Select the whole icon
          </WmButton>
        </div>
      )}
      {sel.paints.map(({ color, uses }, i) => (
        <FillField
          // The color itself changes with every edit, and would close the picker as a key
          key={`${sel.editorId}-${i}`}
          label={sel.paints.length > 1 ? `Color ${i + 1}` : "Color"}
          kind="color"
          prop="color"
          styles={{ color }}
          revision={revision}
          onCommit={({ color: css }) => void setOn(uses, css!, `Icon color: ${css}`)}
        />
      ))}
      {sel.paints.length === 0 && <p className="wm-muted">This drawing has no plain color to change.</p>}
      {lines.length > 0 && (
        <SliderField
          label="Line thickness"
          value={sel.paints.find(({ lineWidth }) => lineWidth !== undefined)?.lineWidth ?? 1}
          min={0.5}
          max={10}
          step={0.5}
          unit=""
          onCommit={(value) => setOn(lines, String(value), `Line thickness: ${value}`, "stroke-width")}
        />
      )}
      {sel.tagName === "svg" && (
        <SliderField
          label="Icon size"
          value={Math.round(width)}
          min={8}
          max={200}
          unit="px"
          onTry={(px) => tryStyles(sizeStyles(px))}
          onCommit={(px) => setStyles(sizeStyles(px))}
        />
      )}
      <DownloadButton key={whole?.editorId} label="Download as SVG" />
    </Card>
  );
}
