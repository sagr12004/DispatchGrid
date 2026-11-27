/**
 * Integration tests for the rules the database itself must enforce.
 *
 * These run against the real dispatchgrid_test database. They are deliberately not
 * mocked: an exclusion constraint and a unique index only exist in PostgreSQL, so a
 * mock would prove nothing about the behaviour we depend on.
 *
 * Prerequisites:
 *   .env exists with PGPASSWORD
 *   $env:NODE_ENV="test"; npm run db:setup; npm run db:migrate
 *
 * Run:  $env:NODE_ENV="test"; npm test
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { connectionString, env } from '../../src/config/env.ts';

const { Pool } = pg;

const pool = new Pool({ connectionString: connectionString(env.pg.testDatabase) });

/** Fixture identifiers, recreated before each test so cases never share state. */
const ids = {
  customerUser: '11111111-1111-1111-1111-111111111111',
  techUserA: '22222222-2222-2222-2222-222222222222',
  techUserB: '22222222-2222-2222-2222-222222222223',
  customer: '33333333-3333-3333-3333-333333333333',
  techA: '44444444-4444-4444-4444-444444444444',
  techB: '44444444-4444-4444-4444-444444444445',
  category: '55555555-5555-5555-5555-555555555555',
  service: '66666666-6666-6666-6666-666666666666',
  jobOne: '77777777-7777-7777-7777-777777777777',
  jobTwo: '77777777-7777-7777-7777-777777777778',
};

/** Mysore, roughly. Longitude first, which is the order PostGIS expects. */
const mysorePoint = `ST_GeogFromText('SRID=4326;POINT(76.6394 12.2958)')`;

async function resetFixtures(): Promise<void> {
  await pool.query(`
    TRUNCATE assignments, job_status_history, job_requirements, jobs,
      technician_service_zones, technician_skills, technicians,
      customers, users, services, service_categories, skills
    RESTART IDENTITY CASCADE
  `);

  await pool.query(
    `INSERT INTO users (id, email, password_hash, full_name, role) VALUES
      ($1, 'customer@test.local', 'hash', 'Test Customer', 'CUSTOMER'),
      ($2, 'tech.a@test.local', 'hash', 'Technician A', 'TECHNICIAN'),
      ($3, 'tech.b@test.local', 'hash', 'Technician B', 'TECHNICIAN')`,
    [ids.customerUser, ids.techUserA, ids.techUserB],
  );

  await pool.query(`INSERT INTO customers (id, user_id) VALUES ($1, $2)`, [
    ids.customer,
    ids.customerUser,
  ]);

  await pool.query(
    `INSERT INTO technicians (id, user_id, employee_code, base_location) VALUES
      ($1, $2, 'TECH-A', ${mysorePoint}),
      ($3, $4, 'TECH-B', ${mysorePoint})`,
    [ids.techA, ids.techUserA, ids.techB, ids.techUserB],
  );

  await pool.query(
    `INSERT INTO service_categories (id, code, name, description)
     VALUES ($1, 'ELECTRICAL', 'Electrical services', 'Wiring and electrical repair')`,
    [ids.category],
  );

  await pool.query(
    `INSERT INTO services
      (id, category_id, code, name, description, default_duration_minutes, sla_hours, is_safety_critical)
     VALUES ($1, $2, 'ELEC_WIRING', 'Wiring repair', 'Repair faulty wiring', 90, 4, true)`,
    [ids.service, ids.category],
  );
}

async function insertJob(id: string, reference: string, idempotencyKey?: string): Promise<void> {
  await pool.query(
    `INSERT INTO jobs
      (id, reference, customer_id, category_id, service_id, problem_summary,
       problem_description, address_line, location, estimated_duration_minutes,
       sla_deadline, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'Sparking socket', 'Socket sparks when used',
       '12 Test Road, Mysore', ${mysorePoint}, 90, now() + interval '4 hours', $6)`,
    [id, reference, ids.customer, ids.category, ids.service, idempotencyKey ?? null],
  );
}

async function insertAssignment(
  technicianId: string,
  startOffsetHours: number,
  endOffsetHours: number,
  state = 'CONFIRMED',
  jobId = ids.jobOne,
): Promise<void> {
  await pool.query(
    `INSERT INTO assignments (job_id, technician_id, planned_start, planned_end, state)
     VALUES ($1, $2, now() + ($3 || ' hours')::interval, now() + ($4 || ' hours')::interval, $5)`,
    [jobId, technicianId, startOffsetHours, endOffsetHours, state],
  );
}

beforeAll(async () => {
  const check = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables
     WHERE table_name = 'assignments'`,
  );
  if (check.rows[0]?.count === '0') {
    throw new Error(
      'Test database is not migrated. Run: $env:NODE_ENV="test"; npm run db:migrate',
    );
  }
});

beforeEach(resetFixtures);
afterAll(async () => {
  await pool.end();
});

describe('extensions', () => {
  it('has postgis, btree_gist and pgrouting installed', async () => {
    const result = await pool.query<{ extname: string }>(
      `SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'btree_gist', 'pgrouting')`,
    );
    const names = result.rows.map((row) => row.extname).sort();
    expect(names).toEqual(['btree_gist', 'pgrouting', 'postgis']);
  });
});

describe('assignment overlap protection', () => {
  it('rejects a second overlapping assignment for the same technician', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await insertJob(ids.jobTwo, 'JOB-0002');

    await insertAssignment(ids.techA, 1, 3);

    // Overlaps 1h-3h, so the exclusion constraint must refuse it.
    await expect(insertAssignment(ids.techA, 2, 4, 'CONFIRMED', ids.jobTwo)).rejects.toThrow(
      /assignments_no_overlap/,
    );
  });

  it('allows back to back work that only touches at the boundary', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await insertJob(ids.jobTwo, 'JOB-0002');

    await insertAssignment(ids.techA, 1, 3);

    // The range is half open, so 3h-5h starts exactly where the previous job ended.
    await expect(
      insertAssignment(ids.techA, 3, 5, 'CONFIRMED', ids.jobTwo),
    ).resolves.not.toThrow();
  });

  it('allows the same hour for two different technicians', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await insertJob(ids.jobTwo, 'JOB-0002');

    await insertAssignment(ids.techA, 1, 3);
    await expect(
      insertAssignment(ids.techB, 1, 3, 'CONFIRMED', ids.jobTwo),
    ).resolves.not.toThrow();
  });

  it('ignores rejected work when checking overlap', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await insertJob(ids.jobTwo, 'JOB-0002');

    await insertAssignment(ids.techA, 1, 3, 'REJECTED');
    await expect(
      insertAssignment(ids.techA, 1, 3, 'CONFIRMED', ids.jobTwo),
    ).resolves.not.toThrow();
  });

  it('rejects an assignment that ends before it starts', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await expect(insertAssignment(ids.techA, 5, 2)).rejects.toThrow(/assignments_time_order/);
  });

  it('requires a written reason when a dispatcher overrides', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await expect(
      pool.query(
        `INSERT INTO assignments (job_id, technician_id, planned_start, planned_end, source)
         VALUES ($1, $2, now() + interval '1 hour', now() + interval '3 hours',
           'DISPATCHER_OVERRIDE')`,
        [ids.jobOne, ids.techA],
      ),
    ).rejects.toThrow(/assignments_override_needs_reason/);
  });
});

describe('concurrent confirmation', () => {
  it('lets only one of two simultaneous transactions commit the same slot', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await insertJob(ids.jobTwo, 'JOB-0002');

    const first = await pool.connect();
    const second = await pool.connect();

    try {
      await first.query('BEGIN');
      await second.query('BEGIN');

      await first.query(
        `INSERT INTO assignments (job_id, technician_id, planned_start, planned_end, state)
         VALUES ($1, $2, now() + interval '1 hour', now() + interval '3 hours', 'CONFIRMED')`,
        [ids.jobOne, ids.techA],
      );

      // The second transaction blocks until the first commits, then fails.
      const secondInsert = second.query(
        `INSERT INTO assignments (job_id, technician_id, planned_start, planned_end, state)
         VALUES ($1, $2, now() + interval '2 hours', now() + interval '4 hours', 'CONFIRMED')`,
        [ids.jobTwo, ids.techA],
      );

      await first.query('COMMIT');
      await expect(secondInsert).rejects.toThrow(/assignments_no_overlap/);
      await second.query('ROLLBACK');

      const count = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM assignments WHERE technician_id = $1`,
        [ids.techA],
      );
      expect(count.rows[0]?.count).toBe('1');
    } finally {
      first.release();
      second.release();
    }
  });
});

describe('duplicate request protection', () => {
  it('rejects a repeated idempotency key for the same customer', async () => {
    await insertJob(ids.jobOne, 'JOB-0001', 'submit-token-abc');
    await expect(insertJob(ids.jobTwo, 'JOB-0002', 'submit-token-abc')).rejects.toThrow(
      /jobs_idempotency_unique/,
    );
  });

  it('allows separate requests without a key', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await expect(insertJob(ids.jobTwo, 'JOB-0002')).resolves.not.toThrow();
  });
});

describe('unassigned jobs must explain themselves', () => {
  it('rejects UNASSIGNED without a reason class', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await expect(
      pool.query(`UPDATE jobs SET state = 'UNASSIGNED' WHERE id = $1`, [ids.jobOne]),
    ).rejects.toThrow(/jobs_unassigned_needs_reason/);
  });

  it('accepts UNASSIGNED with a reason class', async () => {
    await insertJob(ids.jobOne, 'JOB-0001');
    await expect(
      pool.query(
        `UPDATE jobs SET state = 'UNASSIGNED', unassigned_reason_class = 'CURRENTLY_INFEASIBLE',
           unassigned_reason = 'All qualified electricians are occupied until 18:00'
         WHERE id = $1`,
        [ids.jobOne],
      ),
    ).resolves.not.toThrow();
  });
});

describe('notification channel policy', () => {
  it('refuses a WhatsApp message addressed to the company', async () => {
    await expect(
      pool.query(
        `INSERT INTO notifications (audience, channel, event_type, title, body)
         VALUES ('COMPANY', 'WHATSAPP', 'REQUEST_SUBMITTED', 'New request', 'Mysore')`,
      ),
    ).rejects.toThrow(/notifications_phone_is_customer_only/);
  });

  it('allows an in-app message to the company and WhatsApp to a customer', async () => {
    await expect(
      pool.query(
        `INSERT INTO notifications (audience, channel, event_type, title, body) VALUES
          ('COMPANY', 'IN_APP', 'REQUEST_SUBMITTED', 'New request', 'Mysore'),
          ('CUSTOMER', 'WHATSAPP', 'REQUEST_RECEIVED', 'Received', 'We got your request')`,
      ),
    ).resolves.not.toThrow();
  });
});

describe('spatial queries', () => {
  it('finds a technician within a radius using ST_DWithin', async () => {
    const result = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM technicians
       WHERE ST_DWithin(base_location, ${mysorePoint}, 5000)`,
    );
    expect(result.rows[0]?.count).toBe('2');
  });

  it('excludes a technician outside the radius', async () => {
    // Bengaluru is about 140 km from Mysore, well beyond a 5 km search.
    const result = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM technicians
       WHERE ST_DWithin(base_location, ST_GeogFromText('SRID=4326;POINT(77.5946 12.9716)'), 5000)`,
    );
    expect(result.rows[0]?.count).toBe('0');
  });
});
