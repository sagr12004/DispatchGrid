/**
 * Live route for one accepted visit.
 *
 * The customer sees the engineer's first name, a route, and how long it should take.
 * Phone numbers, surnames and employee codes are never selected. The position is only
 * returned while that engineer has accepted this job and has not started work yet.
 *
 * Road geometry comes from the public OpenStreetMap router when it answers. Otherwise
 * the line is straight and the time is the same city estimate used for scheduling,
 * labelled ESTIMATE so it is not mistaken for a routed answer.
 */
import { pool } from '../db/client.ts';
import { forbidden, notFound } from '../http/errors.ts';
import { estimateTravelMinutes } from '../scheduling/eligibility.ts';

export type RoutePoint = { latitude: number; longitude: number };

export type CustomerTracking = {
  firstName: string;
  trade: string;
  addressLine: string;
  destination: RoutePoint;
  engineer: RoutePoint & { updatedAt: string | null };
  /** Latitude/longitude pairs, engineer first and the address last. */
  path: RoutePoint[];
  travelMinutes: number;
  delayMinutes: number;
  /** Travel plus any lateness the engineer has reported. */
  etaMinutes: number;
  travelSource: 'ROAD' | 'ESTIMATE';
  delayReason: string | null;
};

type TrackingRow = {
  firstName: string;
  trade: string;
  addressLine: string;
  destLat: number;
  destLng: number;
  engLat: number;
  engLng: number;
  updatedAt: string | null;
  distanceKm: number;
  delayMinutes: number;
  delayReason: string | null;
};

async function roadRoute(
  from: RoutePoint,
  to: RoutePoint,
): Promise<{ minutes: number; path: RoutePoint[] } | null> {
  if (process.env.NODE_ENV === 'test') return null;

  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${from.longitude},${from.latitude};${to.longitude},${to.latitude}` +
    `?overview=full&geometries=geojson`;

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      routes?: { duration?: number; geometry?: { coordinates?: [number, number][] } }[];
    };
    const route = body.routes?.[0];
    const coordinates = route?.geometry?.coordinates;
    if (!route?.duration || !coordinates || coordinates.length < 2) return null;
    return {
      minutes: Math.max(1, Math.ceil(route.duration / 60)),
      path: coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
    };
  } catch {
    return null;
  }
}

export async function getCustomerTracking(
  userId: string,
  reference: string,
): Promise<CustomerTracking> {
  const owned = await pool.query<{ state: string }>(
    `SELECT j.state::text AS state
       FROM jobs j JOIN customers c ON c.id = j.customer_id
      WHERE j.reference = $1 AND c.user_id = $2`,
    [reference, userId],
  );
  if (owned.rowCount === 0) throw notFound('No request with that reference.');
  if (owned.rows[0]!.state !== 'ACCEPTED') {
    throw notFound('The map is available once the engineer has accepted and is still on the way.');
  }

  const result = await pool.query<TrackingRow>(
    `SELECT split_part(u.full_name, ' ', 1) AS "firstName",
            cat.name AS trade,
            j.address_line AS "addressLine",
            ST_Y(j.location::geometry) AS "destLat",
            ST_X(j.location::geometry) AS "destLng",
            ST_Y(COALESCE(t.current_location, t.base_location)::geometry) AS "engLat",
            ST_X(COALESCE(t.current_location, t.base_location)::geometry) AS "engLng",
            t.location_updated_at AS "updatedAt",
            ST_Distance(COALESCE(t.current_location, t.base_location), j.location) / 1000
              AS "distanceKm",
            a.delay_minutes AS "delayMinutes",
            a.delay_reason AS "delayReason"
       FROM jobs j
       JOIN assignments a ON a.job_id = j.id AND a.state = 'ACCEPTED'
       JOIN technicians t ON t.id = a.technician_id
       JOIN users u ON u.id = t.user_id
       JOIN service_categories cat ON cat.id = j.category_id
      WHERE j.reference = $1
      ORDER BY a.accepted_at DESC NULLS LAST
      LIMIT 1`,
    [reference],
  );
  if (result.rowCount === 0) {
    throw notFound('The map is available once the engineer has accepted and is still on the way.');
  }

  const row = result.rows[0]!;
  const engineer = { latitude: row.engLat, longitude: row.engLng };
  const destination = { latitude: row.destLat, longitude: row.destLng };
  const road = await roadRoute(engineer, destination);
  const travelMinutes = road?.minutes ?? estimateTravelMinutes(Number(row.distanceKm));
  const delayMinutes = row.delayMinutes;

  return {
    firstName: row.firstName,
    trade: row.trade,
    addressLine: row.addressLine,
    destination,
    engineer: { ...engineer, updatedAt: row.updatedAt },
    path: road?.path ?? [engineer, destination],
    travelMinutes,
    delayMinutes,
    etaMinutes: travelMinutes + delayMinutes,
    travelSource: road ? 'ROAD' : 'ESTIMATE',
    delayReason: row.delayReason,
  };
}

/** Writes the engineer's latest position. Only their own accepted job may move it. */
export async function shareLocation(
  userId: string,
  assignmentId: string,
  latitude: number,
  longitude: number,
): Promise<void> {
  const updated = await pool.query(
    `UPDATE technicians t
        SET current_location = ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
            location_updated_at = now()
       FROM assignments a
      WHERE a.id = $1
        AND a.technician_id = t.id
        AND a.state = 'ACCEPTED'
        AND t.user_id = $2`,
    [assignmentId, userId, longitude, latitude],
  );
  if (updated.rowCount === 0) {
    throw forbidden('Share your location only on a job you have accepted.');
  }
}
