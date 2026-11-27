import { api } from './client.ts';

export type Category = {
  code: string;
  name: string;
  description: string;
  iconKey: string | null;
  serviceCount: number;
};

export type Service = {
  code: string;
  name: string;
  description: string;
  estimatedDurationMinutes: number;
  responseHours: number;
  isSafetyCritical: boolean;
};

export type JobState =
  | 'PENDING'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'UNASSIGNED';

export type JobSummary = {
  reference: string;
  state: JobState;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  categoryName: string;
  serviceName: string;
  addressLine: string;
  zoneName: string | null;
  slaDeadline: string;
  createdAt: string;
};

export type JobDetail = JobSummary & {
  problemSummary: string;
  problemDescription: string;
  safetyNotes: string | null;
  additionalNotes: string | null;
  estimatedDurationMinutes: number;
  preferredWindowStart: string | null;
  preferredWindowEnd: string | null;
  unassignedReason: string | null;
  safetyEscalated: boolean;
  history: { state: JobState; reason: string | null; occurredAt: string }[];
  visit: { firstName: string; trade: string; eta: string } | null;
};

export type NewRequest = {
  serviceCode: string;
  problemSummary: string;
  problemDescription: string;
  addressLine: string;
  latitude: number;
  longitude: number;
  safetyRisk: 'NONE' | 'POSSIBLE' | 'IMMEDIATE';
  severity: 'MINOR' | 'MODERATE' | 'SEVERE';
  impact: 'SINGLE_ROOM' | 'WHOLE_PROPERTY' | 'MULTIPLE_PROPERTIES';
  statedUrgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  safetyNotes?: string;
  additionalNotes?: string;
};

export const catalogApi = {
  categories: () => api.get<{ categories: Category[] }>('/api/catalog/categories'),
  services: (code: string) =>
    api.get<{ services: Service[] }>(`/api/catalog/categories/${code}/services`),
};

export type RoutePoint = { latitude: number; longitude: number };

export type CustomerTracking = {
  firstName: string;
  trade: string;
  addressLine: string;
  destination: RoutePoint;
  engineer: RoutePoint & { updatedAt: string | null };
  path: RoutePoint[];
  travelMinutes: number;
  delayMinutes: number;
  etaMinutes: number;
  travelSource: 'ROAD' | 'ESTIMATE';
  delayReason: string | null;
};

export const jobsApi = {
  list: () => api.get<{ jobs: JobSummary[] }>('/api/jobs'),
  get: (reference: string) => api.get<{ job: JobDetail }>(`/api/jobs/${reference}`),
  tracking: (reference: string) =>
    api.get<{ tracking: CustomerTracking }>(`/api/jobs/${reference}/tracking`),
  /**
   * The key is generated once per filled-in form, so pressing submit twice, or a retry
   * after the connection drops, still produces one job.
   */
  create: (body: NewRequest, idempotencyKey: string) =>
    api.post<{ job: JobDetail }>('/api/jobs', body, { 'Idempotency-Key': idempotencyKey }),
  cancel: (reference: string, reason: string) =>
    api.post<{ job: JobDetail }>(`/api/jobs/${reference}/cancel`, { reason }),
};
