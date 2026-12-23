import { FIELDS, type Field } from "./fields.js";
import { FONTS, safeStyles, type Styles } from "./styles.js";

export type NodeType = "heading" | "paragraph" | "button" | "image" | "badge" | "card" | "divider" | "container";
export interface DesignNode {
  id: string;
  type: NodeType;
  text?: string;
  styles: Styles;
  children?: DesignNode[];
}

interface Part {
  tag: string;
  icon: string;
  text?: string;
  styles: Styles;
  fields: readonly Field[];
}
const box = [FIELDS.background, FIELDS.color, FIELDS.radius, FIELDS.padY, FIELDS.padX] as const;
const label = [FIELDS.text, FIELDS.background, FIELDS.color, FIELDS.size, FIELDS.radius, FIELDS.padY, FIELDS.padX] as const;
const words = [FIELDS.text, FIELDS.font, FIELDS.size, FIELDS.weight, FIELDS.align, FIELDS.color] as const;

export const PARTS: Record<NodeType, Part> = {
  heading: { tag: "h2", icon: "type", text: "A heading", fields: words, styles: { "font-family": FONTS["Anybody"]!, "font-size": "40px", "font-weight": "800", "line-height": "1.05", "margin-block": "0px", color: "#0a1033" } },
  paragraph: { tag: "p", icon: "pilcrow", text: "A few plain words that say what this is and why it matters.", fields: words, styles: { "font-family": FONTS["Instrument"]!, "font-size": "17px", "line-height": "1.5", "margin-block": "12px", color: "#4a5070" } },
  button: { tag: "a", icon: "square", text: "Press me", fields: label, styles: { "font-family": FONTS["Instrument"]!, "font-size": "16px", "font-weight": "650", "background-color": "#015db8", color: "#ffffff", "padding-block": "12px", "padding-inline": "22px", "border-radius": "4px" } },
  image: { tag: "img", icon: "image", fields: [{ ...FIELDS.size, prop: "height", label: "Height", min: 60, max: 400 }, FIELDS.background, FIELDS.radius], styles: { height: "180px", "background-color": "#ffe89f", "border-radius": "4px" } },
  badge: { tag: "span", icon: "tag", text: "New", fields: label, styles: { "font-family": FONTS["Instrument"]!, "font-size": "14px", "font-weight": "650", "background-color": "#ffdcd5", color: "#8f0d13", "padding-block": "4px", "padding-inline": "10px", "border-radius": "3px" } },
  card: { tag: "div", icon: "square", fields: box, styles: { "background-color": "#ffffff", color: "#0a1033", "border-radius": "8px", "padding-block": "22px", "padding-inline": "22px", "margin-block": "10px", "box-shadow": "0px 6px 18px #0a103322" } },
  divider: { tag: "hr", icon: "minus", fields: [{ ...FIELDS.background, label: "Color" }, { ...FIELDS.size, prop: "height", label: "Thickness", min: 1, max: 24 }], styles: { height: "2px", "background-color": "#0a1033", "margin-block": "18px", "border-width": "0px" } },
  container: { tag: "div", icon: "box", fields: box, styles: { "background-color": "#cfe4fa", "border-radius": "0px", "padding-block": "18px", "padding-inline": "18px", "margin-block": "10px" } },
};

/** Set on every element of a type, not editable. In the export so the result looks the same elsewhere. */
export const FIXED: Partial<Record<NodeType, Styles>> = {
  button: { display: "inline-block", "text-decoration": "none" },
  badge: { display: "inline-block" },
  image: { display: "block", width: "100%", "object-fit": "contain" },
};

export const holds = (node: DesignNode): boolean => node.type === "card" || node.type === "container";

let count = 0;
export const newId = (): string => `n${++count}`;
export function createNode(type: NodeType): DesignNode {
  const { text, styles } = PARTS[type];
  const node: DesignNode = { id: newId(), type, styles: { ...styles } };
  if (text !== undefined) node.text = text;
  if (type === "container") node.children = [];
  if (type === "card") {
    const title = createNode("heading");
    const body = createNode("paragraph");
    node.children = [
      { ...title, text: "Card title", styles: { ...title.styles, "font-size": "24px" } },
      { ...body, styles: { ...body.styles, "font-size": "16px", "margin-block": "8px" } },
    ];
  }
  return node;
}

export const flatten = (nodes: readonly DesignNode[]): DesignNode[] => nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);
export const findNode = (nodes: readonly DesignNode[], id: string | null): DesignNode | undefined => flatten(nodes).find((node) => node.id === id);
/** The node that holds `id`, or null when it sits directly on the sheet. */
export const parentOf = (nodes: readonly DesignNode[], id: string): DesignNode | null =>
  nodes.find((node) => node.children?.some((child) => child.id === id)) ?? null;

export const updateNode = (nodes: readonly DesignNode[], id: string, change: (node: DesignNode) => DesignNode): DesignNode[] =>
  nodes.map((node) =>
    node.id === id ? change(node) : node.children ? { ...node, children: updateNode(node.children, id, change) } : node,
  );

export const removeNode = (nodes: readonly DesignNode[], id: string): DesignNode[] =>
  nodes.filter((node) => node.id !== id).map((node) => (node.children ? { ...node, children: removeNode(node.children, id) } : node));

/** Puts a node at an index of a card or container, or of the sheet itself when `parentId` is null. */
export function insertNode(nodes: readonly DesignNode[], node: DesignNode, parentId: string | null, index: number): DesignNode[] {
  if (parentId) {
    if (holds(node)) throw new Error("Cards and containers stay on the sheet");
    return updateNode(nodes, parentId, (parent) => ({ ...parent, children: insertNode(parent.children ?? [], node, null, index) }));
  }
  return [...nodes.slice(0, index), node, ...nodes.slice(index)];
}

export const copyNode = (node: DesignNode): DesignNode => ({
  ...node,
  id: newId(),
  ...(node.children ? { children: node.children.map(copyNode) } : {}),
});

// Braces too: they start an expression in JSX, Vue and Liquid
const escapeText = (text: string): string => text.replace(/[&<>"{}]/g, (char) => `&#${char.charCodeAt(0)};`);
const IMAGE = "https://tweako.vercel.app/lamp.svg";

export function classNames(nodes: readonly DesignNode[]): Map<string, string> {
  const seen: Partial<Record<NodeType, number>> = {};
  return new Map(
    flatten(nodes).map(({ id, type }) => {
      const nth = (seen[type] = (seen[type] ?? 0) + 1);
      return [id, nth === 1 ? type : `${type}-${nth}`];
    }),
  );
}

const allStyles = (node: DesignNode): Styles => ({ ...FIXED[node.type], ...safeStyles(node.styles) });

export function nodeRules(nodes: readonly DesignNode[]): Record<string, Styles> {
  const names = classNames(nodes);
  return Object.fromEntries(flatten(nodes).map((node) => [`.${names.get(node.id)}`, allStyles(node)]));
}

/** With `inline`, styles sit on the elements, for formats that carry no style sheet of their own. */
export function nodesToHtml(nodes: readonly DesignNode[], inline: boolean): string {
  const names = classNames(nodes);
  const write = (node: DesignNode, indent: string): string => {
    const { tag } = PARTS[node.type];
    const style = inline
      ? ` style="${Object.entries(allStyles(node))
          .map(([prop, value]) => `${prop}: ${value}`)
          .join("; ")}"`
      : "";
    const extra = tag === "a" ? ' href="#"' : tag === "img" ? ` src="${IMAGE}" alt="A table lamp"` : "";
    const open = `${indent}<${tag} class="${names.get(node.id)}"${extra}${style}>`;
    if (tag === "img" || tag === "hr") return open;
    if (!node.children) return `${open}${escapeText(node.text ?? "")}</${tag}>`;
    return `${open}\n${node.children.map((child) => write(child, `${indent}  `)).join("\n")}\n${indent}</${tag}>`;
  };
  return nodes.length === 1 && nodes[0]
    ? write(nodes[0], "")
    : `<section class="design">\n${nodes.map((node) => write(node, "  ")).join("\n")}\n</section>`;
}
