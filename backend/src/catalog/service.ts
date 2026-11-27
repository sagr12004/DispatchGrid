import { pool } from '../db/client.ts';
import { notFound } from '../http/errors.ts';

export type CategoryView = {
  code: string;
  name: string;
  description: string;
  iconKey: string | null;
  serviceCount: number;
};

export type ServiceView = {
  code: string;
  name: string;
  description: string;
  estimatedDurationMinutes: number;
  /** How long the company gives itself to finish, counted from the request. */
  responseHours: number;
  isSafetyCritical: boolean;
};

/**
 * Inactive rows are filtered out here rather than deleted, because a retired service
 * is still referenced by old jobs and those must stay readable.
 */
export async function listCategories(): Promise<CategoryView[]> {
  const result = await pool.query<CategoryView>(
    `SELECT c.code, c.name, c.description, c.icon_key AS "iconKey",
            COUNT(s.id)::int AS "serviceCount"
       FROM service_categories c
       LEFT JOIN services s ON s.category_id = c.id AND s.is_active
      WHERE c.is_active
      GROUP BY c.id
      ORDER BY c.name`,
  );
  return result.rows;
}

export async function listServices(categoryCode: string): Promise<ServiceView[]> {
  const category = await pool.query(
    `SELECT id FROM service_categories WHERE code = $1 AND is_active`,
    [categoryCode],
  );
  if (category.rowCount === 0) throw notFound('That service category does not exist.');

  const result = await pool.query<ServiceView>(
    `SELECT s.code, s.name, s.description,
            s.default_duration_minutes AS "estimatedDurationMinutes",
            s.sla_hours AS "responseHours",
            s.is_safety_critical AS "isSafetyCritical"
       FROM services s
      WHERE s.category_id = $1 AND s.is_active
      ORDER BY s.sla_hours, s.name`,
    [category.rows[0]!.id],
  );
  return result.rows;
}
