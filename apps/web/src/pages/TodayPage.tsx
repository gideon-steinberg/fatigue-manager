import { formatDateHeader, getNzDateString } from '@fatigue/shared';

export function TodayPage() {
  const formattedDate = formatDateHeader(getNzDateString());

  return (
    <section aria-labelledby="today-heading" className="space-y-6">
      <header>
        <h2 id="today-heading" className="text-2xl font-semibold tracking-tight">
          Today
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {formattedDate}
        </p>
      </header>

      <div
        className="rounded-xl border p-6 text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        Review-only daily overview (today&apos;s daily context, completed log feed, and upcoming
        events) arrives in Phases 1–2.
      </div>
    </section>
  );
}
