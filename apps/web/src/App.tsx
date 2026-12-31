import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Theme } from '@fatigue/shared';
import { useSettings, useUpdateSettings } from './api/hooks';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/ToastProvider';
import { LogPage } from './pages/LogPage';
import { TodayPage } from './pages/TodayPage';
import { TimelinePage } from './pages/TimelinePage';
import { DataCheckPage } from './pages/DataCheckPage';
import { LibraryEventsPage } from './pages/LibraryEventsPage';
import { SettingsPage } from './pages/SettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function AppRoutes() {
  const settingsQuery = useSettings();
  const updateSettings = useUpdateSettings();
  const [fallbackTheme, setFallbackTheme] = useState<Theme>('light');

  const theme: Theme = settingsQuery.data?.theme ?? fallbackTheme;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'light' ? 'dark' : 'light';
    setFallbackTheme(nextTheme);
    updateSettings.mutate({ theme: nextTheme });
  };

  return (
    <ToastProvider>
      <Routes>
        <Route element={<Layout theme={theme} onToggleTheme={toggleTheme} />}>
          <Route path="/" element={<LogPage />} />
          <Route path="/today" element={<TodayPage />} />
          <Route path="/timeline" element={<TimelinePage />} />
          <Route path="/data-check" element={<DataCheckPage />} />
          <Route path="/library" element={<LibraryEventsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
