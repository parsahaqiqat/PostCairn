import { useEffect, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark' | 'contrast';
declare const __POSTCAIRN_THEMES__: Theme[];

export const themeOptions = ([
  { value: 'system', label: 'System' }, { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }, { value: 'contrast', label: 'High contrast' },
] as const).filter(({ value }) => __POSTCAIRN_THEMES__.includes(value));

const storageKey = 'postcairn-theme';
const allowed = (value: string | null | undefined) => themeOptions.find((option) => option.value === value)?.value;

export function useAppearance(override?: string) {
  const [theme, setTheme] = useState<Theme>(() => {
    try { return allowed(override) ?? allowed(localStorage.getItem(storageKey)) ?? 'system'; }
    catch { return allowed(override) ?? 'system'; }
  });
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(storageKey, theme); } catch { /* The preference still applies in this tab. */ }
  }, [theme]);
  return { theme, setTheme };
}

export function AppearanceSelect({ theme, setTheme }: ReturnType<typeof useAppearance>) {
  return <label className="appearance-select">Appearance
    <select value={theme} onChange={(event) => setTheme(allowed(event.target.value) ?? 'system')}>
      {themeOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
  </label>;
}
