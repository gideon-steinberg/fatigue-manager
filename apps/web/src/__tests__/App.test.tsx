import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppRoutes } from '../App';

function renderAt(path = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 1 Web Application', () => {
  it('renders logging-only Log screen at / with collapsed daily context and interactive fatigue/activity controls', () => {
    renderAt('/');

    expect(screen.getByRole('heading', { name: 'Log' })).toBeInTheDocument();
    expect(screen.getByTestId('quick-fatigue-card')).toBeInTheDocument();
    expect(screen.getByTestId('quick-activity-card')).toBeInTheDocument();

    // Selecting a fatigue level enables the Save Entry button
    const saveBtn = screen.getByTestId('submit-fatigue-entry');
    expect(saveBtn).toBeDisabled();
    fireEvent.click(screen.getByTestId('fatigue-level-6'));
    expect(saveBtn).toBeEnabled();

    // Switching activity card to Start Now hides Drain (1-5) and displays Start Activity
    expect(screen.getByTestId('activity-impact-3')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('activity-mode-start'));
    expect(screen.queryByTestId('activity-impact-3')).not.toBeInTheDocument();
    expect(screen.getByTestId('submit-start-activity')).toBeInTheDocument();

    // Daily Context starts collapsed and expands on click
    const toggle = screen.getByTestId('daily-context-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('daily-context-panel')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('daily-context-panel')).toBeInTheDocument();
  });

  it('renders all 5 MVP navigation links in sidebar', () => {
    renderAt('/');
    expect(screen.getByRole('link', { name: 'Log' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/today');
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('href', '/timeline');
    expect(screen.getByRole('link', { name: 'Activities & Events' })).toHaveAttribute(
      'href',
      '/library',
    );
    expect(screen.getByRole('link', { name: 'Settings & Data' })).toHaveAttribute(
      'href',
      '/settings',
    );
  });

  it('switches between Activity Library and Daily Factors tabs on /library', () => {
    renderAt('/library');

    expect(screen.getByTestId('activity-library-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-factors-tab')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('library-tab-factors'));
    expect(screen.getByTestId('daily-factors-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('activity-library-tab')).not.toBeInTheDocument();
  });
});
