/**
 * Profile, notifications, saved addresses, preferences and feedback — shared by all
 * three dashboards. Every query is scoped to the signed-in user.
 */
import { pool } from '../db/client.ts';
import { badRequest, conflict, forbidden, notFound } from '../http/errors.ts';

export type NotificationView = {
  id: string;
  title: string;
  body: string;
  eventType: string;
  jobReference: string | null;
  createdAt: string;
  readAt: string | null;
};

export async function listOwnNotifications(
  userId: string,
  audience: 'CUSTOMER' | 'TECHNICIAN' | 'COMPANY',
): Promise<NotificationView[]> {
  const result = await pool.query<NotificationView>(
    audience === 'COMPANY'
      ? `SELECT n.id, n.title, n.body, n.event_type AS "eventType",
                j.reference AS "jobReference", n.created_at AS "createdAt", n.read_at AS "readAt"
           FROM notifications n
           LEFT JOIN jobs j ON j.id = n.job_id
          WHERE n.audience = 'COMPANY' AND n.channel = 'IN_APP'
          ORDER BY n.created_at DESC LIMIT 80`
      : `SELECT n.id, n.title, n.body, n.event_type AS "eventType",
                j.reference AS "jobReference", n.created_at AS "createdAt", n.read_at AS "readAt"
           FROM notifications n
           LEFT JOIN jobs j ON j.id = n.job_id
          WHERE n.recipient_user_id = $1 AND n.audience = $2 AND n.channel = 'IN_APP'
          ORDER BY n.created_at DESC LIMIT 80`,
    audience === 'COMPANY' ? [] : [userId, audience],
  );
  return result.rows;
}

export async function unreadCount(
  userId: string,
  audience: 'CUSTOMER' | 'TECHNICIAN' | 'COMPANY',
): Promise<number> {
  const result = await pool.query<{ count: number }>(
    audience === 'COMPANY'
      ? `SELECT COUNT(*)::int AS count FROM notifications
          WHERE audience = 'COMPANY' AND channel = 'IN_APP' AND read_at IS NULL`
      : `SELECT COUNT(*)::int AS count FROM notifications
          WHERE recipient_user_id = $1 AND audience = $2 AND channel = 'IN_APP' AND read_at IS NULL`,
    audience === 'COMPANY' ? [] : [userId, audience],
  );
  return result.rows[0]?.count ?? 0;
}

export async function markNotificationRead(userId: string, id: string): Promise<void> {
  await pool.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
      WHERE id = $1 AND (recipient_user_id = $2 OR audience = 'COMPANY')`,
    [id, userId],
  );
}

export async function markAllRead(
  userId: string,
  audience: 'CUSTOMER' | 'TECHNICIAN' | 'COMPANY',
): Promise<void> {
  if (audience === 'COMPANY') {
    await pool.query(
      `UPDATE notifications SET read_at = now()
        WHERE audience = 'COMPANY' AND channel = 'IN_APP' AND read_at IS NULL`,
    );
    return;
  }
  await pool.query(
    `UPDATE notifications SET read_at = now()
      WHERE recipient_user_id = $1 AND audience = $2 AND channel = 'IN_APP' AND read_at IS NULL`,
    [userId, audience],
  );
}

export type AddressView = {
  id: string;
  label: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
};

async function customerIdFor(userId: string): Promise<string> {
  const found = await pool.query<{ id: string }>(
    'SELECT id FROM customers WHERE user_id = $1',
    [userId],
  );
  if (found.rowCount === 0) throw notFound('No customer profile exists for this account.');
  return found.rows[0]!.id;
}

export async function listAddresses(userId: string): Promise<AddressView[]> {
  const customerId = await customerIdFor(userId);
  const result = await pool.query<AddressView>(
    `SELECT id, label, address_line AS "addressLine", latitude, longitude,
            is_default AS "isDefault"
       FROM customer_addresses WHERE customer_id = $1
       ORDER BY is_default DESC, created_at`,
    [customerId],
  );
  return result.rows;
}

export async function addAddress(
  userId: string,
  input: {
    label: string;
    addressLine: string;
    latitude?: number;
    longitude?: number;
    isDefault?: boolean;
  },
): Promise<AddressView> {
  const customerId = await customerIdFor(userId);
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    if (input.isDefault) {
      await tx.query('UPDATE customer_addresses SET is_default = false WHERE customer_id = $1', [
        customerId,
      ]);
    }
    const inserted = await tx.query<AddressView>(
      `INSERT INTO customer_addresses (customer_id, label, address_line, latitude, longitude, is_default)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, label, address_line AS "addressLine", latitude, longitude, is_default AS "isDefault"`,
      [
        customerId,
        input.label.trim(),
        input.addressLine.trim(),
        input.latitude ?? null,
        input.longitude ?? null,
        input.isDefault ?? false,
      ],
    );
    await tx.query('COMMIT');
    return inserted.rows[0]!;
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

export async function deleteAddress(userId: string, id: string): Promise<void> {
  const customerId = await customerIdFor(userId);
  const result = await pool.query(
    'DELETE FROM customer_addresses WHERE id = $1 AND customer_id = $2',
    [id, customerId],
  );
  if (result.rowCount === 0) throw notFound('Address not found.');
}

export type Preferences = {
  notifyInApp: boolean;
  notifyWhatsapp: boolean;
  notifySms: boolean;
};

export async function getPreferences(userId: string): Promise<Preferences> {
  const result = await pool.query<{
    notifyInApp: boolean;
    notifyWhatsapp: boolean;
    notifySms: boolean;
  }>(
    `SELECT notify_in_app AS "notifyInApp",
            notify_whatsapp AS "notifyWhatsapp",
            notify_sms AS "notifySms"
       FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  return (
    result.rows[0] ?? { notifyInApp: true, notifyWhatsapp: true, notifySms: true }
  );
}

export async function savePreferences(userId: string, prefs: Preferences): Promise<Preferences> {
  await pool.query(
    `INSERT INTO user_preferences (user_id, notify_in_app, notify_whatsapp, notify_sms)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE
       SET notify_in_app = EXCLUDED.notify_in_app,
           notify_whatsapp = EXCLUDED.notify_whatsapp,
           notify_sms = EXCLUDED.notify_sms,
           updated_at = now()`,
    [userId, prefs.notifyInApp, prefs.notifyWhatsapp, prefs.notifySms],
  );
  return prefs;
}

export async function submitFeedback(
  userId: string,
  reference: string,
  input: {
    technicalQuality: number;
    punctuality: number;
    professionalism: number;
    communication: number;
    overallSatisfaction: number;
    comment?: string;
  },
): Promise<void> {
  const job = await pool.query<{ id: string; state: string; technicianId: string }>(
    `SELECT j.id, j.state::text AS state, a.technician_id AS "technicianId"
       FROM jobs j
       JOIN customers c ON c.id = j.customer_id
       JOIN assignments a ON a.job_id = j.id AND a.state = 'COMPLETED'
      WHERE j.reference = $1 AND c.user_id = $2
      ORDER BY a.created_at DESC LIMIT 1`,
    [reference, userId],
  );
  if (job.rowCount === 0) {
    throw forbidden('Feedback can only be left on your own completed visits.');
  }
  if (job.rows[0]!.state !== 'COMPLETED') {
    throw conflict('NOT_COMPLETE', 'This request is not finished yet.');
  }

  try {
    await pool.query(
      `INSERT INTO feedback (
         job_id, technician_id, submitted_by_user_id,
         technical_quality, punctuality, professionalism, communication,
         overall_satisfaction, comment
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        job.rows[0]!.id,
        job.rows[0]!.technicianId,
        userId,
        input.technicalQuality,
        input.punctuality,
        input.professionalism,
        input.communication,
        input.overallSatisfaction,
        input.comment ?? null,
      ],
    );
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { constraint?: string }).constraint === 'feedback_job_unique'
    ) {
      throw conflict('ALREADY_REVIEWED', 'You have already reviewed this visit.');
    }
    throw error;
  }
}

export async function listOwnFeedback(userId: string): Promise<
  { reference: string; overallSatisfaction: number; comment: string | null; createdAt: string }[]
> {
  const result = await pool.query<{
    reference: string;
    overallSatisfaction: number;
    comment: string | null;
    createdAt: string;
  }>(
    `SELECT j.reference, f.overall_satisfaction AS "overallSatisfaction",
            f.comment, f.created_at AS "createdAt"
       FROM feedback f
       JOIN jobs j ON j.id = f.job_id
      WHERE f.submitted_by_user_id = $1
      ORDER BY f.created_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function listAllFeedback(): Promise<
  {
    reference: string;
    customerName: string;
    overallSatisfaction: number;
    comment: string | null;
    createdAt: string;
  }[]
> {
  const result = await pool.query<{
    reference: string;
    customerName: string;
    overallSatisfaction: number;
    comment: string | null;
    createdAt: string;
  }>(
    `SELECT j.reference, u.full_name AS "customerName",
            f.overall_satisfaction AS "overallSatisfaction",
            f.comment, f.created_at AS "createdAt"
       FROM feedback f
       JOIN jobs j ON j.id = f.job_id
       JOIN users u ON u.id = f.submitted_by_user_id
      ORDER BY f.created_at DESC LIMIT 100`,
  );
  return result.rows;
}

/** Used only to keep TypeScript honest — ratings are 1–5. */
export function assertRating(n: number): void {
  if (!Number.isInteger(n) || n < 1 || n > 5) throw badRequest('RATING', 'Ratings are 1 to 5.');
}
