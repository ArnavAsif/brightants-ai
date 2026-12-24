import React, { useState } from "react";
import {
  AlignLeft,
  BoxSelect,
  ChartColumn,
  ChevronsUpDown,
  CircleDot,
  CircleQuestionMark,
  Columns3,
  CreditCard,
  DollarSign,
  Grid3x3,
  Heading,
  Image as ImageIcon,
  Images,
  Info,
  LayoutGrid,
  Link as LinkIcon,
  List,
  ListCollapse,
  Mail,
  Megaphone,
  Minus,
  PanelBottom,
  PanelTop,
  PanelsTopLeft,
  Phone,
  Pilcrow,
  Quote,
  RectangleHorizontal,
  Rocket,
  SeparatorHorizontal,
  ShoppingBag,
  Smile,
  Square,
  SquareCheck,
  Star,
  Tag,
  TextCursorInput,
  Trash2,
  Users,
  Video,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { EditOperation, ElementType, SectionType } from "@webmorph/shared-schema";
import { Card } from "./Card.js";
import { ChoiceRow } from "./controls.js";
import type { EditorRemoteState } from "./store.js";

const ELEMENT_CATALOG: Array<{ type: ElementType; label: string; Icon: LucideIcon }> = [
  { type: "heading", label: "Heading", Icon: Heading },
  { type: "paragraph", label: "Paragraph", Icon: Pilcrow },
  { type: "button", label: "Button", Icon: RectangleHorizontal },
  { type: "link", label: "Link", Icon: LinkIcon },
  { type: "image", label: "Image", Icon: ImageIcon },
  { type: "icon", label: "Icon", Icon: Smile },
  { type: "badge", label: "Badge", Icon: Tag },
  { type: "divider", label: "Line", Icon: Minus },
  { type: "spacer", label: "Empty space", Icon: SeparatorHorizontal },
  { type: "container", label: "Box", Icon: Square },
  { type: "flex-container", label: "Side by side", Icon: Columns3 },
  { type: "grid-container", label: "Grid", Icon: Grid3x3 },
  { type: "card", label: "Card", Icon: CreditCard },
  { type: "list", label: "List", Icon: List },
  { type: "video", label: "Video", Icon: Video },
  { type: "input", label: "Text field", Icon: TextCursorInput },
  { type: "textarea", label: "Message box", Icon: AlignLeft },
  { type: "select", label: "Dropdown", Icon: ChevronsUpDown },
  { type: "checkbox", label: "Checkbox", Icon: SquareCheck },
  { type: "radio", label: "Choice", Icon: CircleDot },
  { type: "accordion", label: "Fold-out", Icon: ListCollapse },
  { type: "tabs", label: "Tabs", Icon: PanelsTopLeft },
];

const SECTION_CATALOG: Array<{ type: SectionType; label: string; Icon: LucideIcon }> = [
  { type: "hero", label: "Hero", Icon: Rocket },
  { type: "features", label: "Features", Icon: Star },
  { type: "services", label: "Services", Icon: Wrench },
  { type: "about", label: "About", Icon: Info },
  { type: "testimonials", label: "Testimonials", Icon: Quote },
  { type: "pricing", label: "Pricing", Icon: DollarSign },
  { type: "faq", label: "FAQ", Icon: CircleQuestionMark },
  { type: "cta", label: "Call to action", Icon: Megaphone },
  { type: "product-showcase", label: "Product", Icon: ShoppingBag },
  { type: "product-grid", label: "Products", Icon: LayoutGrid },
  { type: "gallery", label: "Gallery", Icon: Images },
  { type: "team", label: "Team", Icon: Users },
  { type: "statistics", label: "Stats", Icon: ChartColumn },
  { type: "newsletter", label: "Newsletter", Icon: Mail },
  { type: "contact", label: "Contact", Icon: Phone },
  { type: "header", label: "Header", Icon: PanelTop },
  { type: "footer", label: "Footer", Icon: PanelBottom },
];

const POSITIONS = [
  { id: "before", label: "Above" },
  { id: "after", label: "Below" },
  { id: "inside-end", label: "Inside" },
  { id: "section-end", label: "At the end" },
] as const;

export interface AddPanelProps {
  /** Whether an element is picked, to add next to. */
  selected: boolean;
  added: EditorRemoteState["added"];
  onAdd: (operation: EditOperation, label: string) => Promise<void>;
  onSelect: (editorId: string) => void;
  onRemove: (editorId: string) => void;
  onClose: () => void;
}

/** Everything that can be put on the page, and what already was. */
export function AddPanel({ selected, added, onAdd, onSelect, onRemove, onClose }: AddPanelProps): React.JSX.Element {
  const [place, setPlace] = useState<(typeof POSITIONS)[number]["id"]>("after");
  const position = selected ? place : "inside-end";
  const nameOf = (kind: string) =>
    [...ELEMENT_CATALOG, ...SECTION_CATALOG].find(({ type }) => type === kind)?.label ?? kind;

  return (
    <div className="space-y-2.5">
      <div className="wm-card tone-cyan space-y-2 p-2.5">
        <div className="flex items-center justify-between">
          <h2 className="wm-heading">Add something new</h2>
          <button type="button" className="wm-action" title="Back" aria-label="Back" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>
        {selected ? (
          <ChoiceRow label="Where, seen from what you picked" value={place} options={POSITIONS} onPick={setPlace} />
        ) : (
          <p className="wm-muted">Nothing is picked, so it goes to the bottom of the page. Click something on the page to add next to it.</p>
        )}
        <p className="wm-muted">It takes over the fonts, colors and shapes of your page.</p>
      </div>

      {added.length > 0 && (
        <Card title="Added by you" Icon={PanelsTopLeft} tone="green" defaultOpen>
          <ul className="space-y-1">
            {added.map(({ editorId, kind, text }) => (
              <li key={editorId} className="flex items-center gap-1">
                <button type="button" className="wm-option min-w-0 flex-1" onClick={() => onSelect(editorId)}>
                  <span className="truncate">
                    <b>{nameOf(kind)}</b> {text}
                  </span>
                </button>
                <button
                  type="button"
                  className="wm-action text-red-600! hover:bg-red-500/12! dark:text-red-300!"
                  title={`Remove ${nameOf(kind)}`}
                  aria-label={`Remove ${nameOf(kind)}`}
                  onClick={() => onRemove(editorId)}
                >
                  <Trash2 className="h-[15px] w-[15px]" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Elements" Icon={BoxSelect} tone="blue" defaultOpen>
        <div className="wm-tiles">
          {ELEMENT_CATALOG.map(({ type, label, Icon }) => (
            <button
              key={type}
              type="button"
              className="wm-tile"
              onClick={() =>
                void onAdd(
                  {
                    type: "insertElement",
                    target: selected ? "selected-element" : "document-body",
                    position,
                    elementType: type,
                    attributes: {},
                    styles: {},
                  },
                  `Add ${label}`,
                )
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Sections" Icon={PanelsTopLeft} tone="violet" defaultOpen>
        <div className="wm-tiles">
          {SECTION_CATALOG.map(({ type, label, Icon }) => (
            <button
              key={type}
              type="button"
              className="wm-tile"
              onClick={() =>
                void onAdd(
                  {
                    type: "insertSection",
                    target: selected ? "selected-section" : "document-body",
                    position,
                    sectionType: type,
                    matchDesignSystem: true,
                    isVisualMockup: type === "newsletter" || type === "contact",
                  },
                  `Add ${label} section`,
                )
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
