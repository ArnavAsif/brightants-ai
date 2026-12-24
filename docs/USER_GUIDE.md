# Tweako — Visual Editing, AI & Collaboration Guide

## Manual Visual Editing

1. Click the Tweako icon in the toolbar, choose a place with **Panel position** (right, left, under the page or a separate window) if you want the controls to stay open while you click on the page, then **Start editing** to activate isolated Shadow DOM overlays on the current tab.
2. Hover any supported website element to preview its bounding box and click to select it.
   - `Shift + Click` selects multiple elements.
   - `Double-Click` starts inline text editing while preserving nested icons, spans, and event handlers.
   - `Alt + Up / Down / Left / Right` navigates parent, child, and sibling elements.
   - `Ctrl/Cmd + Z` and `Ctrl/Cmd + Y` undo and redo logical transactions.
3. **Select** lets you pick elements. **Deselect** lets go of the element, so that links and buttons on the page work as usual. Edits stay in both.
4. Drag the corner handle to resize (`Shift` locks aspect ratio). Dragging respects Flex/Grid containers instead of blindly forcing `position: absolute`.

## Properties Panel

Edits are sorted into four tabs: Content, Style, Layout and Advanced. Every edit records original inline & computed values for clean per-property, per-element, or full-page reset.

## Component & Section Builder

- **22 Elements**: Heading, Paragraph, Button, Link, Image, Icon, Badge, Divider, Spacer, Container, Flex Container, Grid Container, Card, List, Video, Input, Textarea, Select, Checkbox, Radio, Accordion, Tabs.
- **17 Responsive Sections**: Hero, Features, Services, About, Testimonials, Pricing, FAQ, CTA, Product Showcase, Product Grid, Gallery, Team, Statistics, Newsletter, Contact, Header, Footer.
- Sections inherit the active website's automatically extracted `DesignSystemProfile` tokens. Interactive Accordions and Tabs use bundled, CSP-safe behavior modules (zero `eval()`). Forms that require server endpoints (Newsletter, Contact) are visibly labeled as visual mockups.

## Design Without CSS Words

- **Style**: a font list (this page, most devices, Google Fonts, or type a name), color pickers, border line, thickness and color, shadow with intensity, blur, brightness and more. A slider shows its effect on the page while it moves.
- **Layout**: place an element left, center or right, nudge it, swap it with its neighbour, set its size, and arrange what is inside it.
- **Content** on an SVG: its colors, line thickness and size.
- The plain CSS values are under **Advanced**, "All values (for developers)".

## Responsive Editing

Select a viewport preset (`1920px`, `1440px`, `1280px`, `1024px`, `768px`, `430px`, `390px`, `375px`, or custom) in the **Resp** tab. Any style edit made while a breakpoint is active writes a scoped `@media` rule without overwriting global styles, and runs a responsive audit detecting horizontal overflow, oversized images, and small mobile touch targets.

## Voice Editing

- **Voice Editing** supports English (`en-US`) and Bangla (`bn-BD`), requests microphone permission only on click, and displays the transcript for review before applying changes.

## Code Export

Export changes in 12 formats: HTML, CSS, Responsive CSS, JSON Patch, React JSX, React TSX, Next.js, Tailwind CSS, Shopify Liquid (with valid `{% schema %}`, settings, blocks, and presets), Vue SFC, Structured Revision Report, and Unified Diff. All outputs clearly label whether they are `inferred-reconstruction` or `verified-source-patch`.
