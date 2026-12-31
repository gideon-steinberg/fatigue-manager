import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ActivityKind,
  ActivityLog,
  ActivityLogMutationResponse,
  ActivityLogsResponse,
  ActivityTemplate,
  ActivityTemplatesResponse,
  ChronologyCheckResponse,
  ConvertUpcomingEventInput,
  CopyDailyContextInput,
  CopyDailyContextResponse,
  CreateActivityLogInput,
  CreateActivityTemplateInput,
  CreateDailyContextEntryInput,
  CreateDailyFactorTemplateInput,
  CreateFatigueEntryInput,
  CreateUpcomingEventInput,
  DailyContextEntriesResponse,
  DailyContextEntry,
  DailyFactorTemplate,
  DailyFactorTemplatesResponse,
  EventStatus,
  FatigueEntriesResponse,
  FatigueEntry,
  FinishActivityLogInput,
  InProgressActivityResponse,
  StartActivityLogInput,
  TimelineResponse,
  UpcomingEvent,
  UpcomingEventsResponse,
  UpdateActivityLogInput,
  UpdateActivityTemplateInput,
  UpdateDailyContextEntryInput,
  UpdateDailyFactorTemplateInput,
  UpdateFatigueEntryInput,
  UpdateSettingsInput,
  UpdateUpcomingEventInput,
  UserSettings,
} from '@fatigue/shared';
import { apiRequest, buildQueryString } from './client';

export const queryKeys = {
  fatigueEntries: (params?: { from?: string; to?: string }) =>
    ['fatigueEntries', params ?? {}] as const,
  activityTemplates: (params?: { kind?: ActivityKind; includeArchived?: boolean }) =>
    ['activityTemplates', params ?? {}] as const,
  activityLogs: (params?: {
    from?: string;
    to?: string;
    kind?: ActivityKind;
    status?: 'completed' | 'in_progress' | 'all';
  }) => ['activityLogs', params ?? {}] as const,
  inProgressActivity: ['activityLogs', 'inProgress'] as const,
  dailyFactorTemplates: (params?: { includeArchived?: boolean }) =>
    ['dailyFactorTemplates', params ?? {}] as const,
  dailyContext: (params?: { from?: string; to?: string; factorTemplateId?: string }) =>
    ['dailyContext', params ?? {}] as const,
  events: (params?: { status?: EventStatus; from?: string; to?: string }) =>
    ['events', params ?? {}] as const,
  pendingConversionEvents: ['events', 'pendingConversion'] as const,
  dataChecks: (params?: { from?: string; to?: string }) => ['dataChecks', params ?? {}] as const,
  settings: ['settings'] as const,
  timeline: (params?: { from?: string; to?: string }) => ['timeline', params ?? {}] as const,
};

// --- Fatigue Entries ---

export function useFatigueEntries(
  params?: { from?: string; to?: string },
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.fatigueEntries(params),
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const qs = buildQueryString({
        from: params?.from,
        to: params?.to,
      });
      const res = await apiRequest<FatigueEntriesResponse>(`/api/v1/fatigue-entries${qs}`);
      return res.items;
    },
  });
}

export function useCreateFatigueEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateFatigueEntryInput) =>
      apiRequest<FatigueEntry>('/api/v1/fatigue-entries', { method: 'POST', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useUpdateFatigueEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateFatigueEntryInput }) =>
      apiRequest<FatigueEntry>(`/api/v1/fatigue-entries/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useDeleteFatigueEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/api/v1/fatigue-entries/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

// --- Activity Templates ---

export function useActivityTemplates(params?: { kind?: ActivityKind; includeArchived?: boolean }) {
  return useQuery({
    queryKey: queryKeys.activityTemplates(params),
    queryFn: async () => {
      const qs = buildQueryString({
        kind: params?.kind,
        includeArchived: params?.includeArchived,
      });
      const res = await apiRequest<ActivityTemplatesResponse>(`/api/v1/activity-templates${qs}`);
      return res.items;
    },
  });
}

export function useCreateActivityTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateActivityTemplateInput) =>
      apiRequest<ActivityTemplate>('/api/v1/activity-templates', { method: 'POST', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityTemplates'] });
    },
  });
}

export function useUpdateActivityTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateActivityTemplateInput }) =>
      apiRequest<ActivityTemplate>(`/api/v1/activity-templates/${id}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityTemplates'] });
    },
  });
}

export function useArchiveActivityTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<ActivityTemplate>(`/api/v1/activity-templates/${id}/archive`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityTemplates'] });
    },
  });
}

export function useRestoreActivityTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<ActivityTemplate>(`/api/v1/activity-templates/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityTemplates'] });
    },
  });
}

// --- Activity Logs ---

export function useActivityLogs(params?: {
  from?: string;
  to?: string;
  kind?: ActivityKind;
  status?: 'completed' | 'in_progress' | 'all';
}) {
  return useQuery({
    queryKey: queryKeys.activityLogs(params),
    queryFn: async () => {
      const qs = buildQueryString({
        from: params?.from,
        to: params?.to,
        kind: params?.kind,
        status: params?.status,
      });
      const res = await apiRequest<ActivityLogsResponse>(`/api/v1/activity-logs${qs}`);
      return res.items;
    },
  });
}

export function useInProgressActivity() {
  return useQuery({
    queryKey: queryKeys.inProgressActivity,
    queryFn: async () => {
      const res = await apiRequest<InProgressActivityResponse>('/api/v1/activity-logs/in-progress');
      return res.activity;
    },
  });
}

export function useCreateActivityLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateActivityLogInput) =>
      apiRequest<ActivityLogMutationResponse>('/api/v1/activity-logs', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useStartActivityLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartActivityLogInput) =>
      apiRequest<ActivityLogMutationResponse>('/api/v1/activity-logs/start', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useFinishActivityLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FinishActivityLogInput }) =>
      apiRequest<ActivityLogMutationResponse>(`/api/v1/activity-logs/${id}/finish`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useUpdateActivityLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateActivityLogInput }) =>
      apiRequest<ActivityLog>(`/api/v1/activity-logs/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useDeleteActivityLog() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/api/v1/activity-logs/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

// --- Daily Factor Templates ---

export function useDailyFactorTemplates(params?: { includeArchived?: boolean }) {
  return useQuery({
    queryKey: queryKeys.dailyFactorTemplates(params),
    queryFn: async () => {
      const qs = buildQueryString({ includeArchived: params?.includeArchived });
      const res = await apiRequest<DailyFactorTemplatesResponse>(
        `/api/v1/daily-factor-templates${qs}`,
      );
      return res.items;
    },
  });
}

export function useCreateDailyFactorTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDailyFactorTemplateInput) =>
      apiRequest<DailyFactorTemplate>('/api/v1/daily-factor-templates', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyFactorTemplates'] });
    },
  });
}

export function useUpdateDailyFactorTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateDailyFactorTemplateInput }) =>
      apiRequest<DailyFactorTemplate>(`/api/v1/daily-factor-templates/${id}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyFactorTemplates'] });
    },
  });
}

export function useArchiveDailyFactorTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<DailyFactorTemplate>(`/api/v1/daily-factor-templates/${id}/archive`, {
        method: 'POST',
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyFactorTemplates'] });
    },
  });
}

export function useRestoreDailyFactorTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<DailyFactorTemplate>(`/api/v1/daily-factor-templates/${id}/restore`, {
        method: 'POST',
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyFactorTemplates'] });
    },
  });
}

// --- Daily Context Entries ---

export function useDailyContextEntries(
  params?: { from?: string; to?: string; factorTemplateId?: string },
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: queryKeys.dailyContext(params),
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const qs = buildQueryString({
        from: params?.from,
        to: params?.to,
        factorTemplateId: params?.factorTemplateId,
      });
      const res = await apiRequest<DailyContextEntriesResponse>(`/api/v1/daily-context${qs}`);
      return res.items;
    },
  });
}

export function useCreateDailyContextEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDailyContextEntryInput) =>
      apiRequest<DailyContextEntry>('/api/v1/daily-context', { method: 'POST', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyContext'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useCopyDailyContext() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input?: CopyDailyContextInput) =>
      apiRequest<CopyDailyContextResponse>('/api/v1/daily-context/copy-from-previous-day', {
        method: 'POST',
        body: input ?? {},
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyContext'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useUpdateDailyContextEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateDailyContextEntryInput }) =>
      apiRequest<DailyContextEntry>(`/api/v1/daily-context/${id}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyContext'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useDeleteDailyContextEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/api/v1/daily-context/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['dailyContext'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

// --- Upcoming Events ---

export function useUpcomingEvents(params?: { status?: EventStatus; from?: string; to?: string }) {
  return useQuery({
    queryKey: queryKeys.events(params),
    queryFn: async () => {
      const qs = buildQueryString({
        status: params?.status,
        from: params?.from,
        to: params?.to,
      });
      const res = await apiRequest<UpcomingEventsResponse>(`/api/v1/events${qs}`);
      return res.items;
    },
  });
}

export function usePendingConversionEvents() {
  return useQuery({
    queryKey: queryKeys.pendingConversionEvents,
    queryFn: async () => {
      const res = await apiRequest<UpcomingEventsResponse>('/api/v1/events/pending-conversion');
      return res.items;
    },
  });
}

export function useCreateUpcomingEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateUpcomingEventInput) =>
      apiRequest<UpcomingEvent>('/api/v1/events', { method: 'POST', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['events'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useUpdateUpcomingEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateUpcomingEventInput }) =>
      apiRequest<UpcomingEvent>(`/api/v1/events/${id}`, { method: 'PATCH', body: input }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['events'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useConvertUpcomingEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ConvertUpcomingEventInput }) =>
      apiRequest<ActivityLogMutationResponse>(`/api/v1/events/${id}/convert`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['events'] });
      void qc.invalidateQueries({ queryKey: ['activityLogs'] });
      void qc.invalidateQueries({ queryKey: ['fatigueEntries'] });
      void qc.invalidateQueries({ queryKey: ['dataChecks'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useDeleteUpcomingEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiRequest<void>(`/api/v1/events/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['events'] });
      void qc.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

// --- Chronological Data Checker ---

export function useChronologyCheck(params?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: queryKeys.dataChecks(params),
    queryFn: async () => {
      const qs = buildQueryString({
        from: params?.from,
        to: params?.to,
      });
      return apiRequest<ChronologyCheckResponse>(`/api/v1/data-checks/chronology${qs}`);
    },
  });
}

// --- Settings ---

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: () => apiRequest<UserSettings>('/api/v1/settings'),
    retry: false,
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateSettingsInput) =>
      apiRequest<UserSettings>('/api/v1/settings', { method: 'PATCH', body: input }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: queryKeys.settings });
      const previous = qc.getQueryData<UserSettings>(queryKeys.settings);
      if (input.theme) {
        qc.setQueryData<UserSettings>(queryKeys.settings, {
          theme: input.theme,
          updatedAt: previous?.updatedAt ?? new Date().toISOString(),
        });
      }
      return { previous };
    },
    onError: (_err, _input, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.settings, context.previous);
      }
    },
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.settings, updated);
    },
  });
}

// --- Unified Timeline ---

export function useTimeline(params?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: queryKeys.timeline(params),
    queryFn: async () => {
      const qs = buildQueryString({
        from: params?.from,
        to: params?.to,
      });
      return apiRequest<TimelineResponse>(`/api/v1/timeline${qs}`);
    },
  });
}
