export function TimelinePage() {
  return (
    <section aria-labelledby="timeline-heading" className="space-y-6">
      <header>
        <h2 id="timeline-heading" className="text-2xl font-semibold tracking-tight">
          Timeline
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Unified Day and 7-Day Week chronological view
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
        Unified chronological timeline combining daily context, fatigue check-ins, completed
        activities, and upcoming events arrives in Phase 3.
      </div>
    </section>
  );
}
