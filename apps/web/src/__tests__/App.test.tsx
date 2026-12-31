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

describe('Phase 1.5 Web Application', () => {
  it('renders logging-only Log screen at / with expected outcomes, linked check-in pickers, and collapsed daily context', () => {
    renderAt('/');

    expect(screen.getByRole('heading', { name: 'Log' })).toBeInTheDocument();
    expect(screen.getByTestId('quick-fatigue-card')).toBeInTheDocument();
    expect(screen.getByTestId('quick-activity-card')).toBeInTheDocument();

    // Selecting a fatigue level enables the Save Entry button
    const saveBtn = screen.getByTestId('submit-fatigue-entry');
    expect(saveBtn).toBeDisabled();
    fireEvent.click(screen.getByTestId('fatigue-level-6'));
    expect(saveBtn).toBeEnabled();

    // Expected outcome buttons include Draining, Restorative, and Neutral
    expect(screen.getByTestId('activity-kind-draining')).toBeInTheDocument();
    expect(screen.getByTestId('activity-kind-restorative')).toBeInTheDocument();
    expect(screen.getByTestId('activity-kind-neutral')).toBeInTheDocument();

    // Completed mode displays mandatory Ending fatigue check-in picker (1-10) and collapsible Starting check-in
    expect(screen.getByTestId('activity-end-checkin-level-6')).toBeInTheDocument();
    expect(screen.getByTestId('activity-start-checkin-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Switching activity card to Start Now hides Ending check-in picker and shows Start Activity
    fireEvent.click(screen.getByTestId('activity-mode-start'));
    expect(screen.queryByTestId('activity-end-checkin-level-6')).not.toBeInTheDocument();
    expect(screen.getByTestId('submit-start-activity')).toBeInTheDocument();

    // Daily Context starts collapsed and expands on click
    const toggle = screen.getByTestId('daily-context-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('daily-context-panel')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('daily-context-panel')).toBeInTheDocument();

    // Switch back to Log Completed, open optional details: NO manual duration input, HAS "Times are an estimate"
    fireEvent.click(screen.getByTestId('activity-mode-completed'));
    fireEvent.click(screen.getByTestId('activity-optional-toggle'));
    expect(screen.queryByLabelText(/duration/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('activity-times-estimated')).toBeInTheDocument();
    expect(screen.getByTestId('quick-activity-auto-duration')).toBeInTheDocument();
  });

  it('renders all 6 MVP navigation links in sidebar', () => {
    renderAt('/');
    expect(screen.getByRole('link', { name: 'Log' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/today');
    expect(screen.getByRole('link', { name: 'Timeline' })).toHaveAttribute('href', '/timeline');
    expect(screen.getByRole('link', { name: 'Data Check' })).toHaveAttribute('href', '/data-check');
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
