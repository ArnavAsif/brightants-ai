import type { PatchTransaction } from "@webmorph/shared-schema";
import { camelToKebab, normalizeColorToHex } from "@webmorph/utils";
import type { PatchEngine } from "./index.js";

export interface ChangeItem {
  label: string;
  before?: string;
  after?: string;
  /** Used instead of values that would mean little to a client, such as a shadow definition. */
  note?: string;
}

export interface ElementChange {
  /** Pass to `findChanged` to get the element in whichever state the page is in. */
  ref: { id?: string; selector?: string };
  name: string;
  items: ChangeItem[];
}

interface Touched {
  ref: ElementChange["ref"];
  props: Set<string>;
  attrs: Set<string>;
  text: boolean;
  image: boolean;
  moved: boolean;
  added: boolean;
  removed: boolean;
  /** Phone-only styles, animations and behaviours: the last one set wins. */
  extras: Map<string, ChangeItem>;
}

/** Their values are long or computed into something unreadable, so only added/updated/removed is told. */
const WORDY =
  /^(box-shadow|text-shadow|filter|backdrop-filter|background-image|transform|transition|animation|grid-template|mask|clip-path)/;
/** Computed styles of these are frozen during a capture or resolved to pixels. */
const INLINE_ONLY = /^(transform|transition|animation|grid-template)/;
const EMPTY = new Set(["", "none", "normal", "auto"]);

const ATTRIBUTE_LABELS: Record<string, string> = {
  href: "Link",
  alt: "Image description",
  title: "Tooltip",
  placeholder: "Placeholder text",
};
const TAG_NAMES: Record<string, string> = {
  p: "Text",
  span: "Text",
  a: "Link",
  button: "Button",
  img: "Image",
  picture: "Image",
  svg: "Icon",
  li: "List item",
  ul: "List",
  ol: "List",
  nav: "Menu",
  header: "Header",
  footer: "Footer",
  section: "Section",
  form: "Form",
  input: "Input",
  label: "Label",
  video: "Video",
  body: "Whole page",
};

function sentence(words: string): string {
  const text = words.replaceAll("-", " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function nameElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const kind = /^h[1-6]$/.test(tag) ? "Heading" : (TAG_NAMES[tag] ?? "Block");
  if (tag === "body") return kind;
  const isContainer = ["Block", "Section", "Header", "Footer", "Menu", "List", "Form"].includes(kind);
  const text = isContainer ? el.querySelector("h1, h2, h3, h4")?.textContent : el.textContent;
  const label = clip(text || el.getAttribute("alt") || "", 40);
  return label ? `${kind} “${label}”` : kind;
}

function readable(prop: string, value: string): string {
  if (value === "transparent" || /^rgba\(.*,\s*0\)$/.test(value)) return "none";
  if (/^rgb\([^()]*\)$/.test(value)) return normalizeColorToHex(value) ?? value;
  if (prop === "font-family") return value.split(",")[0]!.replace(/["']/g, "").trim();
  return clip(
    value
      .replace(/rgb\([^()]*\)/g, (rgb) => normalizeColorToHex(rgb) ?? rgb)
      .replace(/-?\d+\.\d+/g, (n) => String(Number(Number(n).toFixed(2)))),
    80,
  );
}

/** One row per thing a person would call one change: four paddings are "Padding", a background is its colour and image. */
function reportedProps(props: Set<string>): string[] {
  const out = new Set<string>();
  for (const prop of props) {
    const side = /^(padding|margin)-(top|right|bottom|left)$/.exec(prop);
    if (side) {
      const sides = [...props].filter((p) => p.startsWith(`${side[1]}-`));
      out.add(sides.length > 1 || props.has(side[1]!) ? side[1]! : prop);
    } else if (prop === "background") {
      out.add("background-color").add("background-image");
    } else if (/^border-.*-radius$/.test(prop)) {
      out.add("border-radius");
    } else if (!/^background-(size|position|repeat)$/.test(prop) || !props.has("background-image")) {
      out.add(prop);
    }
  }
  return [...out];
}

function screenName(breakpoint: string): string {
  const [kind, width] = breakpoint.split("-");
  if (!width) return breakpoint === "global" ? "all screens" : "some screens";
  return `${{ mobile: "phone", tablet: "tablet", laptop: "laptop" }[kind!] ?? "desktop"} (${width}px)`;
}

function collectTouched(transactions: PatchTransaction[]): Touched[] {
  const all = new Map<string, Touched>();
  const touch = (id: string | undefined, selector: string | undefined): Touched => {
    const key = id ?? selector ?? "";
    let entry = all.get(key);
    if (!entry) {
      entry = {
        ref: { id, selector },
        props: new Set(),
        attrs: new Set(),
        text: false,
        image: false,
        moved: false,
        added: false,
        removed: false,
        extras: new Map(),
      };
      all.set(key, entry);
    }
    return entry;
  };

  for (const record of transactions.flatMap((tx) => tx.operations)) {
    if (record.status !== "applied") continue;
    const op = record.operation;
    const insertedId = record.proposedState?.editorId;
    if (typeof insertedId === "string") {
      touch(insertedId, undefined).added = true;
      continue;
    }
    const t = touch(record.resolvedEditorId, record.resolvedSelector);
    switch (op.type) {
      case "setText":
        t.text = true;
        break;
      case "setStyle":
        for (const prop of Object.keys(op.properties)) t.props.add(camelToKebab(prop.trim()));
        break;
      case "removeStyle":
        for (const prop of op.properties) t.props.add(camelToKebab(prop.trim()));
        break;
      case "setAttribute":
      case "removeAttribute":
        for (const name of Array.isArray(op.attributes) ? op.attributes : Object.keys(op.attributes)) {
          if (name === "src" || name === "srcset") t.image = true;
          else t.attrs.add(name);
        }
        break;
      case "replaceImage":
        t.image = true;
        if (op.alt !== undefined) t.attrs.add("alt");
        break;
      case "moveElement":
        t.moved = true;
        break;
      case "removeElement":
        if (op.softHide) t.props.add("display");
        else t.removed = true;
        break;
      case "addResponsiveRule":
        for (const [prop, value] of Object.entries(op.properties)) {
          const name = camelToKebab(prop.trim());
          t.extras.set(`${op.breakpoint}:${name}`, {
            label: `${sentence(name)} on ${screenName(op.breakpoint)}`,
            ...(WORDY.test(name) ? { note: "Updated" } : { after: readable(name, value) }),
          });
        }
        break;
      case "addAnimation":
        t.extras.set("animation", { label: "Animation", after: sentence(op.preset) });
        break;
      case "attachBundledBehavior":
        t.extras.set(op.behavior, { label: "Behaviour", after: sentence(op.behavior) });
        break;
    }
  }
  return [...all.values()];
}

/** One line of the history in plain words. */
export interface HistoryLine {
  title: string;
  /** The element, or how many there were. */
  where: string;
  /** Everything that was changed, per element. */
  details: Omit<ElementChange, "ref">[];
}

function describeOperation(op: PatchTransaction["operations"][number]["operation"]): ChangeItem[] {
  const styles = (properties: Record<string, string>, on = ""): ChangeItem[] => {
    const all = new Map(Object.entries(properties).map(([prop, value]) => [camelToKebab(prop.trim()), value.trim()]));
    return reportedProps(new Set(all.keys())).map((prop) => {
      const label = `${prop === "color" ? "Text color" : sentence(prop)}${on}`;
      const value = all.get(prop);
      if (value === undefined || WORDY.test(prop)) return { label, note: value === "none" ? "Removed" : "Updated" };
      return { label, after: readable(prop, value) };
    });
  };
  switch (op.type) {
    case "setText":
      return [{ label: "Text", after: clip(op.text, 160) || "empty" }];
    case "setStyle":
      return styles(op.properties);
    case "addResponsiveRule":
      return styles(op.properties, ` on ${screenName(op.breakpoint)}`);
    case "insertElement":
      return [{ label: `Added: ${sentence(op.elementType ?? op.tagName ?? "new element")}`, note: "Added" }];
    case "insertSection":
      return [{ label: `Added: ${sentence(op.sectionType)} section`, note: "Added" }];
    case "insertIcon":
      return [{ label: "Added: Icon", note: "Added" }];
    case "duplicateElement":
      return [{ label: "Copied", note: "Copied" }];
    case "removeElement":
      return op.softHide ? [{ label: "Hidden", note: "Hidden" }] : [{ label: "Deleted", note: "Deleted" }];
    case "moveElement":
      return [{ label: "Moved", note: "Moved" }];
    case "replaceImage":
      return [{ label: "Picture", note: "Replaced" }];
    case "setAttribute":
      return Object.entries(op.attributes).map(([name, value]) => describe(`attr:${name}`, "", value)).map(({ label, after }) =>
        after === undefined ? { label, note: "Updated" } : { label, after },
      );
    case "addAnimation":
      return [{ label: "Animation", after: sentence(op.preset) }];
    default:
      return [{ label: sentence(camelToKebab(op.type)), note: "Updated" }];
  }
}

export function describeTransaction(tx: PatchTransaction): HistoryLine {
  const byElement = new Map<string, HistoryLine["details"][number]>();
  for (const record of tx.operations) {
    if (record.status !== "applied") continue;
    const key = record.resolvedEditorId ?? record.operationId;
    const name = record.targetName ?? "";
    const isNew = record.operation.type.startsWith("insert") && name !== "" && name !== TAG_NAMES["body"];
    const entry = byElement.get(key) ?? { name: isNew ? `next to ${name}` : name, items: [] };
    entry.items.push(...describeOperation(record.operation));
    byElement.set(key, entry);
  }
  const details = [...byElement.values()];
  const items = details.flatMap((entry) => entry.items);
  const [first, second] = items;
  let title = tx.label;
  if (tx.source === "manual" && first) {
    title = second ? `${first.label} and ${items.length === 2 ? second.label.toLowerCase() : `${items.length - 1} more`}` : first.label;
  }
  return { title, where: details.length === 1 ? details[0]!.name : `${details.length} elements`, details };
}

/** The element in the page's current state. An undo can rebuild children, hence the selector fallback. */
export function findChanged(engine: PatchEngine, ref: ElementChange["ref"]): Element | null {
  const byId = ref.id ? engine.registry.getById(ref.id) : null;
  if (byId || !ref.selector) return byId;
  try {
    return engine.doc.querySelector(ref.selector);
  } catch {
    return null;
  }
}

interface Snapshot {
  name: string;
  values: Map<string, string>;
}

function snapshot(engine: PatchEngine, el: Element, t: Touched): Snapshot {
  const values = new Map<string, string>();
  const inline = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
  const computed = engine.doc.defaultView?.getComputedStyle(el);
  for (const prop of reportedProps(t.props)) {
    const source = INLINE_ONLY.test(prop) ? inline : computed;
    values.set(`style:${prop}`, source?.getPropertyValue(prop).trim() ?? "");
  }
  for (const attr of t.attrs) values.set(`attr:${attr}`, el.getAttribute(attr) ?? "");
  if (t.text) values.set("text", (el.textContent ?? "").replace(/\s+/g, " ").trim());
  if (t.image) values.set("image", el.getAttribute("src") ?? computed?.backgroundImage ?? "");
  if (t.moved) {
    const parent = el.parentElement;
    values.set("place", parent ? `${engine.registry.getOrAssignId(parent)}:${[...parent.children].indexOf(el)}` : "");
  }
  return { name: nameElement(el), values };
}

function describe(key: string, before: string, after: string): ChangeItem {
  const note = EMPTY.has(before) ? "Added" : EMPTY.has(after) ? "Removed" : "Updated";
  if (key === "text") return { label: "Text", before: clip(before, 160), after: clip(after, 160) };
  if (key === "image") return { label: "Image", note: note === "Updated" ? "Replaced" : note };
  if (key === "place") return { label: "Position on the page", note: "Moved" };

  const name = key.slice(key.indexOf(":") + 1);
  if (key.startsWith("attr:")) {
    return ATTRIBUTE_LABELS[name]
      ? { label: ATTRIBUTE_LABELS[name], before: clip(before, 80), after: clip(after, 80) }
      : { label: `Setting “${name}”`, note };
  }
  if (name === "display" && (before === "none" || after === "none")) {
    return { label: "Visibility", before: before === "none" ? "hidden" : "visible", after: after === "none" ? "hidden" : "visible" };
  }
  const label = name === "color" ? "Text color" : sentence(name);
  if (WORDY.test(name)) return { label, note };
  return { label, before: readable(name, before), after: readable(name, after) };
}

/**
 * What is different on the page now compared with the original, one entry per element.
 * It compares the two real states, so undone edits and edits that were later put back never show up.
 */
export function summarizeChanges(engine: PatchEngine): ElementChange[] {
  engine.setCompareOriginalMode(false);
  const touched = collectTouched(engine.history.getTransactions());
  const addedEls = touched.filter((t) => t.added).map((t) => findChanged(engine, t.ref));
  const after = touched.map((t) => {
    const el = findChanged(engine, t.ref);
    // Styling a new element, or something inside it, is part of adding it
    const insideNew = el && addedEls.some((a) => a && a !== el && a.contains(el));
    return el && !insideNew ? snapshot(engine, el, t) : null;
  });

  let before: (Snapshot | null)[];
  engine.setCompareOriginalMode(true);
  try {
    const removedEls = touched.filter((t) => t.removed).map((t) => findChanged(engine, t.ref));
    before = touched.map((t) => {
      const el = findChanged(engine, t.ref);
      const insideRemoved = el && removedEls.some((r) => r && r !== el && r.contains(el));
      return el && !insideRemoved ? snapshot(engine, el, t) : null;
    });
  } finally {
    engine.setCompareOriginalMode(false);
  }

  return touched.flatMap((t, i): ElementChange[] => {
    const [was, is] = [before[i], after[i]];
    if (t.added) return is ? [{ ref: t.ref, name: is.name, items: [{ label: "New element", note: "Added" }] }] : [];
    if (t.removed) return was ? [{ ref: t.ref, name: was.name, items: [{ label: "Element", note: "Removed" }] }] : [];
    if (!was || !is) return [];
    const items = [...is.values]
      .filter(([key, value]) => value !== was.values.get(key))
      .map(([key, value]) => describe(key, was.values.get(key) ?? "", value))
      .filter((item) => item.note || item.before !== item.after);
    items.push(...t.extras.values());
    return items.length > 0 ? [{ ref: t.ref, name: is.name, items }] : [];
  });
}
