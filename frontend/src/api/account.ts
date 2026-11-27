import { api, type AuthUser } from './client.ts';

export type NotificationItem = {
  id: string;
  title: string;
  body: string;
  eventType: string;
  jobReference: string | null;
  createdAt: string;
  readAt: string | null;
};

export type Address = {
  id: string;
  label: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
};

export type Preferences = {
  notifyInApp: boolean;
  notifyWhatsapp: boolean;
  notifySms: boolean;
};

export const accountApi = {
  me: () => api.get<{ user: AuthUser; permissions: string[] }>('/api/account/me'),
  updateProfile: (body: { fullName: string; phone: string | null }) =>
    api.patch<{ user: AuthUser }>('/api/account/me', body),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    api.post<void>('/api/account/me/password', body),
  notifications: () =>
    api.get<{ notifications: NotificationItem[]; unread: number }>('/api/account/notifications'),
  markRead: (id: string) => api.post<void>(`/api/account/notifications/${id}/read`),
  markAllRead: () => api.post<void>('/api/account/notifications/read-all'),
  preferences: () => api.get<{ preferences: Preferences }>('/api/account/preferences'),
  savePreferences: (body: Preferences) =>
    api.put<{ preferences: Preferences }>('/api/account/preferences', body),
  addresses: () => api.get<{ addresses: Address[] }>('/api/account/addresses'),
  addAddress: (body: {
    label: string;
    addressLine: string;
    latitude?: number;
    longitude?: number;
    isDefault?: boolean;
  }) => api.post<{ address: Address }>('/api/account/addresses', body),
  deleteAddress: (id: string) => api.delete<void>(`/api/account/addresses/${id}`),
  feedback: () =>
    api.get<{
      feedback: { reference: string; overallSatisfaction: number; comment: string | null; createdAt: string }[];
    }>('/api/account/feedback'),
  submitFeedback: (
    reference: string,
    body: {
      technicalQuality: number;
      punctuality: number;
      professionalism: number;
      communication: number;
      overallSatisfaction: number;
      comment?: string;
    },
  ) => api.post<{ ok: boolean }>(`/api/account/feedback/${reference}`, body),
};
