import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import cs from './cs.json';

function initial(): string {
  try {
    const stored = localStorage.getItem('lc-lang');
    if (stored === 'en' || stored === 'cs') return stored;
  } catch {
    /* ignore */
  }
  return typeof navigator !== 'undefined' && /^(cs|sk)\b/i.test(navigator.language) ? 'cs' : 'en';
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, cs: { translation: cs } },
  lng: initial(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng;
});
if (typeof document !== 'undefined') document.documentElement.lang = i18n.language;

export default i18n;
