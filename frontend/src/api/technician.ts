import { api } from './client.ts';
import type { JobState } from './jobs.ts';

export type TechnicianOverview = {
  waitingForResponse: number;
  todayTotal: number;
  todayRemaining: number;
  inProgress: number;
  completedThisWeek: number;
  nextJobAt: string | null;
};

export type TechnicianJob = {
  assignmentId: string;
  reference: string;
  assignmentState: 'PROPOSED' | 'CONFIRMED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
  jobState: JobState;
  priority: string;
  serviceName: string;
  categoryName: string;
  problemSummary: string;
  problemDescription: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  customerName: string;
  customerPhone: string | null;
  plannedStart: string;
  plannedEnd: string;
  travelMinutes: number;
  estimatedDurationMinutes: number;
  slaDeadline: string;
  safetyNotes: string | null;
  requiredSkills: string[];
};

export type TechnicianProfile = {
  employeeCode: string;
  fullName: string;
  phone: string | null;
  experienceYears: number;
  qualifications: string | null;
  zones: string[];
  approvedSkills: string[];
  pendingSkills: string[];
  shifts: { dayOfWeek: number; startTime: string; endTime: string }[];
};

export type ProgressUpdate = 'ON_THE_WAY' | 'ARRIVED' | 'START_WORK' | 'COMPLETE';

export const technicianApi = {
  overview: () => api.get<{ overview: TechnicianOverview }>('/api/technician/overview'),
  profile: () => api.get<{ profile: TechnicianProfile }>('/api/technician/profile'),
  jobs: () => api.get<{ jobs: TechnicianJob[] }>('/api/technician/jobs'),
  respond: (assignmentId: string, decision: 'ACCEPT' | 'REJECT', reason?: string) =>
    api.post<{ assignmentState: string; jobState: string }>(
      `/api/technician/jobs/${assignmentId}/respond`,
      { decision, reason },
    ),
  progress: (assignmentId: string, update: ProgressUpdate, note?: string) =>
    api.post<{ assignmentState: string; jobState: string }>(
      `/api/technician/jobs/${assignmentId}/progress`,
      { update, note },
    ),
  reportDelay: (assignmentId: string, minutes: number, reason: string) =>
    api.post<void>(`/api/technician/jobs/${assignmentId}/delay`, { minutes, reason }),
  shareLocation: (assignmentId: string, latitude: number, longitude: number) =>
    api.post<void>(`/api/technician/jobs/${assignmentId}/location`, { latitude, longitude }),
  unavailability: () =>
    api.get<{
      periods: { id: string; kind: string; startsAt: string; endsAt: string; reason: string | null }[];
    }>('/api/technician/unavailability'),
  reportUnavailable: (body: {
    kind: string;
    startsAt: string;
    endsAt: string;
    reason?: string;
  }) => api.post<{ clashingJobs: string[] }>('/api/technician/unavailability', body),
  notifications: () =>
    api.get<{
      notifications: { id: string; title: string; body: string; createdAt: string }[];
    }>('/api/technician/notifications'),
};
