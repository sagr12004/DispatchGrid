import { Router } from 'express';
import { z } from 'zod';
import {
  addAddress,
  deleteAddress,
  getPreferences,
  listAddresses,
  listOwnFeedback,
  listOwnNotifications,
  markAllRead,
  markNotificationRead,
  savePreferences,
  submitFeedback,
  unreadCount,
} from '../../account/service.ts';
import { changePassword, loadActiveUser, updateProfile } from '../../auth/service.ts';
import { permissionsFor, type UserRole } from '../../auth/permissions.ts';
import { forbidden } from '../errors.ts';
import { authenticate } from '../middleware/authenticate.ts';

export const accountRouter = Router();

accountRouter.use(authenticate);

function audienceFor(role: UserRole): 'CUSTOMER' | 'TECHNICIAN' | 'COMPANY' {
  if (role === 'CUSTOMER') return 'CUSTOMER';
  if (role === 'TECHNICIAN') return 'TECHNICIAN';
  return 'COMPANY';
}

const profileBody = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(8).max(20).optional().nullable(),
});

const passwordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12, 'Use at least 12 characters.').max(200),
});

const prefsBody = z.object({
  notifyInApp: z.boolean(),
  notifyWhatsapp: z.boolean(),
  notifySms: z.boolean(),
});

const addressBody = z.object({
  label: z.string().min(2).max(40),
  addressLine: z.string().min(5).max(300),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  isDefault: z.boolean().optional(),
});

const feedbackBody = z.object({
  technicalQuality: z.number().int().min(1).max(5),
  punctuality: z.number().int().min(1).max(5),
  professionalism: z.number().int().min(1).max(5),
  communication: z.number().int().min(1).max(5),
  overallSatisfaction: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

accountRouter.get('/me', async (req, res) => {
  const user = await loadActiveUser(req.auth!.userId);
  res.json({ user, permissions: permissionsFor(user.role) });
});

accountRouter.patch('/me', async (req, res) => {
  const input = profileBody.parse(req.body);
  const user = await updateProfile(req.auth!.userId, {
    fullName: input.fullName,
    phone: input.phone ?? null,
  });
  res.json({ user });
});

accountRouter.post('/me/password', async (req, res) => {
  const input = passwordBody.parse(req.body);
  await changePassword(req.auth!.userId, input.currentPassword, input.newPassword);
  res.status(204).send();
});

accountRouter.get('/notifications', async (req, res) => {
  const audience = audienceFor(req.auth!.role);
  res.json({
    notifications: await listOwnNotifications(req.auth!.userId, audience),
    unread: await unreadCount(req.auth!.userId, audience),
  });
});

accountRouter.post('/notifications/read-all', async (req, res) => {
  await markAllRead(req.auth!.userId, audienceFor(req.auth!.role));
  res.status(204).send();
});

accountRouter.post('/notifications/:id/read', async (req, res) => {
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  await markNotificationRead(req.auth!.userId, id);
  res.status(204).send();
});

accountRouter.get('/preferences', async (req, res) => {
  res.json({ preferences: await getPreferences(req.auth!.userId) });
});

accountRouter.put('/preferences', async (req, res) => {
  const prefs = prefsBody.parse(req.body);
  res.json({ preferences: await savePreferences(req.auth!.userId, prefs) });
});

accountRouter.get('/addresses', async (req, res) => {
  if (req.auth!.role !== 'CUSTOMER') throw forbidden();
  res.json({ addresses: await listAddresses(req.auth!.userId) });
});

accountRouter.post('/addresses', async (req, res) => {
  if (req.auth!.role !== 'CUSTOMER') throw forbidden();
  const input = addressBody.parse(req.body);
  res.status(201).json({ address: await addAddress(req.auth!.userId, input) });
});

accountRouter.delete('/addresses/:id', async (req, res) => {
  if (req.auth!.role !== 'CUSTOMER') throw forbidden();
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  await deleteAddress(req.auth!.userId, id);
  res.status(204).send();
});

accountRouter.get('/feedback', async (req, res) => {
  if (req.auth!.role !== 'CUSTOMER') throw forbidden();
  res.json({ feedback: await listOwnFeedback(req.auth!.userId) });
});

accountRouter.post('/feedback/:reference', async (req, res) => {
  if (req.auth!.role !== 'CUSTOMER') throw forbidden();
  const { reference } = z.object({ reference: z.string().min(3) }).parse(req.params);
  const input = feedbackBody.parse(req.body);
  await submitFeedback(req.auth!.userId, reference, input);
  res.status(201).json({ ok: true });
});
