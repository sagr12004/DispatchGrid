import { api } from './client.ts';
import type { JobState } from './jobs.ts';

export type Overview = {
  total: number;
  pending: number;
  unassigned: number;
  assigned: number;
  accepted: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  emergenciesWaiting: number;
  slaBreached: number;
  slaAtRisk: number;
  techniciansActive: number;
  skillsAwaitingVerification: number;
};

export type QueueItem = {
  reference: string;
  state: JobState;
  priority: string;
  categoryCode: string;
  categoryName: string;
  serviceName: string;
  customerName: string;
  addressLine: string;
  zoneName: string | null;
  slaDeadline: string;
  createdAt: string;
  safetyEscalated: boolean;
  inconsistencyFlagged: boolean;
  assignedTo: string | null;
};

export type AdminJobDetail = QueueItem & {
  problemSummary: string;
  problemDescription: string;
  safetyNotes: string | null;
  additionalNotes: string | null;
  customerPhone: string | null;
  estimatedDurationMinutes: number;
  customerStatedUrgency: string | null;
  unassignedReason: string | null;
  priorityTrace: { rule: string; detail: string }[];
  requiredSkills: string[];
  history: { state: JobState; reason: string | null; occurredAt: string }[];
  assignment: {
    id: string;
    technicianName: string;
    employeeCode: string;
    state: string;
    plannedStart: string;
    plannedEnd: string;
    selectionReason: string | null;
    overrideReason: string | null;
  } | null;
};

export type Candidate = {
  technicianId: string;
  employeeCode: string;
  fullName: string;
  homeZone: string | null;
  distanceKm: number;
  travelMinutes: number;
  travelSource: 'ROAD' | 'ESTIMATE';
  proposedStart: string;
  proposedEnd: string;
  score: number;
  missesSla: boolean;
  jobsAlreadyToday: number;
  reasons: string[];
};

export type CandidateReport = {
  jobReference: string;
  requiredSkills: { code: string; name: string; requiresVerification: boolean }[];
  travelSource: 'ROAD' | 'ESTIMATE';
  candidates: Candidate[];
  rejected: { technicianId: string; fullName: string; employeeCode: string; reason: string }[];
  noCandidateExplanation: string | null;
};

export type TechnicianListItem = {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  experienceYears: number;
  status: string;
  zones: string[];
  approvedSkills: string[];
  pendingSkills: string[];
  jobsToday: number;
  openJobs: number;
};

export type PendingVerification = {
  technicianSkillId: string;
  technicianName: string;
  employeeCode: string;
  skillName: string;
  requiresVerification: boolean;
  declaredAt: string;
  documentCount: number;
};

export const adminApi = {
  overview: () => api.get<{ overview: Overview }>('/api/admin/overview'),
  jobs: (filter: { category?: string; state?: string } = {}) => {
    const query = new URLSearchParams();
    if (filter.category) query.set('category', filter.category);
    if (filter.state) query.set('state', filter.state);
    const suffix = query.toString();
    return api.get<{ jobs: QueueItem[] }>(`/api/admin/jobs${suffix ? `?${suffix}` : ''}`);
  },
  job: (reference: string) => api.get<{ job: AdminJobDetail }>(`/api/admin/jobs/${reference}`),
  candidates: (reference: string) =>
    api.get<CandidateReport>(`/api/admin/jobs/${reference}/candidates`),
  assign: (
    reference: string,
    body: {
      technicianId: string;
      plannedStart: string;
      plannedEnd: string;
      overrideReason?: string;
    },
  ) =>
    api.post<{ assignmentId: string; state: string; overridden: boolean }>(
      `/api/admin/jobs/${reference}/assign`,
      body,
    ),
  technicians: () => api.get<{ technicians: TechnicianListItem[] }>('/api/admin/technicians'),
  verifications: () =>
    api.get<{ verifications: PendingVerification[] }>('/api/admin/verifications'),
  decideVerification: (id: string, decision: 'APPROVED' | 'REJECTED', reason: string) =>
    api.post<void>(`/api/admin/verifications/${id}`, { decision, reason }),
  notifications: () =>
    api.get<{
      notifications: { id: string; title: string; body: string; createdAt: string }[];
    }>('/api/admin/notifications'),
  customers: () =>
    api.get<{
      customers: {
        fullName: string;
        email: string;
        phone: string | null;
        requestCount: number;
        createdAt: string;
      }[];
    }>('/api/admin/customers'),
  users: () =>
    api.get<{
      users: { fullName: string; email: string; role: string; status: string; createdAt: string }[];
    }>('/api/admin/users'),
  audit: () =>
    api.get<{
      entries: { action: string; entityType: string; actor: string | null; occurredAt: string }[];
    }>('/api/admin/audit'),
  feedback: () =>
    api.get<{
      feedback: {
        reference: string;
        customerName: string;
        overallSatisfaction: number;
        comment: string | null;
        createdAt: string;
      }[];
    }>('/api/admin/feedback'),
};
