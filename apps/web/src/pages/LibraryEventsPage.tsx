export function LibraryEventsPage() {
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
        className="rounded-xl border p-6 text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        Activity Library and Daily Factors tabs arrive in Phase 1; Upcoming Events arrives in Phase
        2.
      </div>
    </section>
  );
}
