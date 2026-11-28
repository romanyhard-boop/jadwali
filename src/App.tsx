import { useEffect } from 'react';
import { StoreProvider, useStore } from './store';
import { useRoute } from './lib/router';
import { Home } from './screens/Home';
import { TableScreen } from './screens/TableScreen';
import { Trash } from './screens/Trash';
import { Settings } from './screens/Settings';

const PURGE_INTERVAL_MS = 60 * 60 * 1000; // re-check hourly while the app is open

/** Applies language/direction, theme and accent to <html>. */
function useAppearance() {
  const { settings, dir } = useStore();
  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dir = dir;
    root.dataset.accent = settings.accent;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      root.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1016' : '#4f46e5');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.lang, settings.theme, settings.accent, dir]);
}

/**
 * Auto-purge: permanently removes Trash items older than the retention period.
 * Runs at launch, when the app returns to the foreground and hourly while open
 * (the web counterpart of a daily background job).
 */
function useAutoPurge() {
  const { runPurge } = useStore();
  useEffect(() => {
    runPurge();
    const id = window.setInterval(runPurge, PURGE_INTERVAL_MS);
    const onVisible = () => document.visibilityState === 'visible' && runPurge();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [runPurge]);
}

function Shell() {
  const { route, navigate, back } = useRoute();
  useAppearance();
  useAutoPurge();

  switch (route.name) {
    case 'table':
      return <TableScreen key={route.id} id={route.id} back={back} />;
    case 'trash':
      return <Trash back={back} />;
    case 'settings':
      return <Settings back={back} />;
    default:
      return <Home navigate={navigate} />;
  }
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
