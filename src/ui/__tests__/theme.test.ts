import { describe, expect, it } from 'vitest';
import { hexToRgbTriplet } from '../theme';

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
