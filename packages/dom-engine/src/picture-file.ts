/** Passed on from a drawing to the shapes in it. */
const INHERITED: Record<string, string> = {
  color: "rgb(0, 0, 0)",
  fill: "rgb(0, 0, 0)",
  "fill-opacity": "1",
  "fill-rule": "nonzero",
  "clip-rule": "nonzero",
  stroke: "none",
  "stroke-width": "1px",
  "stroke-opacity": "1",
  "stroke-linecap": "butt",
  "stroke-linejoin": "miter",
  "stroke-dasharray": "none",
  "stroke-dashoffset": "0px",
  "stroke-miterlimit": "4",
  "paint-order": "normal",
  "marker-start": "none",
  "marker-mid": "none",
  "marker-end": "none",
  visibility: "visible",
  "font-family": "",
  "font-size": "",
  "font-weight": "400",
  "letter-spacing": "normal",
  "text-anchor": "start",
};
const OWN: Record<string, string> = {
  opacity: "1",
  "stop-color": "rgb(0, 0, 0)",
  "stop-opacity": "1",
  "clip-path": "none",
  mask: "none",
  "mask-type": "luminance",
  "vector-effect": "none",
  "flood-color": "rgb(0, 0, 0)",
  "flood-opacity": "1",
  "dominant-baseline": "auto",
  filter: "none",
};
const TEXT_ONLY = /^(font-|letter-|text-)/;

/** Everything a drawing points at by id: gradients, masks, and icons kept elsewhere on the page. */
function idsUsedIn(svg: Element): string[] {
  const markup = new XMLSerializer().serializeToString(svg);
  return [...markup.matchAll(/url\((?:&quot;|["'])?#([^"')&]+)|href="#([^"]+)"/g)].map((m) => decodeURIComponent(m[1] ?? m[2]!));
}

/**
 * The drawing as a file of its own. On the page its colors often come from the stylesheet, and its shapes
 * from another place in the page; both are written into the file, so it looks the same everywhere.
 */
export function toSvgFile(part: Element): string {
  let svg = part.closest("svg")!;
  while (svg.ownerSVGElement) svg = svg.ownerSVGElement;
  if ([...svg.querySelectorAll("use")].some((use) => !/^#/.test(use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "#"))) {
    throw new Error("This icon is kept in another file of the website, so it cannot be downloaded from here.");
  }
  const copy = svg.cloneNode(true) as SVGSVGElement;

  const settle = (from: Element, to: Element, isRoot: boolean) => {
    // What is in a symbol takes its look from where it is used
    const isTemplate = from.closest("symbol") !== null;
    const style = getComputedStyle(from);
    const parent = isRoot || !from.parentElement ? null : getComputedStyle(from.parentElement);
    if (!isTemplate) {
      const hasText = from.matches("text, tspan, textPath") || (isRoot && from.querySelector("text") !== null);
      for (const [prop, usual] of Object.entries({ ...INHERITED, ...OWN })) {
        if (TEXT_ONLY.test(prop) && !hasText) continue;
        if (prop.startsWith("stop-") && from.localName !== "stop") continue;
        const value = style.getPropertyValue(prop).trim();
        const above = prop in INHERITED && parent ? parent.getPropertyValue(prop).trim() : usual;
        if (value && (value !== above || from.hasAttribute(prop))) to.setAttribute(prop, value.replace(/"/g, "'"));
      }
      const extra = isRoot
        ? []
        : [
            ...(style.display === "none" ? ["display:none"] : []),
            ...(style.mixBlendMode && style.mixBlendMode !== "normal" ? [`mix-blend-mode:${style.mixBlendMode}`] : []),
            ...(style.transform && style.transform !== "none" && !from.hasAttribute("transform")
              ? [`transform:${style.transform}`, `transform-origin:${style.transformOrigin}`, `transform-box:${style.getPropertyValue("transform-box")}`]
              : []),
          ];
      if (extra.length > 0) to.setAttribute("style", extra.join(";"));
      else to.removeAttribute("style");
    }
    for (const { name } of [...to.attributes]) {
      if (/^(on|data-)/i.test(name) || (name === "class" && !isTemplate)) to.removeAttribute(name);
    }
    if (from.localName === "image") {
      const src = from.getAttribute("href") ?? from.getAttribute("xlink:href");
      if (src) to.setAttribute("href", new URL(src, from.baseURI).href);
    }
    const [children, copies] = [[...from.children], [...to.children]];
    children.forEach((child, i) => settle(child, copies[i]!, false));
  };
  settle(svg, copy, true);

  const defs = svg.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "defs");
  // One borrowed part can point at the next one, but not for ever
  for (let round = 0; round < 5; round++) {
    const whole = [copy, defs];
    const missing = [...new Set(whole.flatMap(idsUsedIn))].filter(
      (id) => !whole.some((el) => el.id === id || el.querySelector(`[id="${CSS.escape(id)}"]`)),
    );
    const found = missing.flatMap((id) => (svg.getRootNode() as Document | ShadowRoot).getElementById(id) ?? []);
    if (found.length === 0) break;
    for (const el of found) {
      const borrowed = el.cloneNode(true) as Element;
      settle(el, borrowed, false);
      defs.append(borrowed);
    }
  }
  if (defs.childElementCount > 0) copy.prepend(defs);
  copy.querySelectorAll("script").forEach((el) => el.remove());

  const box = svg.getBoundingClientRect();
  const size = getComputedStyle(svg);
  const width = Math.round(Number.parseFloat(size.width) || box.width);
  const height = Math.round(Number.parseFloat(size.height) || box.height);
  if (!copy.hasAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  return new XMLSerializer().serializeToString(copy);
}

/** Addresses of the picture an element shows, best one first: sites often put a shrunk copy on the page. */
export function pictureUrls(el: Element): string[] {
  const doc = el.ownerDocument;
  const urls: string[] = [];
  const add = (url: string | null | undefined) => {
    if (!url) return;
    const full = new URL(url, doc.baseURI);
    // Next.js keeps the address of the original in its own
    const original = full.pathname.endsWith("/_next/image") ? full.searchParams.get("url") : null;
    if (original) urls.push(new URL(original, full).href);
    urls.push(full.href);
  };
  if (el.localName === "img") {
    const img = el as HTMLImageElement;
    const sizes = [...img.srcset.matchAll(/(\S+)\s+([\d.]+)[wx](?:,|\s|$)/g)].sort((a, b) => Number(b[2]) - Number(a[2]));
    // Inside <picture> the browser may show something else than the list of the image itself
    if (!img.currentSrc || img.src === img.currentSrc || sizes.some(([, url]) => new URL(url!, doc.baseURI).href === img.currentSrc)) {
      add(sizes[0]?.[1]);
    }
    add(img.currentSrc || img.src);
  } else {
    add(/url\(["']?(.*?)["']?\)/.exec(getComputedStyle(el).backgroundImage)?.[1]);
  }
  return [...new Set(urls)];
}

const ENDINGS: Record<string, string> = { jpeg: "jpg", "svg+xml": "svg", "x-icon": "ico", "vnd.microsoft.icon": "ico" };

/** A name for the file: that of the picture on the website, or else what the element is called. */
export function pictureFileName(el: Element, mimeType: string, url = ""): string {
  const kind = mimeType.split("/")[1]?.split(";")[0] ?? "png";
  const fromUrl = /^https?:/.test(url) ? decodeURIComponentSafely(new URL(url).pathname.split("/").pop() ?? "").replace(/\.\w{2,5}$/, "") : "";
  const svg = el.closest("svg");
  const named = svg
    ? svg.getAttribute("aria-label") || svg.querySelector("title")?.textContent || svg.id || "icon"
    : fromUrl || el.getAttribute("alt") || "image";
  const clean = named.trim().replace(/[^\p{L}\p{M}\p{N}._ -]+/gu, "").trim().replace(/\s+/g, "-").replace(/^\.+/, "").slice(0, 60);
  return `${clean || "image"}.${ENDINGS[kind] ?? kind}`;
}

function decodeURIComponentSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
