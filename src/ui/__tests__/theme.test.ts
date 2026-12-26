import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DARK_THEME,
  DEFAULT_LIGHT_THEME,
  effectiveSchemeColors,
  hexToRgbTriplet,
  isValidHex,
  resolveThemeVars,
} from '../theme';

describe('hexToRgbTriplet', () => {
  it('converts valid 6-digit hex colors to space-separated RGB triplets', () => {
    expect(hexToRgbTriplet('#ffffff')).toBe('255 255 255');
    expect(hexToRgbTriplet('#0A1220')).toBe('10 18 32');
    expect(hexToRgbTriplet(' #1e293b ')).toBe('30 41 59');
  });

  it('returns null for empty or invalid values', () => {
    expect(hexToRgbTriplet('')).toBeNull();
    expect(hexToRgbTriplet('#fff')).toBeNull();
    expect(hexToRgbTriplet('red')).toBeNull();
    expect(hexToRgbTriplet('#gggggg')).toBeNull();
  });
});

describe('isValidHex', () => {
  it('accepts #RRGGBB and rejects shorthand or invalid values', () => {
    expect(isValidHex('#2F75C3')).toBe(true);
    expect(isValidHex('#2f75c3')).toBe(true);
    expect(isValidHex('#abc')).toBe(false);
    expect(isValidHex('2F75C3')).toBe(false);
  });
});

describe('effectiveSchemeColors', () => {
  it('uses preset colors when overrides are empty', () => {
    const eff = effectiveSchemeColors(true, { preset: 'everforest', background: '', foreground: '', accent: '' });
    expect(eff.preset.id).toBe('everforest');
    expect(eff.background).toBe('#2D353B');
    expect(eff.foreground).toBe('#D3C6AA');
    expect(eff.accent).toBe('#A7C080');
  });

  it('applies valid hex overrides over the preset', () => {
    const eff = effectiveSchemeColors(false, {
      preset: 'default-light',
      background: '#f5f5f5',
      foreground: '#111111',
      accent: 'invalid',
    });
    expect(eff.background).toBe('#F5F5F5');
    expect(eff.foreground).toBe('#111111');
    expect(eff.accent).toBe('#0073DC');
  });
});

describe('resolveThemeVars', () => {
  it('returns null for default preset with default contrast and no overrides', () => {
    expect(resolveThemeVars(false, DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME, 'default')).toBeNull();
    expect(resolveThemeVars(true, DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME, 'default')).toBeNull();
  });

  it('computes derived variables for Everforest dark preset', () => {
    const vars = resolveThemeVars(true, DEFAULT_LIGHT_THEME, { ...DEFAULT_DARK_THEME, preset: 'everforest' });
    expect(vars).not.toBeNull();
    expect(vars!['--nb-canvas']).toBe('45 53 59');
    expect(vars!['--nb-fg']).toBe('211 198 170');
    expect(vars!['--nb-accent']).toBe('167 192 128');
  });

  it('computes variables when contrast is strong even on default preset', () => {
    const vars = resolveThemeVars(false, DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME, 'strong');
    expect(vars).not.toBeNull();
    expect(vars!['--nb-canvas']).toBe('255 255 255');
  });
});
