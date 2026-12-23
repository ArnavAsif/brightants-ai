import { History } from "./history.js";
import { createNode, type DesignNode } from "./nodes.js";

const starter = (): DesignNode[] => {
  const badge = createNode("badge");
  const heading = createNode("heading");
  const paragraph = createNode("paragraph");
  const button = createNode("button");
  return [
    { ...badge, text: "Saturday only" },
    { ...heading, text: "Lamp repair cafe", styles: { ...heading.styles, "font-size": "52px", "margin-block": "14px" } },
    { ...paragraph, text: "Bring a broken lamp, leave with a working one. Tea is free." },
    { ...button, text: "Save a seat" },
  ];
};
export const START = starter();

/** The canvas design. The code section listens too, so it can export what was built. */
const listeners = new Set<() => void>();
export const canvas = new History<readonly DesignNode[]>(START, () => listeners.forEach((run) => run()));
export const onCanvasChange = (run: () => void): void => void listeners.add(run);
