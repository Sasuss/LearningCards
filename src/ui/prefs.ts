import { useEffect, useState } from 'react';
import i18n from '../i18n';

export type Language = 'en' | 'cs';
export type Theme = 'system' | 'light' | 'dark';

const THEME_KEY = 'lc-theme';
export const LANG_KEY = 'lc-lang';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

export function getTheme(): Theme {
  const t = read(THEME_KEY);
  return t === 'light' || t === 'dark' ? t : 'system';
}

function applyTheme(theme: Theme) {
  const dark =
    theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151713' : '#1f5f4e');
}

const listeners = new Set<(t: Theme) => void>();

export function setTheme(theme: Theme) {
  write(THEME_KEY, theme);
  applyTheme(theme);
  listeners.forEach((l) => l(theme));
}

/** Current theme preference; keeps the page in sync with the OS setting when on "system". */
export function useTheme(): Theme {
  const [theme, set] = useState(getTheme);
  useEffect(() => {
    listeners.add(set);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => getTheme() === 'system' && applyTheme('system');
    mq.addEventListener('change', onChange);
    applyTheme(getTheme());
    return () => {
      listeners.delete(set);
      mq.removeEventListener('change', onChange);
    };
  }, []);
  return theme;
}

export function setLanguage(lang: Language) {
  write(LANG_KEY, lang);
  void i18n.changeLanguage(lang);
}

export function initialLanguage(): Language {
  const stored = read(LANG_KEY);
  if (stored === 'en' || stored === 'cs') return stored;
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'en';
  return /^(cs|sk)\b/i.test(nav) ? 'cs' : 'en';
}
