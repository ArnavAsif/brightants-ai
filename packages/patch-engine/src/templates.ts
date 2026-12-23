import type {
  DesignSystemProfile,
  ElementType,
  SectionType,
} from "@webmorph/shared-schema";
import { buildSafeIconSvg } from "./icons.js";

export interface DesignTokens {
  primary: string;
  secondary: string;
  bg: string;
  surface: string;
  text: string;
  mutedText: string;
  border: string;
  fontFamily: string;
  radius: string;
  shadow: string;
}

export function resolveDesignTokens(profile?: DesignSystemProfile | null): DesignTokens {
  return {
    primary: profile?.colors.primary[0] ?? "#2563eb",
    secondary: profile?.colors.secondary[0] ?? "#0f172a",
    bg: profile?.colors.backgrounds[0] ?? "#ffffff",
    surface: profile?.cardStyles[0]?.backgroundColor ?? "#f8fafc",
    text: profile?.colors.text[0] ?? "#0f172a",
    mutedText: profile?.colors.text[1] ?? "#475569",
    border: profile?.colors.borders[0] ?? "#e2e8f0",
    fontFamily: profile?.typography.bodyFont.fontFamily ?? "system-ui, -apple-system, sans-serif",
    radius: profile?.borderRadii[0]?.value ?? "10px",
    shadow: profile?.shadows[0]?.value ?? "0 4px 16px rgba(15, 23, 42, 0.08)",
  };
}

/** Text from the user or the AI goes into markup below, so it must stay text. */
const asText = (value?: string): string | undefined =>
  value?.trim().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function buildElementHtml(
  elementType: ElementType,
  text?: string,
  profile?: DesignSystemProfile | null,
): { html: string; attachBehavior?: "accordion" | "tabs" } {
  const t = resolveDesignTokens(profile);
  const label = asText(text);

  switch (elementType) {
    case "heading":
      return {
        html: `<h2 style="font-family:${t.fontFamily};color:${t.text};font-size:2rem;font-weight:700;line-height:1.2;margin:0 0 12px 0">${label || "New Section Heading"}</h2>`,
      };
    case "paragraph":
      return {
        html: `<p style="font-family:${t.fontFamily};color:${t.mutedText};font-size:1rem;line-height:1.6;margin:0 0 12px 0">${label || "Edit this paragraph to add clear, concise copy aligned with your page."}</p>`,
      };
    case "button":
      return {
        html: `<button type="button" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 20px;background:${t.primary};color:#ffffff;border:none;border-radius:${t.radius};font-family:${t.fontFamily};font-weight:600;cursor:pointer">${label || "Get Started"}</button>`,
      };
    case "link":
      return {
        html: `<a href="#section" style="color:${t.primary};font-family:${t.fontFamily};text-decoration:underline;font-weight:500">${label || "Learn more"}</a>`,
      };
    case "image":
      return {
        html: `<img src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='360' viewBox='0 0 640 360'%3E%3Crect width='640' height='360' fill='%23e2e8f0'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' fill='%23475569' font-family='sans-serif' font-size='20'%3EReplace Image%3C/text%3E%3C/svg%3E" alt="${label || "Placeholder visual"}" style="display:block;max-width:100%;height:auto;border-radius:${t.radius}" />`,
      };
    case "icon":
      return {
        html: `<span style="display:inline-flex;align-items:center;color:${t.primary}">${buildSafeIconSvg(label || "sparkles", { size: 20 })}</span>`,
      };
    case "badge":
      return {
        html: `<span style="display:inline-flex;align-items:center;padding:4px 10px;border-radius:9999px;font-size:0.75rem;font-weight:600;background:${t.surface};color:${t.primary};border:1px solid ${t.border};font-family:${t.fontFamily}">${label || "New"}</span>`,
      };
    case "divider":
      return {
        html: `<hr style="border:none;border-top:1px solid ${t.border};margin:20px 0;width:100%" />`,
      };
    case "spacer":
      return {
        html: `<div aria-hidden="true" style="height:32px;width:100%"></div>`,
      };
    case "container":
      return {
        html: `<div style="max-width:1200px;margin:0 auto;padding:24px;font-family:${t.fontFamily}"><p style="margin:0;color:${t.mutedText}">${label || "Container block"}</p></div>`,
      };
    case "flex-container":
      return {
        html: `<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;padding:16px"><div style="flex:1 1 200px;padding:16px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}">Item 1</div><div style="flex:1 1 200px;padding:16px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}">Item 2</div></div>`,
      };
    case "grid-container":
      return {
        html: `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;padding:16px"><div style="padding:16px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}">Grid 1</div><div style="padding:16px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}">Grid 2</div><div style="padding:16px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}">Grid 3</div></div>`,
      };
    case "card":
      return {
        html: `<article style="padding:24px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius};box-shadow:${t.shadow};font-family:${t.fontFamily}"><h3 style="margin:0 0 8px 0;color:${t.text};font-size:1.125rem;font-weight:600">${label || "Card Title"}</h3><p style="margin:0;color:${t.mutedText};font-size:0.95rem;line-height:1.5">Supporting description for this card component.</p></article>`,
      };
    case "list":
      return {
        html: `<ul style="margin:0;padding-left:20px;color:${t.text};font-family:${t.fontFamily};line-height:1.7"><li>First list item</li><li>Second list item</li><li>Third list item</li></ul>`,
      };
    case "video":
      return {
        html: `<div style="position:relative;padding:32px;text-align:center;background:${t.surface};border:1px dashed ${t.border};border-radius:${t.radius};color:${t.mutedText};font-family:${t.fontFamily}">Video container (set valid video source URL)</div>`,
      };
    case "input":
      return {
        html: `<input type="text" placeholder="${label || "Enter value..."}" aria-label="${label || "Text input"}" style="padding:10px 12px;border:1px solid ${t.border};border-radius:${t.radius};font-family:${t.fontFamily};color:${t.text};background:${t.bg}" />`,
      };
    case "textarea":
      return {
        html: `<textarea rows="3" placeholder="${label || "Enter message..."}" aria-label="${label || "Textarea"}" style="padding:10px 12px;border:1px solid ${t.border};border-radius:${t.radius};font-family:${t.fontFamily};color:${t.text};background:${t.bg};width:100%"></textarea>`,
      };
    case "select":
      return {
        html: `<select aria-label="${label || "Select option"}" style="padding:10px 12px;border:1px solid ${t.border};border-radius:${t.radius};font-family:${t.fontFamily};color:${t.text};background:${t.bg}"><option>Option 1</option><option>Option 2</option></select>`,
      };
    case "checkbox":
      return {
        html: `<label style="display:inline-flex;align-items:center;gap:8px;font-family:${t.fontFamily};color:${t.text}"><input type="checkbox" /> <span>${label || "Accept terms"}</span></label>`,
      };
    case "radio":
      return {
        html: `<label style="display:inline-flex;align-items:center;gap:8px;font-family:${t.fontFamily};color:${t.text}"><input type="radio" name="wm-radio" /> <span>${label || "Option A"}</span></label>`,
      };
    case "accordion":
      return {
        attachBehavior: "accordion",
        html: `<div style="border:1px solid ${t.border};border-radius:${t.radius};overflow:hidden;font-family:${t.fontFamily}"><div data-wm-accordion-item="true" style="border-bottom:1px solid ${t.border}"><button type="button" data-wm-accordion-trigger="true" aria-expanded="true" style="width:100%;display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:${t.surface};color:${t.text};border:none;font-weight:600;cursor:pointer;text-align:left"><span>${label || "How does this work?"}</span><span>+</span></button><div data-wm-accordion-panel="true" style="padding:14px 16px;color:${t.mutedText};background:${t.bg}">Expandable accordion panel content powered by a bundled, CSP-safe behavior module.</div></div></div>`,
      };
    case "tabs":
      return {
        attachBehavior: "tabs",
        html: `<div style="border:1px solid ${t.border};border-radius:${t.radius};padding:16px;font-family:${t.fontFamily}"><div role="tablist" style="display:flex;gap:8px;border-bottom:1px solid ${t.border};padding-bottom:8px;margin-bottom:12px"><button type="button" role="tab" aria-selected="true" aria-controls="wm-tab-1" style="padding:6px 12px;border:1px solid ${t.border};border-radius:6px;background:${t.primary};color:#fff;cursor:pointer">Overview</button><button type="button" role="tab" aria-selected="false" aria-controls="wm-tab-2" style="padding:6px 12px;border:1px solid ${t.border};border-radius:6px;background:${t.surface};color:${t.text};cursor:pointer">Details</button></div><div id="wm-tab-1" role="tabpanel" style="color:${t.mutedText}">Overview tab panel content.</div><div id="wm-tab-2" role="tabpanel" hidden style="color:${t.mutedText}">Detailed specifications tab panel content.</div></div>`,
      };
  }
}

export function buildSectionHtml(
  sectionType: SectionType,
  options: {
    title?: string;
    subtitle?: string;
    isVisualMockup?: boolean;
    backendNote?: string;
  },
  profile?: DesignSystemProfile | null,
): { html: string; attachBehavior?: "accordion" | "tabs"; requiresBackend: boolean; backendNote?: string } {
  const t = resolveDesignTokens(profile);
  const title = asText(options.title);
  const subtitle = asText(options.subtitle);

  const wrap = (inner: string, requiresBackend = false, note?: string) => ({
    html: `<section data-webmorph-section="${sectionType}"${requiresBackend || options.isVisualMockup ? ' data-webmorph-mockup="true"' : ""} style="padding:64px 24px;background:${t.bg};color:${t.text};font-family:${t.fontFamily}"><div style="max-width:1160px;margin:0 auto">${inner}${
      requiresBackend
        ? `<p style="margin:16px 0 0 0;font-size:0.75rem;color:${t.mutedText}">Visual mockup — ${asText(note) ?? "connect a backend endpoint to persist submissions."}</p>`
        : ""
    }</div></section>`,
    requiresBackend,
    backendNote: note,
  });

  switch (sectionType) {
    case "hero":
      return wrap(
        `<div style="text-align:center;max-width:760px;margin:0 auto"><h1 style="font-size:clamp(2rem,4vw,3.25rem);font-weight:800;line-height:1.1;margin:0 0 16px 0;color:${t.text}">${title || "Build Faster With Precision"}</h1><p style="font-size:1.125rem;color:${t.mutedText};line-height:1.6;margin:0 0 28px 0">${subtitle || "Launch polished experiences tailored to your existing brand system."}</p><div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center"><a href="#get-started" style="display:inline-flex;align-items:center;gap:8px;padding:12px 24px;background:${t.primary};color:#ffffff;border-radius:${t.radius};font-weight:600;text-decoration:none">Get Started ${buildSafeIconSvg("arrow-right", { size: 16 })}</a><a href="#learn-more" style="display:inline-flex;align-items:center;padding:12px 24px;background:${t.surface};color:${t.text};border:1px solid ${t.border};border-radius:${t.radius};font-weight:600;text-decoration:none">Learn More</a></div></div>`,
      );
    case "testimonials":
      return wrap(
        `<h2 style="font-size:2rem;font-weight:700;text-align:center;margin:0 0 10px 0">${title || "Trusted by Modern Teams"}</h2><p style="text-align:center;color:${t.mutedText};margin:0 0 36px 0">${subtitle || "See how teams ship client revisions in minutes instead of days."}</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px">${[
          ["Sarah Chen", "Design Lead", "We reviewed and finalized every landing page revision live on our client call."],
          ["Arif Rahman", "Agency Founder", "The exported Next.js components matched our design tokens immediately."],
          ["Elena Kovacs", "Product Manager", "Safe undo and before/after comparisons made stakeholder sign-off effortless."],
        ]
          .map(
            ([name, role, quote]) =>
              `<blockquote style="margin:0;padding:24px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius};box-shadow:${t.shadow}"><p style="margin:0 0 16px 0;color:${t.text};line-height:1.6">“${quote}”</p><footer style="font-size:0.875rem;color:${t.mutedText}"><strong style="color:${t.text}">${name}</strong> — ${role}</footer></blockquote>`,
          )
          .join("")}</div>`,
      );
    case "pricing":
      return wrap(
        `<h2 style="font-size:2rem;font-weight:700;text-align:center;margin:0 0 10px 0">${title || "Simple, Transparent Pricing"}</h2><p style="text-align:center;color:${t.mutedText};margin:0 0 36px 0">${subtitle || "Choose the plan that fits your workflow."}</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px">${[
          ["Starter", "$29/mo", false, ["Visual live editing", "Clean HTML/CSS export", "5 saved projects"]],
          ["Pro", "$79/mo", true, ["AI design assistant", "Framework & Liquid export", "Unlimited revisions"]],
          ["Agency", "$199/mo", false, ["Client meeting mode", "Local source sync & MCP", "Priority support"]],
        ]
          .map(
            ([plan, price, featured, perks]) =>
              `<div style="padding:28px;background:${t.surface};border:${featured ? `2px solid ${t.primary}` : `1px solid ${t.border}`};border-radius:${t.radius};box-shadow:${t.shadow};display:flex;flex-direction:column;gap:14px"><h3 style="margin:0;font-size:1.25rem;font-weight:700">${plan}</h3><div style="font-size:2rem;font-weight:800;color:${t.text}">${price}</div><ul style="list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:8px;color:${t.mutedText}">${(perks as string[]).map((p) => `<li style="display:flex;align-items:center;gap:8px">${buildSafeIconSvg("check", { size: 15, color: t.primary })}<span>${p}</span></li>`).join("")}</ul><button type="button" style="margin-top:auto;padding:10px 16px;border-radius:${t.radius};border:${featured ? "none" : `1px solid ${t.border}`};background:${featured ? t.primary : t.bg};color:${featured ? "#fff" : t.text};font-weight:600;cursor:pointer">Choose ${plan}</button></div>`,
          )
          .join("")}</div>`,
      );
    case "faq":
      return {
        ...wrap(
          `<h2 style="font-size:2rem;font-weight:700;text-align:center;margin:0 0 28px 0">${title || "Frequently Asked Questions"}</h2><div style="max-width:780px;margin:0 auto;display:flex;flex-direction:column;gap:12px">${[
            ["Does this modify our live production site automatically?", "No. Changes remain local previews until you explicitly export or apply approved patches to your source code."],
            ["Are animations and existing interactions preserved?", "Yes. Targeted DOM updates preserve existing event handlers, forms, and timelines."],
            ["Can we export clean component code?", "Yes. Export HTML, CSS, React/Next.js, Tailwind, Vue, or Shopify Liquid."],
          ]
            .map(
              ([q, a], idx) =>
                `<div data-wm-accordion-item="true" style="border:1px solid ${t.border};border-radius:${t.radius};overflow:hidden"><button type="button" data-wm-accordion-trigger="true" aria-expanded="${idx === 0 ? "true" : "false"}" style="width:100%;display:flex;justify-content:space-between;align-items:center;padding:16px 20px;background:${t.surface};color:${t.text};border:none;font-weight:600;text-align:left;cursor:pointer"><span>${q}</span>${buildSafeIconSvg("chevron-down", { size: 16 })}</button><div data-wm-accordion-panel="true"${idx === 0 ? "" : " hidden"} style="padding:16px 20px;color:${t.mutedText};background:${t.bg};line-height:1.6">${a}</div></div>`,
            )
            .join("")}</div>`,
        ),
        attachBehavior: "accordion" as const,
      };
    case "cta":
      return wrap(
        `<div style="padding:40px 32px;background:${t.primary};color:#ffffff;border-radius:${t.radius};text-align:center"><h2 style="margin:0 0 12px 0;font-size:2rem;font-weight:700">${title || "Ready to Elevate Your Website?"}</h2><p style="margin:0 0 24px 0;opacity:0.9">${subtitle || "Start iterating live with zero friction."}</p><a href="#start" style="display:inline-flex;align-items:center;gap:8px;padding:12px 24px;background:#ffffff;color:${t.primary};border-radius:${t.radius};font-weight:700;text-decoration:none">Get Started ${buildSafeIconSvg("arrow-up-right", { size: 16 })}</a></div>`,
      );
    case "newsletter":
      return wrap(
        `<div style="max-width:600px;margin:0 auto;text-align:center"><h2 style="margin:0 0 10px 0;font-size:1.75rem;font-weight:700">${title || "Stay in the Loop"}</h2><p style="margin:0 0 20px 0;color:${t.mutedText}">${subtitle || "Monthly product updates and design tips."}</p><form style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center"><input type="email" placeholder="you@company.com" aria-label="Email address" style="flex:1 1 240px;padding:10px 14px;border:1px solid ${t.border};border-radius:${t.radius}" /><button type="submit" style="padding:10px 20px;background:${t.primary};color:#fff;border:none;border-radius:${t.radius};font-weight:600;cursor:pointer">Subscribe</button></form></div>`,
        true,
        options.backendNote ?? "Newsletter form requires a backend mailing list handler.",
      );
    case "contact":
      return wrap(
        `<div style="max-width:640px;margin:0 auto"><h2 style="margin:0 0 10px 0;font-size:1.875rem;font-weight:700">${title || "Contact Us"}</h2><p style="margin:0 0 24px 0;color:${t.mutedText}">${subtitle || "Send us a message and our team will respond shortly."}</p><form style="display:grid;gap:14px"><input type="text" placeholder="Your name" aria-label="Your name" style="padding:10px 14px;border:1px solid ${t.border};border-radius:${t.radius}" /><input type="email" placeholder="Email address" aria-label="Email address" style="padding:10px 14px;border:1px solid ${t.border};border-radius:${t.radius}" /><textarea rows="4" placeholder="How can we help?" aria-label="Message" style="padding:10px 14px;border:1px solid ${t.border};border-radius:${t.radius}"></textarea><button type="submit" style="justify-self:start;padding:10px 22px;background:${t.primary};color:#fff;border:none;border-radius:${t.radius};font-weight:600;cursor:pointer">Send Message</button></form></div>`,
        true,
        options.backendNote ?? "Contact form requires a backend API endpoint for submission.",
      );
    case "statistics":
      return wrap(
        `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:20px;text-align:center">${[
          ["99.9%", "Uptime SLA"],
          ["10x", "Faster Client Sign-Off"],
          ["50k+", "Live Edits Shipped"],
          ["24/7", "Global Support"],
        ]
          .map(
            ([val, lbl]) =>
              `<div style="padding:24px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius}"><div style="font-size:2rem;font-weight:800;color:${t.primary}">${val}</div><div style="margin-top:6px;color:${t.mutedText};font-size:0.9rem">${lbl}</div></div>`,
          )
          .join("")}</div>`,
      );
    case "header":
      return {
        html: `<header data-webmorph-section="header" style="padding:16px 24px;background:${t.bg};border-bottom:1px solid ${t.border};font-family:${t.fontFamily}"><div style="max-width:1160px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px"><strong style="font-size:1.125rem;color:${t.text}">${title || "Brand"}</strong><nav aria-label="Primary" style="display:flex;gap:20px;align-items:center"><a href="#features" style="color:${t.mutedText};text-decoration:none">Features</a><a href="#pricing" style="color:${t.mutedText};text-decoration:none">Pricing</a><a href="#contact" style="padding:8px 16px;background:${t.primary};color:#fff;border-radius:${t.radius};text-decoration:none;font-weight:600">Contact</a></nav></div></header>`,
        requiresBackend: false,
      };
    case "footer":
      return {
        html: `<footer data-webmorph-section="footer" style="padding:40px 24px;background:${t.surface};border-top:1px solid ${t.border};color:${t.mutedText};font-family:${t.fontFamily}"><div style="max-width:1160px;margin:0 auto;display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px"><div><strong style="color:${t.text}">${title || "Brand"}</strong><p style="margin:6px 0 0 0;font-size:0.875rem">${subtitle || "All rights reserved."}</p></div><div style="display:flex;gap:16px;font-size:0.875rem"><a href="#privacy" style="color:${t.mutedText};text-decoration:none">Privacy</a><a href="#terms" style="color:${t.mutedText};text-decoration:none">Terms</a></div></div></footer>`,
        requiresBackend: false,
      };
    default: {
      const label = sectionType
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
      return wrap(
        `<h2 style="font-size:2rem;font-weight:700;margin:0 0 10px 0">${title || label}</h2><p style="color:${t.mutedText};margin:0 0 28px 0">${subtitle || `Responsive ${label.toLowerCase()} section adapted to your website's design tokens.`}</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px">${[1, 2, 3]
          .map(
            (n) =>
              `<div style="padding:24px;background:${t.surface};border:1px solid ${t.border};border-radius:${t.radius};box-shadow:${t.shadow}"><h3 style="margin:0 0 8px 0;font-size:1.125rem;color:${t.text}">${label} Item ${n}</h3><p style="margin:0;color:${t.mutedText};line-height:1.5">Structured, responsive card ready for visual or AI customization.</p></div>`,
          )
          .join("")}</div>`,
      );
    }
  }
}
