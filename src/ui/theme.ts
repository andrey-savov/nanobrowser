// The theme: system, light or dark, applied with Tailwind's `dark` class, plus contrast, font, font size,
// and light/dark theme presets with custom background, foreground, and accent overrides.
// public/theme-init.js applies the stored choices before first paint; this module keeps them current.
import type { Contrast, FontFamily, Settings, ThemePaletteConfig } from '@src/store/settings';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ThemePreset {
  id: string;
  label: string;
  background: string;
  foreground: string;
  accent: string;
}

export const LIGHT_PRESETS: readonly ThemePreset[] = [
  { id: 'default-light', label: 'Default Light', background: '#FFFFFF', foreground: '#0F1B2D', accent: '#0073DC' },
  {
    id: 'antigravity-light',
    label: 'Antigravity Light',
    background: '#FFFFFF',
    foreground: '#0A0A0C',
    accent: '#2F75C3',
  },
  { id: 'paper', label: 'Paper', background: '#FBF7F0', foreground: '#26231E', accent: '#B45309' },
  { id: 'solarized-light', label: 'Solarized Light', background: '#FDF6E3', foreground: '#586E75', accent: '#268BD2' },
];

export const DARK_PRESETS: readonly ThemePreset[] = [
  { id: 'default-dark', label: 'Default Dark', background: '#0A1220', foreground: '#EEF4FF', accent: '#0073DC' },
  { id: 'everforest', label: 'Everforest', background: '#2D353B', foreground: '#D3C6AA', accent: '#A7C080' },
  { id: 'tokyo-night', label: 'Tokyo Night', background: '#1A1B26', foreground: '#C0CAF5', accent: '#7AA2F7' },
  { id: 'nord', label: 'Nord', background: '#2E3440', foreground: '#ECEFF4', accent: '#88C0D0' },
  { id: 'dracula', label: 'Dracula', background: '#282A36', foreground: '#F8F8F2', accent: '#BD93F9' },
  { id: 'solarized-dark', label: 'Solarized Dark', background: '#002B36', foreground: '#839496', accent: '#268BD2' },
];

export const FONT_SIZES = [12, 13, 14, 15, 16, 18] as const;

export const DEFAULT_LIGHT_THEME: ThemePaletteConfig = {
  preset: 'default-light',
  background: '',
  foreground: '',
  accent: '',
};

export const DEFAULT_DARK_THEME: ThemePaletteConfig = {
  preset: 'default-dark',
  background: '',
  foreground: '',
  accent: '',
};

const KEY = 'nb.theme';
const FONT_KEY = 'nb.font';
const FONT_SIZE_KEY = 'nb.fontSize';
const CONTRAST_KEY = 'nb.contrast';
const VARS_KEY = 'nb.themeVars';
const BG_KEY = 'nb.bg';
const HEX_COLOR = /^#([0-9a-f]{6})$/i;
const media = () => matchMedia('(prefers-color-scheme: dark)');

type Rgb = [number, number, number];

export function storedTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function isValidHex(hex: string): boolean {
  return HEX_COLOR.test(hex.trim());
}

export function hexToRgbTuple(hex: string): Rgb | null {
  const m = HEX_COLOR.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexToRgbTriplet(hex: string): string | null {
  const rgb = hexToRgbTuple(hex);
  return rgb ? `${rgb[0]} ${rgb[1]} ${rgb[2]}` : null;
}

function rgbToTriplet(rgb: Rgb): string {
  return `${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])}`;
}

/** Mixes `a` toward `b` by `weight` (0 = a, 1 = b). */
export function mixRgb(a: Rgb, b: Rgb, weight: number): Rgb {
  const w = Math.max(0, Math.min(1, weight));
  return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
}

export function presetFor(dark: boolean, presetId: string): ThemePreset {
  const list = dark ? DARK_PRESETS : LIGHT_PRESETS;
  return list.find(p => p.id === presetId) ?? list[0];
}

/** Effective hex colors for a scheme config (preset with any valid user overrides applied). */
export function effectiveSchemeColors(
  dark: boolean,
  config?: Partial<ThemePaletteConfig>,
): { preset: ThemePreset; background: string; foreground: string; accent: string } {
  const preset = presetFor(dark, config?.preset ?? (dark ? 'default-dark' : 'default-light'));
  const background =
    config?.background && isValidHex(config.background) ? config.background.trim().toUpperCase() : preset.background;
  const foreground =
    config?.foreground && isValidHex(config.foreground) ? config.foreground.trim().toUpperCase() : preset.foreground;
  const accent = config?.accent && isValidHex(config.accent) ? config.accent.trim().toUpperCase() : preset.accent;
  return { preset, background, foreground, accent };
}

export interface ResolvedThemeVars {
  '--nb-canvas': string;
  '--nb-bg': string;
  '--nb-fg': string;
  '--nb-muted': string;
  '--nb-border': string;
  '--nb-surface': string;
  '--nb-accent': string;
  '--nb-accent-strong': string;
  '--nb-link': string;
}

/** Computes the full CSS variable palette for the active light/dark scheme and contrast setting. */
export function resolveThemeVars(
  dark: boolean,
  lightTheme: Partial<ThemePaletteConfig> | undefined,
  darkTheme: Partial<ThemePaletteConfig> | undefined,
  contrast: Contrast = 'default',
  legacyBackgroundColor = '',
): ResolvedThemeVars | null {
  const cfg = dark ? darkTheme : lightTheme;
  const preset = presetFor(dark, cfg?.preset ?? (dark ? 'default-dark' : 'default-light'));
  const hasOverride =
    (cfg?.background && isValidHex(cfg.background)) ||
    (cfg?.foreground && isValidHex(cfg.foreground)) ||
    (cfg?.accent && isValidHex(cfg.accent)) ||
    isValidHex(legacyBackgroundColor);
  const isCustomPreset = preset.id !== (dark ? 'default-dark' : 'default-light');

  // Keep the carefully tuned brandbook CSS variables untouched when using default preset + default contrast.
  if (!hasOverride && !isCustomPreset && contrast !== 'strong') return null;

  const eff = effectiveSchemeColors(dark, cfg);
  const bgHex =
    cfg?.background && isValidHex(cfg.background)
      ? cfg.background
      : isValidHex(legacyBackgroundColor)
        ? legacyBackgroundColor
        : eff.background;

  const canvasRgb = hexToRgbTuple(bgHex) ?? (dark ? [10, 18, 32] : [250, 251, 253]);
  const fgRgb = hexToRgbTuple(eff.foreground) ?? (dark ? [238, 244, 255] : [15, 27, 45]);
  const accentRgb = hexToRgbTuple(eff.accent) ?? [0, 115, 220];

  const strong = contrast === 'strong';
  const bgRgb = dark ? mixRgb(canvasRgb, fgRgb, 0.04) : mixRgb(canvasRgb, [255, 255, 255], 0.65);
  const surfaceRgb = mixRgb(bgRgb, fgRgb, strong ? (dark ? 0.14 : 0.09) : dark ? 0.09 : 0.055);
  const borderRgb = mixRgb(bgRgb, fgRgb, strong ? (dark ? 0.28 : 0.24) : dark ? 0.16 : 0.13);
  const mutedRgb = mixRgb(fgRgb, bgRgb, strong ? 0.22 : 0.36);
  const accentStrongRgb = mixRgb(accentRgb, dark ? [255, 255, 255] : [0, 0, 0], 0.16);
  const linkRgb = dark ? mixRgb(accentRgb, [255, 255, 255], 0.22) : mixRgb(accentRgb, [0, 0, 0], 0.1);

  return {
    '--nb-canvas': rgbToTriplet(canvasRgb),
    '--nb-bg': rgbToTriplet(bgRgb),
    '--nb-fg': rgbToTriplet(fgRgb),
    '--nb-muted': rgbToTriplet(mutedRgb),
    '--nb-border': rgbToTriplet(borderRgb),
    '--nb-surface': rgbToTriplet(surfaceRgb),
    '--nb-accent': rgbToTriplet(accentRgb),
    '--nb-accent-strong': rgbToTriplet(accentStrongRgb),
    '--nb-link': rgbToTriplet(linkRgb),
  };
}

const ALL_VAR_NAMES: readonly (keyof ResolvedThemeVars)[] = [
  '--nb-canvas',
  '--nb-bg',
  '--nb-fg',
  '--nb-muted',
  '--nb-border',
  '--nb-surface',
  '--nb-accent',
  '--nb-accent-strong',
  '--nb-link',
];

function applyCssVars(vars: ResolvedThemeVars | null): void {
  const root = document.documentElement;
  if (!vars) {
    for (const k of ALL_VAR_NAMES) root.style.removeProperty(k);
    try {
      localStorage.removeItem(VARS_KEY);
    } catch {
      // Ignore storage errors.
    }
    return;
  }
  for (const k of ALL_VAR_NAMES) root.style.setProperty(k, vars[k]);
  try {
    localStorage.setItem(VARS_KEY, JSON.stringify(vars));
  } catch {
    // Ignore storage errors.
  }
}

export function applyTheme(pref: ThemePreference): void {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    // The class below still applies for this page.
  }
  const dark = pref === 'dark' || (pref === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
}

export type AppearanceInput = Pick<
  Settings,
  'theme' | 'fontFamily' | 'fontSize' | 'contrast' | 'lightTheme' | 'darkTheme' | 'backgroundColor'
>;

export function applyAppearance(input: Partial<AppearanceInput>): void {
  const root = document.documentElement;
  const pref = input.theme ?? storedTheme();
  const dark = pref === 'dark' || (pref === 'system' && media().matches);
  applyTheme(pref);

  const font: FontFamily =
    input.fontFamily === 'sans' || input.fontFamily === 'serif' || input.fontFamily === 'mono'
      ? input.fontFamily
      : 'system';
  const size = typeof input.fontSize === 'number' && input.fontSize >= 12 && input.fontSize <= 18 ? input.fontSize : 14;
  const contrast: Contrast = input.contrast === 'strong' ? 'strong' : 'default';

  try {
    localStorage.setItem(FONT_KEY, font);
    localStorage.setItem(FONT_SIZE_KEY, String(size));
    localStorage.setItem(CONTRAST_KEY, contrast);
    if (isValidHex(input.backgroundColor ?? '')) localStorage.setItem(BG_KEY, (input.backgroundColor ?? '').trim());
    else localStorage.removeItem(BG_KEY);
  } catch {
    // Inline overrides below still apply for this page.
  }

  if (font === 'system') root.removeAttribute('data-nb-font');
  else root.setAttribute('data-nb-font', font);

  if (contrast === 'strong') root.setAttribute('data-nb-contrast', 'strong');
  else root.removeAttribute('data-nb-contrast');

  if (size === 14) root.style.removeProperty('font-size');
  else root.style.fontSize = `${size}px`;

  const vars = resolveThemeVars(dark, input.lightTheme, input.darkTheme, contrast, input.backgroundColor ?? '');
  if (vars) root.setAttribute('data-nb-custom-theme', '1');
  else root.removeAttribute('data-nb-custom-theme');
  applyCssVars(vars);
}

/** Follows the system's scheme while the preference is "system". */
export function watchSystemTheme(): () => void {
  const listener = () => {
    if (storedTheme() === 'system') applyTheme('system');
  };
  media().addEventListener('change', listener);
  return () => media().removeEventListener('change', listener);
}
