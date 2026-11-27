/**
 * Office staff and twenty technicians, spread across the four demo zones.
 *
 * Twenty engineers, five in each of the four demo zones, so the admin has a real choice.
 *
 * Safe to run repeatedly: every row is matched on a stable code or email.
 *
 * Run:  npm run db:seed:staff
 */
import { activeDatabase } from '../config/env.ts';
import { hashPassword } from '../auth/password.ts';
import { pool } from './client.ts';

/** Shared by every demo account. Fine for a local demo, never for anything real. */
export const DEMO_PASSWORD = 'DispatchDemo2026';

type StaffSeed = {
  email: string;
  fullName: string;
  phone: string;
  role: 'ADMIN' | 'DISPATCHER';
};

const staff: StaffSeed[] = [
  {
    email: 'admin@dispatchgrid.local',
    fullName: 'Meera Krishnan',
    phone: '+91 98450 11001',
    role: 'ADMIN',
  },
  {
    email: 'dispatch@dispatchgrid.local',
    fullName: 'Vikram Shetty',
    phone: '+91 98450 11002',
    role: 'DISPATCHER',
  },
];

type TechnicianSeed = {
  employeeCode: string;
  email: string;
  fullName: string;
  phone: string;
  experienceYears: number;
  qualifications: string;
  zone: string;
  /** Longitude, latitude. Roughly the middle of the technician's home zone. */
  base: [number, number];
  overtimeAllowed: boolean;
  /** Skill code to verification status. PENDING grants nothing. */
  skills: Record<string, 'APPROVED' | 'PENDING'>;
  shift: { start: string; end: string };
};

const technicians: TechnicianSeed[] = [
  {
    employeeCode: 'DG-T-001',
    email: 'ravi.kumar@dispatchgrid.local',
    fullName: 'Ravi Kumar',
    phone: '+91 98450 22001',
    experienceYears: 11,
    qualifications: 'ITI Electrical, licensed for mains work',
    zone: 'MYS_N',
    base: [76.65, 12.34],
    overtimeAllowed: true,
    skills: { ELEC_BASIC: 'APPROVED', ELEC_HIGH_VOLTAGE: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-002',
    email: 'suresh.gowda@dispatchgrid.local',
    fullName: 'Suresh Gowda',
    phone: '+91 98450 22002',
    experienceYears: 4,
    qualifications: 'ITI Electrical',
    zone: 'MYS_S',
    base: [76.65, 12.26],
    overtimeAllowed: false,
    // Declared high voltage but not yet approved, so he is not eligible for mains work.
    skills: { ELEC_BASIC: 'APPROVED', ELEC_HIGH_VOLTAGE: 'PENDING' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-003',
    email: 'anita.desai@dispatchgrid.local',
    fullName: 'Anita Desai',
    phone: '+91 98450 22003',
    experienceYears: 8,
    qualifications: 'Diploma in Plumbing Technology',
    zone: 'MYS_N',
    base: [76.64, 12.33],
    overtimeAllowed: true,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-004',
    email: 'mahesh.patil@dispatchgrid.local',
    fullName: 'Mahesh Patil',
    phone: '+91 98450 22004',
    experienceYears: 14,
    qualifications: 'Diploma in Plumbing, pressure vessel certified',
    zone: 'MYS_S',
    base: [76.66, 12.27],
    overtimeAllowed: false,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED', PLUMB_HEATER: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-005',
    email: 'farhan.ali@dispatchgrid.local',
    fullName: 'Farhan Ali',
    phone: '+91 98450 22005',
    experienceYears: 6,
    qualifications: 'HVAC technician, refrigerant handling certificate',
    zone: 'MYS_N',
    base: [76.66, 12.35],
    overtimeAllowed: true,
    skills: { AC_BASIC: 'APPROVED', AC_REFRIGERANT: 'APPROVED', AC_INSTALL_RIG: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-006',
    email: 'divya.shetty@dispatchgrid.local',
    fullName: 'Divya Shetty',
    phone: '+91 98450 22006',
    experienceYears: 3,
    qualifications: 'HVAC trainee',
    zone: 'BLR_E',
    base: [77.69, 12.99],
    overtimeAllowed: false,
    skills: { AC_BASIC: 'APPROVED', AC_REFRIGERANT: 'PENDING' },
    // Evening shift, so a late job has exactly one candidate.
    shift: { start: '13:00', end: '21:00' },
  },
  {
    employeeCode: 'DG-T-007',
    email: 'kiran.rao@dispatchgrid.local',
    fullName: 'Kiran Rao',
    phone: '+91 98450 22007',
    experienceYears: 16,
    qualifications: 'BE Electrical, panel and metering certified',
    zone: 'BLR_E',
    base: [77.7, 12.97],
    overtimeAllowed: true,
    skills: {
      ELEC_BASIC: 'APPROVED',
      ELEC_HIGH_VOLTAGE: 'APPROVED',
      ELEC_PANEL: 'APPROVED',
    },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-008',
    email: 'prakash.naik@dispatchgrid.local',
    fullName: 'Prakash Naik',
    phone: '+91 98450 22008',
    experienceYears: 9,
    qualifications: 'Diploma in Plumbing',
    zone: 'BLR_W',
    base: [77.52, 12.99],
    overtimeAllowed: false,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-009',
    email: 'lakshmi.nair@dispatchgrid.local',
    fullName: 'Lakshmi Nair',
    phone: '+91 98450 22009',
    experienceYears: 7,
    qualifications: 'ITI Electrical',
    zone: 'BLR_W',
    base: [77.53, 12.98],
    overtimeAllowed: false,
    skills: { ELEC_BASIC: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-010',
    email: 'arun.menon@dispatchgrid.local',
    fullName: 'Arun Menon',
    phone: '+91 98450 22010',
    experienceYears: 10,
    qualifications: 'Diploma in Plumbing',
    zone: 'MYS_N',
    base: [76.63, 12.35],
    overtimeAllowed: true,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-011',
    email: 'pooja.iyer@dispatchgrid.local',
    fullName: 'Pooja Iyer',
    phone: '+91 98450 22011',
    experienceYears: 5,
    qualifications: 'HVAC technician',
    zone: 'MYS_S',
    base: [76.64, 12.25],
    overtimeAllowed: false,
    skills: { AC_BASIC: 'APPROVED', AC_REFRIGERANT: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-012',
    email: 'naveen.reddy@dispatchgrid.local',
    fullName: 'Naveen Reddy',
    phone: '+91 98450 22012',
    experienceYears: 12,
    qualifications: 'BE Electrical',
    zone: 'BLR_E',
    base: [77.68, 13.0],
    overtimeAllowed: true,
    skills: { ELEC_BASIC: 'APPROVED', ELEC_PANEL: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-013',
    email: 'sneha.kulkarni@dispatchgrid.local',
    fullName: 'Sneha Kulkarni',
    phone: '+91 98450 22013',
    experienceYears: 6,
    qualifications: 'Diploma in Plumbing',
    zone: 'BLR_W',
    base: [77.5, 13.01],
    overtimeAllowed: false,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_HEATER: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-014',
    email: 'imran.shaikh@dispatchgrid.local',
    fullName: 'Imran Shaikh',
    phone: '+91 98450 22014',
    experienceYears: 9,
    qualifications: 'HVAC, refrigerant handling',
    zone: 'BLR_E',
    base: [77.71, 12.96],
    overtimeAllowed: true,
    skills: { AC_BASIC: 'APPROVED', AC_REFRIGERANT: 'APPROVED', AC_INSTALL_RIG: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-015',
    email: 'deepa.joshi@dispatchgrid.local',
    fullName: 'Deepa Joshi',
    phone: '+91 98450 22015',
    experienceYears: 4,
    qualifications: 'ITI Electrical',
    zone: 'MYS_S',
    base: [76.67, 12.24],
    overtimeAllowed: false,
    skills: { ELEC_BASIC: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-016',
    email: 'harish.bhat@dispatchgrid.local',
    fullName: 'Harish Bhat',
    phone: '+91 98450 22016',
    experienceYears: 15,
    qualifications: 'Diploma in Plumbing, pipe fitting',
    zone: 'MYS_N',
    base: [76.68, 12.36],
    overtimeAllowed: true,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-017',
    email: 'kavya.singh@dispatchgrid.local',
    fullName: 'Kavya Singh',
    phone: '+91 98450 22017',
    experienceYears: 8,
    qualifications: 'HVAC technician',
    zone: 'BLR_W',
    base: [77.55, 12.95],
    overtimeAllowed: false,
    skills: { AC_BASIC: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-018',
    email: 'rohit.verma@dispatchgrid.local',
    fullName: 'Rohit Verma',
    phone: '+91 98450 22018',
    experienceYears: 11,
    qualifications: 'BE Electrical, panel work',
    zone: 'BLR_E',
    base: [77.66, 13.02],
    overtimeAllowed: true,
    skills: { ELEC_BASIC: 'APPROVED', ELEC_HIGH_VOLTAGE: 'APPROVED', ELEC_PANEL: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-019',
    email: 'meena.pillai@dispatchgrid.local',
    fullName: 'Meena Pillai',
    phone: '+91 98450 22019',
    experienceYears: 13,
    qualifications: 'Diploma in Plumbing',
    zone: 'MYS_S',
    base: [76.62, 12.28],
    overtimeAllowed: false,
    skills: { PLUMB_BASIC: 'APPROVED', PLUMB_PIPEFITTING: 'APPROVED', PLUMB_HEATER: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
  {
    employeeCode: 'DG-T-020',
    email: 'ajay.chavan@dispatchgrid.local',
    fullName: 'Ajay Chavan',
    phone: '+91 98450 22020',
    experienceYears: 7,
    qualifications: 'HVAC, unit installation',
    zone: 'MYS_N',
    base: [76.61, 12.32],
    overtimeAllowed: true,
    skills: { AC_BASIC: 'APPROVED', AC_INSTALL_RIG: 'APPROVED' },
    shift: { start: '09:00', end: '18:00' },
  },
];

async function upsertUser(
  email: string,
  fullName: string,
  phone: string,
  role: string,
  passwordHash: string,
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users (email, phone, password_hash, full_name, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           role = EXCLUDED.role
     RETURNING id`,
    [email, phone, passwordHash, fullName, role],
  );
  return result.rows[0]!.id;
}

export async function seedStaff(): Promise<void> {
  console.log(`seeding staff into: ${activeDatabase()}`);

  // Hashed once and reused. scrypt is deliberately slow, so ten separate hashes would
  // add seconds to every seed for no benefit when the password is identical.
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  for (const person of staff) {
    await upsertUser(person.email, person.fullName, person.phone, person.role, passwordHash);
  }

  for (const tech of technicians) {
    const userId = await upsertUser(
      tech.email,
      tech.fullName,
      tech.phone,
      'TECHNICIAN',
      passwordHash,
    );

    const point = `SRID=4326;POINT(${tech.base[0]} ${tech.base[1]})`;
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO technicians
         (user_id, employee_code, experience_years, qualifications,
          base_location, current_location, overtime_allowed)
       VALUES ($1, $2, $3, $4, ST_GeogFromText($5), ST_GeogFromText($5), $6)
       ON CONFLICT (employee_code) DO UPDATE
         SET experience_years = EXCLUDED.experience_years,
             qualifications = EXCLUDED.qualifications,
             base_location = EXCLUDED.base_location,
             overtime_allowed = EXCLUDED.overtime_allowed
       RETURNING id`,
      [
        userId,
        tech.employeeCode,
        tech.experienceYears,
        tech.qualifications,
        point,
        tech.overtimeAllowed,
      ],
    );
    const technicianId = inserted.rows[0]!.id;

    for (const [skillCode, status] of Object.entries(tech.skills)) {
      await pool.query(
        `INSERT INTO technician_skills
           (technician_id, skill_id, self_declared, status, approved_at)
         VALUES ($1, (SELECT id FROM skills WHERE code = $2), true, $3::verification_status,
                 CASE WHEN $3::text = 'APPROVED' THEN now() ELSE NULL END)
         ON CONFLICT (technician_id, skill_id) DO UPDATE
           SET status = EXCLUDED.status,
               approved_at = EXCLUDED.approved_at`,
        [technicianId, skillCode, status],
      );
    }

    await pool.query(
      `INSERT INTO technician_service_zones (technician_id, zone_id, is_primary)
       VALUES ($1, (SELECT id FROM service_zones WHERE code = $2), true)
       ON CONFLICT (technician_id, zone_id) DO UPDATE SET is_primary = true`,
      [technicianId, tech.zone],
    );

    // Monday to Saturday. Cleared first so re-running does not stack duplicate shifts,
    // which have no unique key to conflict on.
    await pool.query('DELETE FROM technician_shifts WHERE technician_id = $1', [technicianId]);
    for (let dayOfWeek = 1; dayOfWeek <= 6; dayOfWeek += 1) {
      await pool.query(
        `INSERT INTO technician_shifts (technician_id, day_of_week, start_time, end_time)
         VALUES ($1, $2, $3, $4)`,
        [technicianId, dayOfWeek, tech.shift.start, tech.shift.end],
      );
    }
  }

  console.log(
    `seeded ${staff.length} office staff and ${technicians.length} technicians ` +
      `(password: ${DEMO_PASSWORD})`,
  );
}

if (process.argv[1]?.endsWith('seed-staff.ts')) {
  seedStaff()
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
