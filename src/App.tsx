import { lazy, Suspense } from 'react';
import { HashRouter, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { useTheme } from './ui/prefs';
import { HomePage } from './pages/Home';

// Pages that pull in the zip library or charts load on demand.
const DeckPage = lazy(() => import('./pages/Deck').then((m) => ({ default: m.DeckPage })));
const ImportPage = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportPage })));
const StudySetupPage = lazy(() => import('./pages/StudySetup').then((m) => ({ default: m.StudySetupPage })));
const StudyPage = lazy(() => import('./pages/Study').then((m) => ({ default: m.StudyPage })));
const StatsPage = lazy(() => import('./pages/Stats').then((m) => ({ default: m.StatsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));

export function App() {
  useTheme();
  return (
    <HashRouter>
      <Suspense fallback={null}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="deck/:id" element={<DeckPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="study/setup" element={<StudySetupPage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<HomePage />} />
          </Route>
          {/* The study screen is full-screen, without navigation. */}
          <Route path="study" element={<StudyPage />} />
        </Routes>
      </Suspense>
    </HashRouter>
  );
}
