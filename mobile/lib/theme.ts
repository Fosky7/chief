import { useColorScheme } from "react-native";

export interface Palette {
  mode: "light" | "dark";
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  shadow: string;
  primary: string;
  onPrimary: string;
  accent: string;
  onAccent: string;
  danger: string;
}

const light: Palette = {
  mode: "light",
  background: "#FFFFFF",
  surface: "#F7F5FC",
  text: "#111418",
  muted: "#5B6470",
  border: "#E4DFF3",
  shadow: "#4C1D95",
  primary: "#5B21B6",
  onPrimary: "#FFFFFF",
  accent: "#F43F5E",
  onAccent: "#FFFFFF",
  danger: "#B42318",
};

const dark: Palette = {
  mode: "dark",
  background: "#0E0B16",
  surface: "#1A1626",
  text: "#F2F0FA",
  muted: "#A9A3C0",
  border: "#2F2942",
  shadow: "#000000",
  primary: "#A78BFA",
  onPrimary: "#140E24",
  accent: "#FF7A93",
  onAccent: "#140E24",
  danger: "#FF8A7A",
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 20 } as const;

/**
 * Chief brand tokens — the single source of truth for the violet primary
 * scale, the coral/magenta accents and the soft tint washes used across
 * cards, badges and the app icon artwork.
 */
export const brand = {
  /* Deep violet primary scale */
  violet50: "#F7F5FC",
  violet100: "#EFE8FB",
  violet200: "#DBCFF6",
  violet300: "#C4B5FD",
  violet400: "#A78BFA",
  violet500: "#7C3AED",
  violet600: "#6D28D9",
  violet700: "#5B21B6",
  violet800: "#4B1E9E",
  violet900: "#3B0F7A",
  /* Coral / magenta accents */
  coral: "#F43F5E",
  magenta: "#DB2777",
  rose: "#FB7185",
  /* Neutrals */
  ink: "#111418",
  slate: "#5B6470",
  line: "#E4DFF3",
  white: "#FFFFFF",
  /* Status + category hues (light theme) */
  emerald: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
  amber: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
  blue: { bg: "#E8F1FC", text: "#1A4FA8", border: "#C8DCF7" },
  coralTint: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
} as const;

/** Subtle background wash tints layered behind light screens. */
export const tints = {
  violet: "rgba(91, 33, 182, 0.07)",
  coral: "rgba(244, 63, 94, 0.07)",
  magenta: "rgba(219, 39, 119, 0.06)",
  emerald: "rgba(11, 107, 74, 0.07)",
} as const;

/** App icon artwork colours, shared by the generated assets. */
export const iconColors = {
  backgroundFrom: brand.violet600,
  backgroundTo: brand.violet900,
  glyph: brand.white,
  glyphShade: brand.violet100,
  tassel: brand.violet200,
  glow: "rgba(255, 255, 255, 0.16)",
} as const;

/** Colors for the phone's current light or dark setting. */
export function usePalette(): Palette {
  return useColorScheme() === "dark" ? dark : light;
}

export interface CategoryTint {
  bg: string;
  text: string;
  border: string;
}

/**
 * Soft category tints, one definition shared by every badge in the app.
 * Hues follow the website's --cat-* tokens (education blue, health emerald,
 * housing coral, utilities amber) with text colours contrast-checked on
 * their own fill, the same way src/contrast-fix.css restates the site.
 */
const categoryTints: Record<string, { light: CategoryTint; dark: CategoryTint }> = {
  education: {
    light: { bg: "#E8F1FC", text: "#1A4FA8", border: "#C8DCF7" },
    dark: { bg: "#15243D", text: "#9CC2FF", border: "#24406B" },
  },
  health: {
    light: { bg: "#E4F7EE", text: "#0B6B4A", border: "#BFE9D8" },
    dark: { bg: "#10291F", text: "#6FE0B2", border: "#1D4737" },
  },
  housing: {
    light: { bg: "#FDECE6", text: "#A63A1F", border: "#F8CFC0" },
    dark: { bg: "#34190F", text: "#FF9F86", border: "#4D271A" },
  },
  utilities: {
    light: { bg: "#FDF3E1", text: "#8A5A0B", border: "#F3DEB5" },
    dark: { bg: "#30240E", text: "#F5BC6A", border: "#4A371A" },
  },
};

const fallbackTint: { light: CategoryTint; dark: CategoryTint } = {
  light: { bg: "#EFE8FB", text: "#4B1E9E", border: "#DBCFF6" },
  dark: { bg: "#251B3E", text: "#C6B0FD", border: "#3A2A5E" },
};

/** Soft tinted pill colours for a bill category, readable on its own fill. */
export function categoryTint(category: string, mode: "light" | "dark"): CategoryTint {
  const key = (category ?? "").toLowerCase();
  const match = Object.keys(categoryTints).find((name) => key.includes(name));
  return (match ? categoryTints[match] : fallbackTint)[mode];
}

/** The category tint for the phone's current light or dark setting. */
export function useCategoryTint(category: string): CategoryTint {
  const palette = usePalette();
  return categoryTint(category, palette.mode);
}
