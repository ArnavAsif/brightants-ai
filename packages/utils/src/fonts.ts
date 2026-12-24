/** Popular families on Google Fonts, by the generic family that stands in until they are loaded. */
export const GOOGLE_FONTS: Record<"sans-serif" | "serif" | "cursive" | "monospace", string[]> = {
  "sans-serif":
    "Inter|Roboto|Open Sans|Montserrat|Poppins|Lato|Noto Sans|Nunito|Nunito Sans|Raleway|Ubuntu|Rubik|Work Sans|DM Sans|Manrope|Plus Jakarta Sans|Outfit|Figtree|Sora|Lexend|Urbanist|Space Grotesk|Archivo|Barlow|Mulish|Karla|Quicksand|Josefin Sans|Oswald|Bebas Neue|Anton|Kanit|Hind Siliguri|Noto Sans Bengali|Baloo Da 2|Anek Bangla".split("|"),
  serif:
    "Playfair Display|Merriweather|Lora|PT Serif|Noto Serif|Libre Baskerville|Cormorant Garamond|EB Garamond|Crimson Text|Bitter|DM Serif Display|Cinzel|Spectral|Fraunces|Abril Fatface|Noto Serif Bengali|Tiro Bangla".split("|"),
  cursive: "Pacifico|Dancing Script|Lobster|Caveat|Great Vibes|Satisfy|Shadows Into Light|Permanent Marker|Galada".split("|"),
  monospace: "Roboto Mono|JetBrains Mono|Fira Code|Source Code Pro|Space Mono|IBM Plex Mono".split("|"),
};

const KNOWN = new Set(Object.values(GOOGLE_FONTS).flat());

export const firstFamily = (css: string): string => (css.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");

/** Where Google serves the family a font-family value starts with; null when it is not one of the list above. */
export function googleFontUrl(css: string): string | null {
  const name = firstFamily(css);
  if (!KNOWN.has(name)) return null;
  // The older address skips weights a family does not have; the newer one refuses the whole request
  return `https://fonts.googleapis.com/css?family=${name.replaceAll(" ", "+")}:300,400,500,600,700,800,900&display=swap`;
}
