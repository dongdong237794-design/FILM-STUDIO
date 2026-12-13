/**
 * Camera-body skins. The film you load decides which body the camera wears:
 * colours, materials, screen bezel and shutter finish follow the maker, so a
 * Fujifilm roll sits in a graphite-and-silver body, Kodak in black and yellow,
 * Polaroid in a white body, and so on. These are colour schemes only, not
 * reproductions of any maker's logo.
 */
export interface BodySkin {
  id: "fuji" | "kodak" | "leica" | "polaroid" | "cinestill" | "studio";
  /** Light-bodied cameras flip the control plate to dark-on-light text. */
  light: boolean;
  /** Text engraved on the top plate. */
  wordmark: string;
  /** Wordmark letter spacing in em. */
  tracking: number;
  /** Shutter button finish. */
  shutter: "chrome" | "black" | "silver";
  /** CSS custom properties applied to the camera root. */
  vars: Record<string, string>;
}

const brushed = (a: string, b: string, c: string) =>
  `repeating-linear-gradient(90deg, rgba(255,255,255,.10) 0 1px, rgba(0,0,0,.05) 1px 2px), linear-gradient(180deg, ${a} 0%, ${b} 55%, ${c} 100%)`;

export const SKINS: Record<BodySkin["id"], BodySkin> = {
  // Graphite body, brushed-silver top plate, thin bezel, green accent.
  fuji: {
    id: "fuji",
    light: false,
    wordmark: "FUJIFILM",
    tracking: 0.22,
    shutter: "chrome",
    vars: {
      "--sk-body": "#151618",
      "--sk-top": brushed("#e4e6e8", "#b4b7bb", "#d3d5d8"),
      "--sk-top-ink": "#16171a",
      "--sk-plate": "linear-gradient(180deg,#232427,#1a1b1d)",
      "--sk-ink": "#eceded",
      "--sk-dim": "#8b8e94",
      "--sk-accent": "#3fb68b",
      "--sk-line": "rgba(255,255,255,.12)",
      "--sk-bezel": "linear-gradient(180deg,#2a2b2e,#0d0d0e)",
      "--sk-bezel-pad": "6px",
      "--sk-radius": "16px",
      "--sk-btn": "rgba(255,255,255,.07)",
    },
  },
  // Black body, yellow top plate, red accent, thick bezel.
  kodak: {
    id: "kodak",
    light: false,
    wordmark: "KODAK",
    tracking: 0.3,
    shutter: "black",
    vars: {
      "--sk-body": "#171614",
      "--sk-top": "linear-gradient(180deg,#f7c92a 0%,#e9ae06 100%)",
      "--sk-top-ink": "#1d1403",
      "--sk-plate": "linear-gradient(180deg,#252320,#1b1a18)",
      "--sk-ink": "#f4efe1",
      "--sk-dim": "#a29b86",
      "--sk-accent": "#e0392a",
      "--sk-line": "rgba(255,240,200,.14)",
      "--sk-bezel": "linear-gradient(180deg,#0e0d0c,#050505)",
      "--sk-bezel-pad": "10px",
      "--sk-radius": "12px",
      "--sk-btn": "rgba(255,240,200,.08)",
    },
  },
  // Black-chrome body, polished top plate, minimal bezel, red accent.
  leica: {
    id: "leica",
    light: false,
    wordmark: "LEICA",
    tracking: 0.42,
    shutter: "chrome",
    vars: {
      "--sk-body": "#0f0f10",
      "--sk-top": brushed("#f0f0f0", "#bdbdbd", "#e2e2e2"),
      "--sk-top-ink": "#101010",
      "--sk-plate": "linear-gradient(180deg,#1c1c1d,#141415)",
      "--sk-ink": "#ededed",
      "--sk-dim": "#8a8a8d",
      "--sk-accent": "#d1232c",
      "--sk-line": "rgba(255,255,255,.10)",
      "--sk-bezel": "#050505",
      "--sk-bezel-pad": "3px",
      "--sk-radius": "6px",
      "--sk-btn": "rgba(255,255,255,.06)",
    },
  },
  // White body like a compact instant camera, silver shutter, orange accent.
  polaroid: {
    id: "polaroid",
    light: true,
    wordmark: "POLAROID",
    tracking: 0.2,
    shutter: "silver",
    vars: {
      "--sk-body": "#e9e8e3",
      "--sk-top": "linear-gradient(180deg,#faf9f6,#ebe9e3)",
      "--sk-top-ink": "#2a2a29",
      "--sk-plate": "linear-gradient(180deg,#f3f2ee,#e4e2dc)",
      "--sk-ink": "#2a2a29",
      "--sk-dim": "#8a877e",
      "--sk-accent": "#ee7a26",
      "--sk-line": "rgba(0,0,0,.12)",
      "--sk-bezel": "linear-gradient(180deg,#2b2b2b,#141414)",
      "--sk-bezel-pad": "12px",
      "--sk-radius": "28px",
      "--sk-btn": "rgba(0,0,0,.06)",
    },
  },
  // Matte black, tungsten-orange accent.
  cinestill: {
    id: "cinestill",
    light: false,
    wordmark: "CINESTILL",
    tracking: 0.26,
    shutter: "black",
    vars: {
      "--sk-body": "#0c0c0e",
      "--sk-top": "linear-gradient(180deg,#26201c,#17120f)",
      "--sk-top-ink": "#f2dcc6",
      "--sk-plate": "linear-gradient(180deg,#1b1b1e,#121214)",
      "--sk-ink": "#f2e8de",
      "--sk-dim": "#908378",
      "--sk-accent": "#ea6a2e",
      "--sk-line": "rgba(255,200,160,.14)",
      "--sk-bezel": "linear-gradient(180deg,#1b1511,#050505)",
      "--sk-bezel-pad": "8px",
      "--sk-radius": "14px",
      "--sk-btn": "rgba(255,200,160,.08)",
    },
  },
  // Studio: the neutral dark control plate used for reference tones and imported looks.
  studio: {
    id: "studio",
    light: false,
    wordmark: "FILM STUDIO",
    tracking: 0.3,
    shutter: "chrome",
    vars: {
      "--sk-body": "#0a0a0b",
      "--sk-top": "linear-gradient(180deg,#121214,#0a0a0b)",
      "--sk-top-ink": "#f1f1f2",
      "--sk-plate": "linear-gradient(180deg,#2b2b2d,#222224)",
      "--sk-ink": "#f2f2f3",
      "--sk-dim": "#8e8e93",
      "--sk-accent": "#f2643a",
      "--sk-line": "rgba(255,255,255,.12)",
      "--sk-bezel": "linear-gradient(180deg,#1c1c1e,#050505)",
      "--sk-bezel-pad": "6px",
      "--sk-radius": "20px",
      "--sk-btn": "rgba(255,255,255,.07)",
    },
  },
};

export function skinFor(maker: string): BodySkin {
  const m = maker.toLowerCase();
  if (m.includes("fuji")) return SKINS.fuji;
  if (m.includes("kodak")) return SKINS.kodak;
  if (m.includes("leica")) return SKINS.leica;
  if (m.includes("polaroid")) return SKINS.polaroid;
  if (m.includes("cinestill")) return SKINS.cinestill;
  return SKINS.studio;
}

/**
 * Colours for the screens that show your pictures (contact sheet, viewer, editor).
 * Light bodies such as the instant camera keep their top plate but give the picture
 * area a dark ground, so tone and contrast are judged on a neutral surface.
 */
export function screenVars(skin: BodySkin): Record<string, string> {
  if (!skin.light) return skin.vars;
  return {
    ...skin.vars,
    "--sk-body": "#1b1a18",
    "--sk-plate": "linear-gradient(180deg,#262523,#1c1b19)",
    "--sk-ink": "#efede6",
    "--sk-dim": "#9a978c",
    "--sk-line": "rgba(255,255,255,.12)",
    "--sk-btn": "rgba(255,255,255,.07)",
  };
}
