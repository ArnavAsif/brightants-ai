import {
  findChanged,
  nameElement,
  summarizeChanges,
  type ElementChange,
  type PatchEngine,
} from "@webmorph/patch-engine";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One part of the page with everything that changed in it. */
export interface ReportArea {
  title: string;
  changes: Omit<ElementChange, "ref">[];
}

export interface ChangeReport {
  title: string;
  url: string;
  createdAt: number;
  areas: (ReportArea & { before?: string; after?: string })[];
  asked: AskedOfAi[];
}

/** One request to the AI that is still part of the page. */
export interface AskedOfAi {
  prompt: string;
  answer: string;
}

export interface CaptureStart {
  title: string;
  url: string;
  pixelRatio: number;
  areas: ReportArea[];
  asked: AskedOfAi[];
  rects: (Rect | null)[];
}

/** Animations jump to their last frame and nothing is caught halfway. */
const STILL_CSS = `*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important}
.wm-scroll-hidden{opacity:1!important;transform:none!important}`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function imagesLoaded(): Promise<void> {
  const pending = [...document.images].filter((img) => !img.complete);
  const loaded = pending.map((img) => new Promise((resolve) => (img.onload = img.onerror = resolve)));
  await Promise.race([Promise.all(loaded), wait(2000)]);
  await wait(120);
}

/** Scrolls past everything once, so lazy images and scroll-in effects are in place. */
async function revealWholePage(): Promise<void> {
  const height = document.documentElement.scrollHeight;
  const step = Math.max(innerHeight * 0.8, height / 40);
  for (let y = 0; y < height; y += step) {
    window.scrollTo({ top: y, behavior: "instant" });
    await wait(50);
  }
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  await imagesLoaded();
}

/** The biggest block around the element that still fits on one screen, so a picture shows it in context. */
function areaAround(el: Element): Element {
  let area = el;
  for (let up = el.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
    if (up.getBoundingClientRect().height > innerHeight * 1.1) break;
    area = up;
  }
  return area;
}

function measure(el: Element): Rect | null {
  if (!el.isConnected) return null;
  const box = el.getBoundingClientRect();
  const x = Math.max(0, box.left + scrollX);
  const y = Math.max(0, box.top + scrollY);
  const width = Math.min(box.right + scrollX, document.documentElement.scrollWidth) - x;
  const height = Math.min(box.height, innerHeight * 1.5);
  return width > 1 && height > 1 ? { x, y, width, height } : null;
}

/**
 * Walks the page through the two states a report needs pictures of.
 * `hideEditor` must take the editor's own UI off the page and return a function that puts it back.
 */
export class ChangeReportCapture {
  private areas: Element[] = [];
  private restore: (() => void) | null = null;
  private watchdog: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly engine: PatchEngine,
    private readonly hideEditor: () => () => void,
  ) {}

  /** Leaves the page in its edited state, ready for the "after" pictures. Null when nothing differs. */
  async start(): Promise<CaptureStart | null> {
    this.end();
    const scroll = { left: scrollX, top: scrollY };
    const still = document.createElement("style");
    still.setAttribute("data-webmorph-ui", "true");
    still.textContent = STILL_CSS;
    const showEditor = this.hideEditor();
    document.documentElement.appendChild(still);
    this.restore = () => {
      this.engine.setCompareOriginalMode(false);
      still.remove();
      showEditor();
      window.scrollTo({ ...scroll, behavior: "instant" });
    };
    this.watch();
    await revealWholePage();

    const changes = summarizeChanges(this.engine);
    if (changes.length === 0) {
      this.end();
      return null;
    }

    const areaOf = new Map<ElementChange, Element>();
    const place = () => {
      for (const change of changes) {
        const el = areaOf.has(change) ? null : findChanged(this.engine, change.ref);
        if (el) areaOf.set(change, areaAround(el));
      }
    };
    place();
    // Removed elements can only be found on the original page
    this.engine.setCompareOriginalMode(true);
    place();
    const found = [...new Set(areaOf.values())];
    const outermost = (area: Element) => found.find((other) => other !== area && other.contains(area)) ?? area;
    const groups = new Map<Element, ElementChange[]>();
    for (const [change, area] of areaOf) {
      const key = outermost(area);
      groups.set(key, [...(groups.get(key) ?? []), change]);
    }
    const topOf = (el: Element) => (el.isConnected ? el.getBoundingClientRect().top : null);
    const originalTops = new Map([...groups.keys()].map((el) => [el, topOf(el)]));
    this.engine.setCompareOriginalMode(false);
    await imagesLoaded();

    const sorted = [...groups]
      .map(([area, list]) => ({ area, list, top: topOf(area) ?? originalTops.get(area) ?? 0 }))
      .sort((a, b) => a.top - b.top);
    this.areas = sorted.map((group) => group.area);
    this.watch();
    return {
      title: document.title,
      url: location.href,
      pixelRatio: devicePixelRatio,
      areas: sorted.map(({ area, list }) => ({
        title: nameElement(area),
        changes: list.map(({ name, items }) => ({ name, items })),
      })),
      asked: this.engine.history
        .getTransactions()
        .flatMap(({ aiPrompt, label }) => (aiPrompt ? [{ prompt: aiPrompt, answer: label }] : [])),
      rects: this.areas.map(measure),
    };
  }

  /** Switches the page to its original state for the "before" pictures. */
  async showOriginal(): Promise<(Rect | null)[]> {
    this.watch();
    this.engine.setCompareOriginalMode(true);
    await imagesLoaded();
    return this.areas.map(measure);
  }

  end(): void {
    clearTimeout(this.watchdog);
    this.restore?.();
    this.restore = null;
    this.areas = [];
  }

  /** If the browser stops the background script halfway, the user still gets the edited page back. */
  private watch(): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.end(), 30_000);
  }
}
