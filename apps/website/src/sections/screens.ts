import { arrows, clamp, drag, h, icon, mount } from "../lib/dom.js";
import { freshHalden } from "../lib/halden.js";

const SIZES: [name: string, width: number, icon: string][] = [
  ["Desktop", 1440, "monitor"],
  ["Laptop", 1180, "laptop"],
  ["Tablet", 820, "tablet"],
  ["Mobile", 390, "smartphone"],
];

/** The shop lays itself out from its real width. Only a frame wider than the room is shrunk, so it can be seen whole. */
export function start(): void {
  const room = mount("screens-room");
  const grip = h("button", { class: "device-grip", type: "button", role: "slider", "aria-label": "Preview width", "aria-valuemin": 280, "aria-valuemax": 1600 });
  const device = h("div", { class: "device" }, h("div", { class: "device-view", tabindex: 0, role: "region", "aria-label": "Sample shop at the chosen width" }, freshHalden()), grip);
  room.append(device);
  let width = 820;

  const buttons = SIZES.map(([name, size, glyph]) => h("button", { class: "btn", type: "button", onclick: () => set(size, true) }, icon(glyph), name));
  const input = h("input", { type: "number", min: 280, max: 1600, step: 10 });
  input.addEventListener("change", () => set(Number(input.value) || width, true));
  mount("screens-bar").append(...buttons, h("label", {}, "Width in px", input));

  const layout = (): void => {
    const scale = Math.min(1, (room.clientWidth - 44) / width);
    device.style.width = `${width}px`;
    device.style.height = `${(room.clientHeight - 48) / scale}px`;
    device.style.transform = `scale(${scale}) translateX(-50%)`;
  };
  function set(next: number, ease = false): void {
    width = Math.round(clamp(next, 280, 1600));
    device.style.transition = ease ? "width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1), height 0.6s, transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
    input.value = String(width);
    grip.setAttribute("aria-valuenow", String(width));
    SIZES.forEach(([, size], index) => buttons[index]!.setAttribute("aria-pressed", String(size === width)));
    layout();
  }
  drag(grip, () => {
    const from = width;
    const scale = Math.min(1, (room.clientWidth - 44) / width);
    // Both sides move, so the width grows twice as fast as the pointer
    return (dx) => set(from + (dx * 2) / scale);
  });
  arrows(grip, (direction) => set(width + direction * 20));
  new ResizeObserver(layout).observe(room);
  set(room.clientWidth < 700 ? 390 : 820);
}
