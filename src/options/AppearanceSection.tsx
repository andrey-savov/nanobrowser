// Settings → Appearance: modeled after Antigravity's Appearance panel with segmented Theme & Contrast controls,
// Language, Font, Font size, and separate Light/Dark Theme preset cards with custom Background/Foreground/Accent colors.
import { useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import type { Contrast, FontFamily, Theme, ThemePaletteConfig, UiLanguage } from '@src/store/settings';
import { Select } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { MonitorIcon, MoonIcon, SunIcon, UndoIcon } from '@src/ui/icons';
import { LANGUAGE_NAMES } from '@src/ui/language';
import {
  DARK_PRESETS,
  FONT_SIZES,
  LIGHT_PRESETS,
  effectiveSchemeColors,
  isValidHex,
} from '@src/ui/theme';
import type { ThemePreset } from '@src/ui/theme';
import { SettingsCard, SettingsRow } from './SettingsCard';

const ROW_DIVIDER = 'border-t border-nb-border/70 pt-5';

/** Color swatch + editable #RRGGBB hex pill, matching Antigravity's theme color rows. */
function ColorHexControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value.toUpperCase());
  useEffect(() => setDraft(value.toUpperCase()), [value]);

  const commit = (raw: string) => {
    const trimmed = raw.trim();
    const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (isValidHex(withHash)) {
      const upper = withHash.toUpperCase();
      setDraft(upper);
      onChange(upper);
    } else {
      setDraft(value.toUpperCase());
    }
  };

  return (
    <div className="flex h-9 items-center gap-2 rounded-full border border-nb-border bg-nb-surface/60 pl-2 pr-3 transition-colors focus-within:border-nb-accent focus-within:ring-2 focus-within:ring-nb-accent/20">
      <label className="relative flex size-5 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-nb-border/80">
        <span className="size-full" style={{ backgroundColor: value }} />
        <input
          type="color"
          aria-label={label}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          value={isValidHex(value) ? value : '#000000'}
          onChange={e => {
            const upper = e.target.value.toUpperCase();
            setDraft(upper);
            onChange(upper);
          }}
        />
      </label>
      <input
        type="text"
        aria-label={`${label} hex`}
        spellCheck={false}
        maxLength={7}
        className="w-[4.75rem] bg-transparent font-mono text-[13px] text-nb-fg focus:outline-none"
        value={draft}
        onChange={e => {
          setDraft(e.target.value.toUpperCase());
          const candidate = e.target.value.trim();
          const withHash = candidate.startsWith('#') ? candidate : `#${candidate}`;
          if (isValidHex(withHash)) onChange(withHash.toUpperCase());
        }}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') commit(draft);
        }}
      />
    </div>
  );
}

/** A card for configuring either the Light Theme or Dark Theme preset and color overrides. */
function ThemeSchemeCard({
  dark,
  title,
  presets,
  config,
  onChange,
}: {
  dark: boolean;
  title: string;
  presets: readonly ThemePreset[];
  config: ThemePaletteConfig;
  onChange: (next: ThemePaletteConfig) => void;
}) {
  const effective = effectiveSchemeColors(dark, config);
  const isModified = Boolean(config.background || config.foreground || config.accent);
  const isNonDefaultPreset = config.preset !== presets[0].id;
  const canReset = isModified || isNonDefaultPreset;

  const resetToDefault = () => {
    if (isModified) {
      onChange({ preset: config.preset, background: '', foreground: '', accent: '' });
    } else {
      onChange({ preset: presets[0].id, background: '', foreground: '', accent: '' });
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <h3 className="px-1 text-base font-semibold text-nb-fg">{title}</h3>
      <SettingsCard className="flex flex-col gap-5">
        <SettingsRow label={t('appearance.preset')}>
          <div className="flex items-center gap-2">
            {canReset ? (
              <button
                type="button"
                title={t('appearance.reset')}
                aria-label={t('appearance.reset')}
                onClick={resetToDefault}
                className="flex size-8 items-center justify-center rounded-full text-nb-muted transition-colors hover:bg-nb-surface hover:text-nb-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-nb-accent">
                <UndoIcon size={15} />
              </button>
            ) : null}
            <Select
              aria-label={`${title} ${t('appearance.preset')}`}
              className="min-w-40 rounded-full"
              value={effective.preset.id}
              onChange={e => onChange({ preset: e.target.value, background: '', foreground: '', accent: '' })}>
              {presets.map(p => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>
        </SettingsRow>
        <div className={ROW_DIVIDER}>
          <SettingsRow label={t('appearance.background')}>
            <ColorHexControl
              label={`${title} ${t('appearance.background')}`}
              value={effective.background}
              onChange={hex => onChange({ ...config, background: hex === effective.preset.background ? '' : hex })}
            />
          </SettingsRow>
        </div>
        <div className={ROW_DIVIDER}>
          <SettingsRow label={t('appearance.foreground')}>
            <ColorHexControl
              label={`${title} ${t('appearance.foreground')}`}
              value={effective.foreground}
              onChange={hex => onChange({ ...config, foreground: hex === effective.preset.foreground ? '' : hex })}
            />
          </SettingsRow>
        </div>
        <div className={ROW_DIVIDER}>
          <SettingsRow label={t('appearance.accent')}>
            <ColorHexControl
              label={`${title} ${t('appearance.accent')}`}
              value={effective.accent}
              onChange={hex => onChange({ ...config, accent: hex === effective.preset.accent ? '' : hex })}
            />
          </SettingsRow>
        </div>
      </SettingsCard>
    </section>
  );
}

const THEME_OPTIONS: Array<{ value: Theme; labelKey: 'theme.system' | 'theme.light' | 'theme.dark'; Icon: typeof SunIcon }> = [
  { value: 'system', labelKey: 'theme.system', Icon: MonitorIcon },
  { value: 'light', labelKey: 'theme.light', Icon: SunIcon },
  { value: 'dark', labelKey: 'theme.dark', Icon: MoonIcon },
];

export function AppearanceSection() {
  const settings = useStorage(settingsStorage, DEFAULT_SETTINGS);
  const lightTheme = settings.lightTheme ?? DEFAULT_SETTINGS.lightTheme;
  const darkTheme = settings.darkTheme ?? DEFAULT_SETTINGS.darkTheme;

  return (
    <div className="flex flex-col gap-8">
      <h2 className="sr-only">{t('settings.nav.appearance')}</h2>

      <section className="flex flex-col gap-3">
        <h3 className="px-1 text-base font-semibold text-nb-fg">{t('settings.nav.appearance')}</h3>
        <SettingsCard className="flex flex-col gap-5">
          <SettingsRow label={t('appearance.language')} description={t('language.uiHint')}>
            <Select
              aria-label={t('appearance.language')}
              className="min-w-40 rounded-full"
              value={settings.uiLanguage}
              onChange={e => void settingsStorage.set(s => ({ ...s, uiLanguage: e.target.value as UiLanguage }))}>
              <option value="auto">{t('language.auto')}</option>
              {Object.entries(LANGUAGE_NAMES).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </Select>
          </SettingsRow>

          <div className={ROW_DIVIDER}>
            <SettingsRow label={t('language.theme')}>
              <div
                role="radiogroup"
                aria-label={t('language.theme')}
                className="inline-flex items-center rounded-full border border-nb-border bg-nb-surface/60 p-0.5">
                {THEME_OPTIONS.map(({ value, labelKey, Icon }) => {
                  const active = settings.theme === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={t(labelKey)}
                      title={t(labelKey)}
                      onClick={() => void settingsStorage.set(s => ({ ...s, theme: value }))}
                      className={`flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-nb-accent ${active ? 'bg-nb-bg text-nb-fg ring-1 ring-nb-border' : 'text-nb-muted hover:text-nb-fg'}`}>
                      <Icon size={15} />
                    </button>
                  );
                })}
              </div>
            </SettingsRow>
          </div>

          <div className={ROW_DIVIDER}>
            <SettingsRow label={t('appearance.contrast')}>
              <div
                role="radiogroup"
                aria-label={t('appearance.contrast')}
                className="inline-flex items-center rounded-full border border-nb-border bg-nb-surface/60 p-0.5">
                {(['default', 'strong'] as const).map((value: Contrast) => {
                  const active = (settings.contrast ?? 'default') === value;
                  const label = value === 'default' ? t('appearance.contrastDefault') : t('appearance.contrastStrong');
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => void settingsStorage.set(s => ({ ...s, contrast: value }))}
                      className={`rounded-full px-3 py-1 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-nb-accent ${active ? 'bg-nb-bg text-nb-fg ring-1 ring-nb-border' : 'text-nb-muted hover:text-nb-fg'}`}>
                      {label}
                    </button>
                  );
                })}
              </div>
            </SettingsRow>
          </div>

          <div className={ROW_DIVIDER}>
            <SettingsRow label={t('appearance.font')}>
              <Select
                aria-label={t('appearance.font')}
                className="min-w-40 rounded-full"
                value={settings.fontFamily}
                onChange={e => void settingsStorage.set(s => ({ ...s, fontFamily: e.target.value as FontFamily }))}>
                <option value="system">{t('appearance.font.system')}</option>
                <option value="sans">{t('appearance.font.sans')}</option>
                <option value="serif">{t('appearance.font.serif')}</option>
                <option value="mono">{t('appearance.font.mono')}</option>
              </Select>
            </SettingsRow>
          </div>

          <div className={ROW_DIVIDER}>
            <SettingsRow label={t('appearance.fontSize')}>
              <Select
                aria-label={t('appearance.fontSize')}
                className="min-w-28 rounded-full"
                value={String(settings.fontSize ?? 14)}
                onChange={e => void settingsStorage.set(s => ({ ...s, fontSize: Number(e.target.value) }))}>
                {FONT_SIZES.map(size => (
                  <option key={size} value={String(size)}>
                    {size}px
                  </option>
                ))}
              </Select>
            </SettingsRow>
          </div>
        </SettingsCard>
      </section>

      <ThemeSchemeCard
        dark={false}
        title={t('appearance.lightTheme')}
        presets={LIGHT_PRESETS}
        config={lightTheme}
        onChange={next => void settingsStorage.set(s => ({ ...s, lightTheme: next, backgroundColor: '' }))}
      />

      <ThemeSchemeCard
        dark={true}
        title={t('appearance.darkTheme')}
        presets={DARK_PRESETS}
        config={darkTheme}
        onChange={next => void settingsStorage.set(s => ({ ...s, darkTheme: next, backgroundColor: '' }))}
      />
    </div>
  );
}
