/**
 * Colori e misure dell'app, gli stessi token del sito (`globals.css`):
 * superfici calde, accento arancio, verde per il positivo.
 */
import { Appearance, useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";

const light = {
  surface: "#fdf4ec",
  surface1: "#ffffff",
  surface2: "#fbeee3",
  surface3: "#fde8dc",
  border: "#f3e4d7",
  borderStrong: "#e4d1c0",
  ink: "#1f1a17",
  inkSecondary: "#574e48",
  inkMuted: "#8c8178",
  accent: "#c4461a",
  accentSoft: "#fde2d3",
  accentInk: "#9c3714",
  good: "#1c7a52",
  goodSoft: "#d8f0e3",
  warning: "#6e5410",
  warningSoft: "#fbeca8",
  critical: "#c4461a",
  criticalSoft: "#fbdccf",
  onAccent: "#ffffff",
};

export type Palette = typeof light;

const dark: Palette = {
  surface: "#171310",
  surface1: "#221b17",
  surface2: "#2a211c",
  surface3: "#38261c",
  border: "#342a24",
  borderStrong: "#4a3c33",
  ink: "#f7efe8",
  inkSecondary: "#bfb2a7",
  inkMuted: "#918377",
  accent: "#f4794f",
  accentSoft: "#3d2519",
  accentInk: "#ffd2bf",
  good: "#4cb98a",
  goodSoft: "#15321f",
  warning: "#e3c05a",
  warningSoft: "#3a3011",
  critical: "#f4794f",
  criticalSoft: "#3d2519",
  onAccent: "#ffffff",
};

/** Colori dei Pocket: sfondo tenue e inchiostro, come sul sito. */
const POCKET_TONES = [
  { bg: "#fbe2d2", ink: "#8a3a1c" },
  { bg: "#e7e2fb", ink: "#3f2f8c" },
  { bg: "#d9e9fa", ink: "#1b5784" },
  { bg: "#fbebc2", ink: "#6e5410" },
  { bg: "#fbdce8", ink: "#8a2f54" },
  { bg: "#d8f0df", ink: "#1c6b45" },
  { bg: "#fde5c9", ink: "#8a5416" },
] as const;

/** Tono stabile per un Pocket: lo stesso id da sempre lo stesso colore. */
export function pocketTone(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return POCKET_TONES[hash % POCKET_TONES.length]!;
}

export const radius = { card: 20, pill: 999, field: 14 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export function usePalette(): Palette {
  return useColorScheme() === "dark" ? dark : light;
}

/** Scelta del tema, come il selettore del sito: chiaro, scuro o quello del sistema. */
export const THEMES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEMES)[number];

// Come sul sito (localStorage del browser) la scelta vale per il dispositivo.
const THEME_KEY = "pocketly-theme";
let themePreference: ThemePreference = "system";

function applyTheme(theme: ThemePreference) {
  // "unspecified" toglie la forzatura e torna a seguire il sistema.
  Appearance.setColorScheme(theme === "system" ? "unspecified" : theme);
}

/** Legge la scelta salvata e la applica: si chiama all'avvio, prima di mostrare l'app. */
export async function loadThemePreference(): Promise<void> {
  try {
    const stored = await SecureStore.getItemAsync(THEME_KEY);
    themePreference = stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    themePreference = "system";
  }
  applyTheme(themePreference);
}

export function currentThemePreference(): ThemePreference {
  return themePreference;
}

/** Applica subito il tema scelto e lo ricorda per i prossimi avvii. */
export async function saveThemePreference(theme: ThemePreference): Promise<void> {
  themePreference = theme;
  applyTheme(theme);
  if (theme === "system") await SecureStore.deleteItemAsync(THEME_KEY);
  else await SecureStore.setItemAsync(THEME_KEY, theme);
}
