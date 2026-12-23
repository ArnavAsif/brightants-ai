import { canvas, onCanvasChange, START } from "../lib/canvas-store.js";
import { $, copyText, download, h, icon, iconButton, mount, textButton } from "../lib/dom.js";
import { buildFields, type FieldSet } from "../lib/fields.js";
import { drawNode } from "../lib/node-view.js";
import { copyNode, createNode, findNode, holds, insertNode, nodeRules, nodesToHtml, parentOf, PARTS, removeNode, updateNode, type DesignNode, type NodeType } from "../lib/nodes.js";
import { toCss } from "../lib/styles.js";

const name = (type: NodeType): string => type[0]!.toUpperCase() + type.slice(1);

export function start(): void {
  const sheet = mount("canvas-sheet");
  const panel = mount("canvas-panel");
  const status = $(".canvas-status");
  let selected: string | null = null;
  let fields: FieldSet | null = null;

  const say = (text: string): void => {
    status.textContent = text;
  };
  const siblings = (id: string): readonly DesignNode[] => parentOf(canvas.state, id)?.children ?? canvas.state;

  // Parts
  for (const type of Object.keys(PARTS) as NodeType[]) {
    const button = h("button", { type: "button" }, icon(PARTS[type].icon), name(type));
    $(".canvas-parts").append(button);
    button.addEventListener("click", () => {
      if (button.dataset["dragged"]) return;
      const node = createNode(type);
      canvas.set(insertNode(canvas.state, node, null, canvas.state.length));
      select(node.id);
      say(`${name(type)} added at the end.`);
    });
    startDrag(button, name(type), () => createNode(type));
  }

  // Tools
  const act = (change: (node: DesignNode) => void) => (): void => {
    const node = findNode(canvas.state, selected);
    if (node) change(node);
  };
  const moveBy = (step: 1 | -1) =>
    act((node) => {
      const index = siblings(node.id).findIndex(({ id }) => id === node.id) + step;
      const parent = parentOf(canvas.state, node.id)?.id ?? null;
      if (index < 0 || index >= siblings(node.id).length) return;
      canvas.set(insertNode(removeNode(canvas.state, node.id), node, parent, index));
      say(`${name(node.type)} moved to place ${index + 1}.`);
    });
  /** The card or container just before the element, which "move in" puts it into. */
  const doorOf = (node: DesignNode): DesignNode | null => {
    const at = canvas.state.findIndex(({ id }) => id === node.id);
    const before = canvas.state.slice(0, Math.max(at, 0)).filter(holds).at(-1) ?? canvas.state.slice(at + 1).find(holds);
    return at >= 0 && !holds(node) ? (before ?? null) : null;
  };
  const undo = iconButton("undo-2", "Undo", () => canvas.undo());
  const redo = iconButton("redo-2", "Redo", () => canvas.redo());
  const up = iconButton("arrow-up", "Move up", moveBy(-1));
  const down = iconButton("arrow-down", "Move down", moveBy(1));
  const into = iconButton(
    "log-in",
    "Move into the nearest card or container",
    act((node) => {
      const door = doorOf(node);
      if (!door) return;
      canvas.set(insertNode(removeNode(canvas.state, node.id), node, door.id, door.children!.length));
      say(`${name(node.type)} moved into the ${door.type}.`);
    }),
  );
  const out = iconButton(
    "log-out",
    "Move out onto the sheet",
    act((node) => {
      const parent = parentOf(canvas.state, node.id);
      if (!parent) return;
      const at = canvas.state.findIndex(({ id }) => id === parent.id) + 1;
      canvas.set(insertNode(removeNode(canvas.state, node.id), node, null, at));
      say(`${name(node.type)} moved out.`);
    }),
  );
  const twin = iconButton(
    "copy",
    "Duplicate",
    act((node) => {
      const copy = copyNode(node);
      const at = siblings(node.id).findIndex(({ id }) => id === node.id) + 1;
      canvas.set(insertNode(canvas.state, copy, parentOf(canvas.state, node.id)?.id ?? null, at));
      select(copy.id);
      say(`${name(node.type)} duplicated.`);
    }),
  );
  const bin = iconButton(
    "trash-2",
    "Delete",
    act((node) => {
      canvas.set(removeNode(canvas.state, node.id));
      select(null);
      say(`${name(node.type)} deleted. Undo brings it back.`);
    }),
  );
  const reset = iconButton("rotate-ccw", "Reset the sheet", () => {
    canvas.set(START);
    select(null);
    say("Back to the start. Undo brings your design back.");
  });
  mount("canvas-tools").append(undo, redo, up, down, into, out, twin, bin, reset);

  const page = (): string =>
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>My design</title>\n<style>\n${toCss(nodeRules(canvas.state))}\n</style>\n</head>\n<body>\n${nodesToHtml(canvas.state, false)}\n</body>\n</html>\n`;
  const copyHtml = textButton("copy", "Copy HTML", () => void copyText(nodesToHtml(canvas.state, false), copyHtml));
  const copyCss = textButton("copy", "Copy CSS", () => void copyText(toCss(nodeRules(canvas.state)), copyCss));
  const exportRow = h("div", { class: "dock-foot" }, copyHtml, copyCss, textButton("download", "Download page", () => download("design.html", page(), "text/html")));

  // Selecting
  function select(id: string | null): void {
    selected = id;
    const node = findNode(canvas.state, id);
    fields = node
      ? buildFields(
          PARTS[node.type].fields,
          (prop) => {
            const now = findNode(canvas.state, node.id);
            return (prop === "text" ? now?.text : now?.styles[prop]) ?? "";
          },
          (prop, value) =>
            canvas.set(
              updateNode(canvas.state, node.id, (now) => (prop === "text" ? { ...now, text: value } : { ...now, styles: { ...now.styles, [prop]: value } })),
              `${node.id}/${prop}`,
            ),
        )
      : null;
    panel.replaceChildren(
      h("div", { class: "panel-title" }, node ? name(node.type) : "Nothing selected"),
      fields?.el ?? h("p", { class: "fine" }, "Click a part on the sheet to change it."),
      h("div", { class: "panel-title" }, "Take it with you"),
      exportRow,
    );
    draw();
  }

  function draw(): void {
    const hadFocus = sheet.contains(document.activeElement);
    if (selected && !findNode(canvas.state, selected)) return select(null);
    sheet.replaceChildren(
      ...canvas.state.map((root) =>
        drawNode(root, (el, node) => {
          el.dataset["node"] = node.id;
          el.tabIndex = 0;
          el.toggleAttribute("data-selected", node.id === selected);
          el.setAttribute("aria-label", `${name(node.type)}${node.text ? `: ${node.text}` : ""}${node.id === selected ? ", selected" : ""}`);
          if (!el.hasAttribute("role") && node.type !== "image") el.setAttribute("role", "group");
        }),
      ),
    );
    if (canvas.state.length === 0) sheet.append(h("p", { class: "canvas-empty" }, "The sheet is empty. Add a part to start."));
    const node = findNode(canvas.state, selected);
    const el = selected ? sheet.querySelector<HTMLElement>(`[data-node="${selected}"]`) : null;
    if (node && el) {
      if (hadFocus) el.focus({ preventScroll: true });
      if (node.type !== "image" && node.type !== "divider") {
        const grip = h("span", { class: "node-grip", "aria-hidden": "true" }, icon("grip-vertical"));
        el.append(grip);
      }
    }
    const index = node ? siblings(node.id).findIndex(({ id }) => id === node.id) : -1;
    undo.disabled = !canvas.canUndo;
    redo.disabled = !canvas.canRedo;
    reset.disabled = canvas.state === START;
    up.disabled = index <= 0;
    down.disabled = !node || index >= siblings(node.id).length - 1;
    into.disabled = !node || !doorOf(node);
    out.disabled = !node || !parentOf(canvas.state, node.id);
    twin.disabled = bin.disabled = !node;
  }

  const nodeAt = (target: EventTarget | null): HTMLElement | null => (target as Element).closest<HTMLElement>("[data-node]");
  sheet.addEventListener("click", (event) => {
    if (!sheet.dataset["dragged"]) select(nodeAt(event.target)?.dataset["node"] ?? null);
  });
  sheet.addEventListener("keydown", (event) => {
    const id = nodeAt(event.target)?.dataset["node"];
    if (!id) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(id);
    } else if ((event.key === "Delete" || event.key === "Backspace") && id === selected) {
      event.preventDefault();
      bin.click();
    } else if (event.altKey && id === selected && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      (event.key === "ArrowUp" ? up : down).click();
    }
  });
  $(".canvas-tool").addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || (event.target as Element).closest("textarea")) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) canvas.redo();
    else canvas.undo();
  });
  startDrag(sheet, "", (target) => {
    const id = nodeAt(target)?.dataset["node"];
    return id ? (findNode(canvas.state, id) ?? null) : null;
  });

  /**
   * Dragging with a mouse, pen or finger. On touch, an element on the sheet moves by its grip only, so the page
   * still scrolls when a finger starts on the design.
   */
  function startDrag(source: HTMLElement, label: string, pick: (target: Element) => DesignNode | null): void {
    source.addEventListener("pointerdown", (event) => {
      const target = event.target as Element;
      if (event.button !== 0 || (source === sheet && event.pointerType === "touch" && !target.closest(".node-grip"))) return;
      const line = h("div", { class: "drop-line" });
      let node: DesignNode | null = null;
      let ghost: HTMLElement | null = null;
      let drop: { parent: string | null; index: number } | null = null;
      delete source.dataset["dragged"];

      const move = (at: PointerEvent): void => {
        if (!ghost) {
          if (Math.hypot(at.clientX - event.clientX, at.clientY - event.clientY) < 6) return;
          node = pick(target);
          if (!node) return stop();
          ghost = h("div", { class: "drag-ghost" }, label || name(node.type));
          document.body.append(ghost);
          source.dataset["dragged"] = "1";
          sheet.querySelector(`[data-node="${node.id}"]`)?.setAttribute("data-dragging", "");
          getSelection()?.removeAllRanges();
        }
        ghost.style.transform = `translate(${at.clientX + 10}px, ${at.clientY + 10}px)`;
        line.remove();
        drop = null;
        const under = document.elementFromPoint(at.clientX, at.clientY);
        if (!under || !sheet.contains(under)) return;
        const box = holds(node!) ? sheet : (under.closest<HTMLElement>(".node-container") ?? sheet);
        const others = [...box.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset["node"] && el.dataset["node"] !== node!.id);
        const before = others.findIndex((el) => {
          const rect = el.getBoundingClientRect();
          return at.clientY < rect.top + rect.height / 2;
        });
        drop = { parent: box.dataset["node"] ?? null, index: before < 0 ? others.length : before };
        if (before < 0) box.append(line);
        else others[before]!.before(line);
      };
      const stop = (): void => {
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", finish);
        removeEventListener("pointercancel", cancel);
        removeEventListener("keydown", escape);
        line.remove();
        ghost?.remove();
        sheet.querySelector("[data-dragging]")?.removeAttribute("data-dragging");
        // The click that follows a drag must not select or add
        setTimeout(() => delete source.dataset["dragged"]);
      };
      const finish = (): void => {
        const to = drop;
        const moved = node;
        stop();
        if (!to || !moved || !ghost) return;
        canvas.set(insertNode(removeNode(canvas.state, moved.id), moved, to.parent, to.index));
        select(moved.id);
        say(`${name(moved.type)} placed.`);
      };
      const cancel = (): void => stop();
      const escape = (key: KeyboardEvent): void => {
        if (key.key === "Escape") stop();
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", finish);
      addEventListener("pointercancel", cancel);
      addEventListener("keydown", escape);
    });
  }
  sheet.addEventListener("dragstart", (event) => event.preventDefault());

  onCanvasChange(() => {
    draw();
    fields?.sync();
  });
  select(null);
}
