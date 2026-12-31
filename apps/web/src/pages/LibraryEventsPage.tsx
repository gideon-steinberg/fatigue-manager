import { useSearchParams } from 'react-router-dom';
import { ActivityLibraryTab } from '../components/ActivityLibraryTab';
import { DailyFactorsTab } from '../components/DailyFactorsTab';
import { UpcomingEventsTab } from '../components/UpcomingEventsTab';

type LibraryTab = 'activities' | 'factors' | 'events';

function parseLibraryTab(param: string | null): LibraryTab {
  if (param === 'factors' || param === 'events') {
    return param;
  }
  return 'activities';
}

export function LibraryEventsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseLibraryTab(searchParams.get('tab'));

  const handleSelectTab = (tab: LibraryTab) => {
    setSearchParams(tab === 'activities' ? {} : { tab }, { replace: true });
  };

  return (
    <section aria-labelledby="library-heading" className="space-y-6">
      <header>
        <h2 id="library-heading" className="text-2xl font-semibold tracking-tight">
          Activities &amp; Events
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Reusable activity library, daily factors, and single-day upcoming events
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Library sections"
        className="flex gap-1 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {(
          [
            { id: 'activities', label: 'Activity Library' },
            { id: 'factors', label: 'Daily Factors' },
            { id: 'events', label: 'Upcoming Events' },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`library-tab-${tab.id}`}
              onClick={() => handleSelectTab(tab.id)}
              className="border-b-2 px-4 py-2.5 text-sm font-medium transition-colors"
              style={{
                borderColor: isSelected ? 'var(--accent-primary)' : 'transparent',
                color: isSelected ? 'var(--accent-primary)' : 'var(--text-secondary)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'activities' && <ActivityLibraryTab />}
      {activeTab === 'factors' && <DailyFactorsTab />}
      {activeTab === 'events' && <UpcomingEventsTab />}
    </section>
  );
}
