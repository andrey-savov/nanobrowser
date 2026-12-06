// The theme: system, light or dark, applied with Tailwind's `dark` class, plus optional font and background color.
// public/theme-init.js applies the stored choices before first paint; this module keeps them current.
import type { FontFamily } from '@src/store/settings';

export type ThemePreference = 'system' | 'light' | 'dark';

const KEY = 'nb.theme';
const FONT_KEY = 'nb.font';
const BG_KEY = 'nb.bg';
const HEX_COLOR = /^#([0-9a-f]{6})$/i;
const media = () => matchMedia('(prefers-color-scheme: dark)');

export function storedTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function hexToRgbTriplet(hex: string): string | null {
  const m = HEX_COLOR.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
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

export function applyAppearance(fontFamily: FontFamily, backgroundColor: string): void {
  const root = document.documentElement;
  const font = fontFamily === 'sans' || fontFamily === 'serif' || fontFamily === 'mono' ? fontFamily : 'system';
  const rgb = hexToRgbTriplet(backgroundColor);
  try {
    localStorage.setItem(FONT_KEY, font);
    if (rgb) localStorage.setItem(BG_KEY, backgroundColor.trim());
    else localStorage.removeItem(BG_KEY);
  } catch {
    // Inline overrides below still apply for this page.
  }
  if (font === 'system') root.removeAttribute('data-nb-font');
  else root.setAttribute('data-nb-font', font);

  if (rgb) {
    root.style.setProperty('--nb-canvas', rgb);
    root.style.setProperty('--nb-bg', rgb);
  } else {
    root.style.removeProperty('--nb-canvas');
    root.style.removeProperty('--nb-bg');
  }
}

/** Follows the system's scheme while the preference is "system". */
export function watchSystemTheme(): () => void {
  const listener = () => {
    if (storedTheme() === 'system') applyTheme('system');
  };
  media().addEventListener('change', listener);
  return () => media().removeEventListener('change', listener);
}
