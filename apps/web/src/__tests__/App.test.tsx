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

describe('Phase 0 Web Shell', () => {
  it('renders logging-only Log screen at / with collapsed daily context', () => {
    renderAt('/');

    expect(screen.getByRole('heading', { name: 'Log' })).toBeInTheDocument();
    expect(screen.getByTestId('quick-fatigue-card')).toBeInTheDocument();
    expect(screen.getByTestId('quick-activity-card')).toBeInTheDocument();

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
});
