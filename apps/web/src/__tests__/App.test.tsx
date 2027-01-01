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
    expect(screen.getByTestId('layout-content-container')).toHaveClass('max-w-[1600px]');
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

    // Start Now is the default selection and appears on the left of Log Completed
    const startModeBtn = screen.getByTestId('activity-mode-start');
    const completedModeBtn = screen.getByTestId('activity-mode-completed');
    expect(startModeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(completedModeBtn).toHaveAttribute('aria-pressed', 'false');
    expect(
      startModeBtn.compareDocumentPosition(completedModeBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Start Now mode shows collapsible Starting check-in and Start Activity, hiding Ending check-in
    expect(screen.getByTestId('activity-start-checkin-toggle')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByTestId('activity-end-checkin-level-6')).not.toBeInTheDocument();
    expect(screen.getByTestId('submit-start-activity')).toBeInTheDocument();

    // Daily Context starts collapsed and expands on click
    const toggle = screen.getByTestId('daily-context-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('daily-context-panel')).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('daily-context-panel')).toBeInTheDocument();

    // Switching to Log Completed displays mandatory Ending check-in picker and optional details:
    // NO manual duration input, NO time-of-day or crash/PEM inputs, HAS "Times are an estimate"
    fireEvent.click(completedModeBtn);
    expect(screen.getByTestId('activity-end-checkin-level-6')).toBeInTheDocument();
    expect(screen.getByTestId('submit-activity-log')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('activity-optional-toggle'));
    expect(screen.queryByLabelText(/duration/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/time of day/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/crash|pem/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('activity-times-estimated')).toBeInTheDocument();
    expect(screen.getByTestId('quick-activity-auto-duration')).toBeInTheDocument();

    // Open fatigue date controls: NO time-of-day select or crash/PEM checkbox
    fireEvent.click(screen.getByTestId('fatigue-date-toggle'));
    expect(screen.getByLabelText('Check-in date')).toBeInTheDocument();
    expect(screen.getByLabelText('Check-in time')).toBeInTheDocument();
    expect(screen.queryByLabelText(/time of day/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/crash|pem/i)).not.toBeInTheDocument();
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

  it('switches between Activity Library, Daily Factors, and Upcoming Events tabs on /library', () => {
    renderAt('/library');

    expect(screen.getByTestId('activity-library-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-factors-tab')).not.toBeInTheDocument();
    expect(screen.queryByTestId('upcoming-events-tab')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('library-tab-factors'));
    expect(screen.getByTestId('daily-factors-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('activity-library-tab')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('library-tab-events'));
    expect(screen.getByTestId('upcoming-events-tab')).toBeInTheDocument();
    expect(screen.queryByLabelText(/end date/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/expected impact/i)).not.toBeInTheDocument();
  });

  it('opens Upcoming Events tab directly via /library?tab=events', () => {
    renderAt('/library?tab=events');
    expect(screen.getByTestId('upcoming-events-tab')).toBeInTheDocument();
    expect(screen.getByTestId('library-tab-events')).toHaveAttribute('aria-selected', 'true');
  });

  it('renders Timeline List | Chart toggle, hides Day | 7-Day Week in Chart mode, and restores it in List mode', () => {
    renderAt('/timeline');
    expect(screen.getByRole('heading', { name: 'Timeline' })).toBeInTheDocument();

    const listBtn = screen.getByTestId('timeline-view-list');
    const chartBtn = screen.getByTestId('timeline-view-chart');
    expect(listBtn).toHaveAttribute('aria-pressed', 'true');
    expect(chartBtn).toHaveAttribute('aria-pressed', 'false');

    const weekBtn = screen.getByTestId('timeline-mode-week');
    const dayBtn = screen.getByTestId('timeline-mode-day');
    expect(weekBtn).toHaveAttribute('aria-pressed', 'true');
    expect(dayBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(dayBtn);
    expect(dayBtn).toHaveAttribute('aria-pressed', 'true');
    expect(weekBtn).toHaveAttribute('aria-pressed', 'false');

    // Switch to Chart mode -> Day | 7-Day Week hidden, single-day navigation active, wide container stays consistent
    fireEvent.click(chartBtn);
    expect(chartBtn).toHaveAttribute('aria-pressed', 'true');
    expect(listBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('layout-content-container')).toHaveClass('max-w-[1600px]');
    expect(screen.queryByTestId('timeline-mode-day')).not.toBeInTheDocument();
    expect(screen.queryByTestId('timeline-mode-week')).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-prev')).toHaveAttribute('aria-label', 'Previous day');
    expect(screen.getByTestId('timeline-next')).toHaveAttribute('aria-label', 'Next day');

    // Switch back to List mode -> Day | 7-Day Week restored cleanly with same app-wide container width
    fireEvent.click(listBtn);
    expect(listBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('layout-content-container')).toHaveClass('max-w-[1600px]');
    expect(screen.getByTestId('timeline-mode-day')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('timeline-today')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-date-picker')).toBeInTheDocument();
  });

  it('renders Appearance, One-Way Export, Backup/AI Reference, and Runtime cards on /settings', () => {
    renderAt('/settings');
    expect(screen.getByRole('heading', { name: 'Settings & Data' })).toBeInTheDocument();
    expect(screen.getByTestId('theme-option-light')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('theme-option-dark')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('settings-export-notice')).toHaveTextContent(/one-way export only/i);
    expect(screen.getByTestId('export-json-btn')).toBeEnabled();
    expect(screen.getByTestId('export-csv-fatigue_entries')).toBeEnabled();
    expect(screen.getByTestId('export-csv-activity_logs')).toBeEnabled();
    expect(screen.getByTestId('export-csv-daily_context_entries')).toBeEnabled();
    expect(screen.getByTestId('export-csv-upcoming_events')).toBeEnabled();
    expect(screen.getByTestId('settings-timezone')).toHaveTextContent('Pacific/Auckland');
    expect(screen.getByTestId('settings-locale')).toHaveTextContent('en-NZ');
  });
});
