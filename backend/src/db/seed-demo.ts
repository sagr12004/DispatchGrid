/**
 * Twenty technicians (via the staff seed) and one hundred jobs.
 *
 * Safe to run again: demo jobs are deleted by their DG-DEMO reference and written back.
 * Real requests the customer typed in are left alone.
 *
 * Run:  npm run db:seed:demo
 */
import { hashPassword } from '../auth/password.ts';
import { pool } from './client.ts';
import { seed } from './seed.ts';
import { DEMO_PASSWORD, seedStaff } from './seed-staff.ts';

const ZONES = [
  { code: 'MYS_N', lon: 76.65, lat: 12.34, label: 'Mysore North' },
  { code: 'MYS_S', lon: 76.65, lat: 12.26, label: 'Mysore South' },
  { code: 'BLR_E', lon: 77.69, lat: 12.99, label: 'Bangalore East' },
  { code: 'BLR_W', lon: 77.52, lat: 12.99, label: 'Bangalore West' },
] as const;

const SERVICES = [
  'ELEC_FAN_LIGHT',
  'ELEC_SOCKET_FIT',
  'ELEC_WIRING_REPAIR',
  'PLUMB_LEAK',
  'PLUMB_TAP_FIX',
  'PLUMB_BLOCKAGE',
  'AC_SERVICE',
  'AC_NOT_COOLING',
  'AC_GAS_REFILL',
];

const FIRST = ['Asha', 'Rahul', 'Neha', 'Vikram', 'Sara', 'Arjun', 'Diya', 'Kabir', 'Ananya', 'Dev'];
const LAST = ['Rao', 'Shah', 'Iyer', 'Khan', 'Patel', 'Das', 'Nair', 'Reddy', 'Joshi', 'Bose'];

async function main(): Promise<void> {
  await seed();
  await seedStaff();

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const customerIds: string[] = [];

  for (let i = 1; i <= 20; i += 1) {
    const email =
      i === 1 ? 'asha.rao@dispatchgrid.local' : `customer${String(i).padStart(2, '0')}@dispatchgrid.local`;
    const fullName = i === 1 ? 'Asha Rao' : `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`;
    const user = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, full_name, phone, role)
       VALUES ($1, $2, $3, $4, 'CUSTOMER')
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [email, passwordHash, fullName, `+91 98450 ${String(30000 + i)}`],
    );
    const customer = await pool.query<{ id: string }>(
      `INSERT INTO customers (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
       RETURNING id`,
      [user.rows[0]!.id],
    );
    customerIds.push(customer.rows[0]!.id);
  }

  await pool.query(`DELETE FROM jobs WHERE reference LIKE 'DG-DEMO-%'`);

  const techs = await pool.query<{ id: string; code: string }>(
    `SELECT id, employee_code AS code FROM technicians ORDER BY employee_code`,
  );
  if (techs.rowCount !== 20) {
    throw new Error(`Expected 20 technicians, found ${techs.rowCount ?? 0}.`);
  }

  for (let n = 1; n <= 100; n += 1) {
    const zone = ZONES[n % ZONES.length]!;
    const serviceCode = SERVICES[n % SERVICES.length]!;
    const reference = `DG-DEMO-${String(n).padStart(3, '0')}`;
    const lon = zone.lon + ((n % 7) - 3) * 0.008;
    const lat = zone.lat + ((n % 5) - 2) * 0.006;
    const point = `SRID=4326;POINT(${lon} ${lat})`;

    let state = 'PENDING';
    if (n > 50 && n <= 75) state = 'ACCEPTED';
    else if (n > 75 && n <= 90) state = 'COMPLETED';
    else if (n > 90) state = 'CANCELLED';

    const job = await pool.query<{ id: string; serviceId: string }>(
      `INSERT INTO jobs (
         reference, customer_id, category_id, service_id, zone_id,
         problem_summary, problem_description, address_line, location,
         estimated_duration_minutes, sla_deadline, priority, customer_stated_urgency, state
       )
       SELECT $1, $2, s.category_id, s.id,
              (SELECT id FROM service_zones WHERE code = $3),
              s.name, s.description, $4, ST_GeogFromText($5),
              s.default_duration_minutes, now() + interval '2 days', 'MEDIUM', 'MEDIUM', $6::job_state
         FROM services s WHERE s.code = $7
       RETURNING id, service_id AS "serviceId"`,
      [
        reference,
        customerIds[(n - 1) % customerIds.length],
        zone.code,
        `${12 + (n % 40)} Demo Road, ${zone.label}`,
        point,
        state,
        serviceCode,
      ],
    );
    const jobId = job.rows[0]!.id;

    await pool.query(
      `INSERT INTO job_requirements (job_id, skill_id, is_mandatory)
       SELECT $1, skill_id, is_mandatory FROM service_skill_requirements WHERE service_id = $2`,
      [jobId, job.rows[0]!.serviceId],
    );
    await pool.query(
      `INSERT INTO job_status_history (job_id, from_state, to_state, reason)
       VALUES ($1, NULL, $2::job_state, 'Demo request')`,
      [jobId, state],
    );

    if (state === 'PENDING' || state === 'CANCELLED') continue;

    const slot = n - 51;
    const tech = techs.rows[Math.abs(slot) % techs.rows.length]!;
    // A few weeks out, so these live visits do not sit on top of a real booking.
    const day = state === 'ACCEPTED' ? 30 + Math.floor(Math.max(slot, 0) / 20) : 1;
    const hour = 9 + (Math.abs(n) % 6);
    const assignmentState = state === 'COMPLETED' ? 'COMPLETED' : 'ACCEPTED';

    await pool.query(
      `INSERT INTO assignments (
         job_id, technician_id, planned_start, planned_end, travel_seconds, state, accepted_at, completed_at
       ) VALUES (
         $1, $2,
         date_trunc('day', now()) + make_interval(days => $3::int, hours => $4::int),
         date_trunc('day', now()) + make_interval(days => $3::int, hours => $4::int, mins => 90),
         900, $5::assignment_state,
         CASE WHEN $5::text IN ('ACCEPTED', 'COMPLETED') THEN now() ELSE NULL END,
         CASE WHEN $5::text = 'COMPLETED' THEN now() ELSE NULL END
       )`,
      [jobId, tech.id, day, hour, assignmentState],
    );
  }

  console.log('seeded 20 technicians and 100 demo jobs (DG-DEMO-001 to DG-DEMO-100)');
  console.log('Admin: admin@dispatchgrid.local');
  console.log('Customer with a live visit: asha.rao@dispatchgrid.local');
  console.log('Engineer: anita.desai@dispatchgrid.local');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
