import { useState } from 'react';
import { formatDateHeader, getNzDateString } from '@fatigue/shared';
import { useActivityTemplates, useDeleteActivityLog, useInProgressActivity } from '../api/hooks';
import { DailyContextQuickAdd } from '../components/DailyContextQuickAdd';
import { FinishActivityModal } from '../components/FinishActivityModal';
import { InProgressActivityCard } from '../components/InProgressActivityCard';
import { QuickActivityCard } from '../components/QuickActivityCard';
import { QuickFatigueCard } from '../components/QuickFatigueCard';
import { useToast } from '../components/ToastProvider';

export function LogPage() {
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const todayNz = getNzDateString();
  const formattedDate = formatDateHeader(todayNz);

  const { data: inProgressActivity = null } = useInProgressActivity();
  const { data: allTemplates = [] } = useActivityTemplates({ includeArchived: true });
  const deleteLog = useDeleteActivityLog();
  const { showToast } = useToast();

  const linkedTemplate = inProgressActivity?.activityTemplateId
    ? allTemplates.find((t) => t.id === inProgressActivity.activityTemplateId)
    : undefined;

  const handleDiscardActive = async () => {
    if (!inProgressActivity) {
      return;
    }
    const name = inProgressActivity.activityName;
    await deleteLog.mutateAsync(inProgressActivity.id);
    setFinishModalOpen(false);
    showToast({ message: `Discarded "${name}"` });
  };

  return (
    <section aria-labelledby="log-heading" className="space-y-6">
      <header className="flex items-baseline justify-between">
        <div>
          <h2 id="log-heading" className="text-2xl font-semibold tracking-tight">
            Log
          </h2>
          <p
            data-testid="nz-current-date"
            className="mt-1 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            {formattedDate}
          </p>
        </div>
      </header>

      {inProgressActivity && (
        <InProgressActivityCard
          activity={inProgressActivity}
          onFinishClick={() => setFinishModalOpen(true)}
          onDiscardClick={() => void handleDiscardActive()}
          discardPending={deleteLog.isPending}
        />
      )}

      <div className="grid grid-cols-2 gap-6">
        <QuickFatigueCard />
        <QuickActivityCard
          inProgressActivity={inProgressActivity}
          onRequestFinishActive={() => setFinishModalOpen(true)}
          onRequestDiscardActive={() => void handleDiscardActive()}
        />
      </div>

      <DailyContextQuickAdd />

      {finishModalOpen && inProgressActivity && (
        <FinishActivityModal
          activity={inProgressActivity}
          linkedTemplate={linkedTemplate}
          onClose={() => setFinishModalOpen(false)}
        />
      )}
    </section>
  );
}
