/**
 * Reference data the application cannot work without: what the company sells, the
 * skills those jobs need, and the areas it covers.
 *
 * Safe to run repeatedly. Every insert matches on the code column and updates instead
 * of duplicating, so this is not a one-shot script.
 *
 * Run:  npm run db:seed
 */
import { pool } from './client.ts';
import { activeDatabase } from '../config/env.ts';

type CategorySeed = { code: string; name: string; description: string; iconKey: string };

const categories: CategorySeed[] = [
  {
    code: 'ELECTRICAL',
    name: 'Electrical',
    description: 'Wiring, sockets, panels, fans and lights.',
    iconKey: 'zap',
  },
  {
    code: 'PLUMBING',
    name: 'Plumbing',
    description: 'Leaks, blockages, taps and water heaters.',
    iconKey: 'droplet',
  },
  {
    code: 'AC',
    name: 'Air conditioning',
    description: 'Servicing, cooling faults, gas refills and installation.',
    iconKey: 'wind',
  },
];

type SkillSeed = {
  code: string;
  category: string;
  name: string;
  description: string;
  requiresVerification: boolean;
};

/**
 * requiresVerification marks the work where a mistake is dangerous. A technician may
 * declare any of these, but declaring one grants nothing until an admin approves it.
 */
const skills: SkillSeed[] = [
  {
    code: 'ELEC_BASIC',
    category: 'ELECTRICAL',
    name: 'General electrical work',
    description: 'Sockets, switches, fans and light fittings.',
    requiresVerification: false,
  },
  {
    code: 'ELEC_HIGH_VOLTAGE',
    category: 'ELECTRICAL',
    name: 'High voltage work',
    description: 'Mains level work where a mistake is life threatening.',
    requiresVerification: true,
  },
  {
    code: 'ELEC_PANEL',
    category: 'ELECTRICAL',
    name: 'Distribution panels and meters',
    description: 'Consumer units, breakers and metering equipment.',
    requiresVerification: true,
  },
  {
    code: 'PLUMB_BASIC',
    category: 'PLUMBING',
    name: 'General plumbing',
    description: 'Taps, traps, blockages and minor leaks.',
    requiresVerification: false,
  },
  {
    code: 'PLUMB_PIPEFITTING',
    category: 'PLUMBING',
    name: 'Pipe fitting',
    description: 'Cutting, joining and replacing supply pipework.',
    requiresVerification: false,
  },
  {
    code: 'PLUMB_HEATER',
    category: 'PLUMBING',
    name: 'Water heater work',
    description: 'Pressure vessels and heating elements.',
    requiresVerification: true,
  },
  {
    code: 'AC_BASIC',
    category: 'AC',
    name: 'Air conditioning service',
    description: 'Cleaning, filters and routine servicing.',
    requiresVerification: false,
  },
  {
    code: 'AC_REFRIGERANT',
    category: 'AC',
    name: 'Refrigerant handling',
    description: 'Charging and recovering refrigerant gas.',
    requiresVerification: true,
  },
  {
    code: 'AC_INSTALL_RIG',
    category: 'AC',
    name: 'Unit installation',
    description: 'Mounting, bracketry and working at height.',
    requiresVerification: false,
  },
];

type ServiceSeed = {
  code: string;
  category: string;
  name: string;
  description: string;
  durationMinutes: number;
  slaHours: number;
  safetyCritical: boolean;
  skills: string[];
};

const services: ServiceSeed[] = [
  {
    code: 'ELEC_SHORT_CIRCUIT',
    category: 'ELECTRICAL',
    name: 'Short circuit or burning smell',
    description: 'Tripping breakers, scorch marks or a smell of burning.',
    durationMinutes: 60,
    slaHours: 4,
    safetyCritical: true,
    skills: ['ELEC_BASIC', 'ELEC_HIGH_VOLTAGE'],
  },
  {
    code: 'ELEC_PANEL_FAULT',
    category: 'ELECTRICAL',
    name: 'Meter or panel fault',
    description: 'Problems at the consumer unit, breakers or the meter.',
    durationMinutes: 120,
    slaHours: 12,
    safetyCritical: true,
    skills: ['ELEC_PANEL', 'ELEC_HIGH_VOLTAGE'],
  },
  {
    code: 'ELEC_WIRING_REPAIR',
    category: 'ELECTRICAL',
    name: 'Wiring repair',
    description: 'Damaged, loose or failing wiring behind walls or fittings.',
    durationMinutes: 90,
    slaHours: 24,
    safetyCritical: true,
    skills: ['ELEC_BASIC', 'ELEC_HIGH_VOLTAGE'],
  },
  {
    code: 'ELEC_SOCKET_FIT',
    category: 'ELECTRICAL',
    name: 'Socket or switch fitting',
    description: 'Replacing or adding a socket, switch or dimmer.',
    durationMinutes: 45,
    slaHours: 48,
    safetyCritical: false,
    skills: ['ELEC_BASIC'],
  },
  {
    code: 'ELEC_FAN_LIGHT',
    category: 'ELECTRICAL',
    name: 'Fan or light installation',
    description: 'Ceiling fans, light fittings and replacements.',
    durationMinutes: 45,
    slaHours: 72,
    safetyCritical: false,
    skills: ['ELEC_BASIC'],
  },
  {
    code: 'PLUMB_BURST',
    category: 'PLUMBING',
    name: 'Burst pipe or flooding',
    description: 'Water escaping and needing the supply shut off.',
    durationMinutes: 90,
    slaHours: 4,
    safetyCritical: true,
    skills: ['PLUMB_BASIC', 'PLUMB_PIPEFITTING'],
  },
  {
    code: 'PLUMB_LEAK',
    category: 'PLUMBING',
    name: 'Leaking pipe or fitting',
    description: 'A steady drip or seep that is not flooding.',
    durationMinutes: 60,
    slaHours: 12,
    safetyCritical: false,
    skills: ['PLUMB_BASIC'],
  },
  {
    code: 'PLUMB_HEATER_FAULT',
    category: 'PLUMBING',
    name: 'Water heater fault',
    description: 'No hot water, leaking tank or a tripping heater.',
    durationMinutes: 90,
    slaHours: 24,
    safetyCritical: true,
    skills: ['PLUMB_HEATER', 'PLUMB_BASIC'],
  },
  {
    code: 'PLUMB_BLOCKAGE',
    category: 'PLUMBING',
    name: 'Blocked drain or toilet',
    description: 'Slow or stopped drainage.',
    durationMinutes: 60,
    slaHours: 24,
    safetyCritical: false,
    skills: ['PLUMB_BASIC'],
  },
  {
    code: 'PLUMB_TAP_FIX',
    category: 'PLUMBING',
    name: 'Tap or mixer repair',
    description: 'Dripping, stiff or broken taps and mixers.',
    durationMinutes: 30,
    slaHours: 72,
    safetyCritical: false,
    skills: ['PLUMB_BASIC'],
  },
  {
    code: 'AC_ELECTRICAL_FAULT',
    category: 'AC',
    name: 'AC electrical fault or burning smell',
    description: 'Sparking, tripping or a burning smell from the unit.',
    durationMinutes: 90,
    slaHours: 8,
    safetyCritical: true,
    skills: ['AC_BASIC', 'ELEC_BASIC'],
  },
  {
    code: 'AC_NOT_COOLING',
    category: 'AC',
    name: 'AC not cooling',
    description: 'The unit runs but the room does not get cold.',
    durationMinutes: 60,
    slaHours: 48,
    safetyCritical: false,
    skills: ['AC_BASIC', 'AC_REFRIGERANT'],
  },
  {
    code: 'AC_GAS_REFILL',
    category: 'AC',
    name: 'AC gas refill',
    description: 'Recharging refrigerant after a leak repair.',
    durationMinutes: 75,
    slaHours: 48,
    safetyCritical: false,
    skills: ['AC_REFRIGERANT'],
  },
  {
    code: 'AC_SERVICE',
    category: 'AC',
    name: 'AC routine service',
    description: 'Filter cleaning, coil wash and a general check.',
    durationMinutes: 60,
    slaHours: 96,
    safetyCritical: false,
    skills: ['AC_BASIC'],
  },
  {
    code: 'AC_INSTALL',
    category: 'AC',
    name: 'AC installation',
    description: 'Fitting a new indoor and outdoor unit.',
    durationMinutes: 150,
    slaHours: 120,
    safetyCritical: false,
    skills: ['AC_INSTALL_RIG', 'AC_REFRIGERANT', 'ELEC_BASIC'],
  },
];

type ZoneSeed = {
  code: string;
  name: string;
  city: string;
  /** West, south, east, north bounds in degrees. Rectangles are enough for a demo. */
  bounds: [number, number, number, number];
};

const zones: ZoneSeed[] = [
  { code: 'MYS_N', name: 'Mysore North', city: 'Mysore', bounds: [76.58, 12.3, 76.72, 12.38] },
  { code: 'MYS_S', name: 'Mysore South', city: 'Mysore', bounds: [76.58, 12.22, 76.72, 12.3] },
  { code: 'BLR_E', name: 'Bangalore East', city: 'Bangalore', bounds: [77.6, 12.9, 77.78, 13.08] },
  { code: 'BLR_W', name: 'Bangalore West', city: 'Bangalore', bounds: [77.45, 12.9, 77.6, 13.08] },
];

/** Zones that may serve each other. Crossing a city is not allowed. */
const neighbours: [string, string][] = [
  ['MYS_N', 'MYS_S'],
  ['MYS_S', 'MYS_N'],
  ['BLR_E', 'BLR_W'],
  ['BLR_W', 'BLR_E'],
];

function rectangleWkt([west, south, east, north]: [number, number, number, number]): string {
  const ring = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ]
    .map(([lng, lat]) => `${lng} ${lat}`)
    .join(', ');
  return `SRID=4326;MULTIPOLYGON(((${ring})))`;
}

export async function seed(): Promise<void> {
  console.log(`seeding database: ${activeDatabase()}`);

  for (const category of categories) {
    await pool.query(
      `INSERT INTO service_categories (code, name, description, icon_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             icon_key = EXCLUDED.icon_key`,
      [category.code, category.name, category.description, category.iconKey],
    );
  }

  for (const skill of skills) {
    await pool.query(
      `INSERT INTO skills (category_id, code, name, description, requires_verification)
       VALUES ((SELECT id FROM service_categories WHERE code = $1), $2, $3, $4, $5)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             requires_verification = EXCLUDED.requires_verification`,
      [skill.category, skill.code, skill.name, skill.description, skill.requiresVerification],
    );
  }

  for (const service of services) {
    await pool.query(
      `INSERT INTO services (category_id, code, name, description,
                             default_duration_minutes, sla_hours, is_safety_critical)
       VALUES ((SELECT id FROM service_categories WHERE code = $1), $2, $3, $4, $5, $6, $7)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             default_duration_minutes = EXCLUDED.default_duration_minutes,
             sla_hours = EXCLUDED.sla_hours,
             is_safety_critical = EXCLUDED.is_safety_critical`,
      [
        service.category,
        service.code,
        service.name,
        service.description,
        service.durationMinutes,
        service.slaHours,
        service.safetyCritical,
      ],
    );

    for (const skillCode of service.skills) {
      await pool.query(
        `INSERT INTO service_skill_requirements (service_id, skill_id, is_mandatory)
         VALUES ((SELECT id FROM services WHERE code = $1),
                 (SELECT id FROM skills WHERE code = $2),
                 true)
         ON CONFLICT (service_id, skill_id) DO NOTHING`,
        [service.code, skillCode],
      );
    }
  }

  for (const zone of zones) {
    const wkt = rectangleWkt(zone.bounds);
    await pool.query(
      `INSERT INTO service_zones (code, name, city, boundary, centroid)
       VALUES ($1, $2, $3,
               ST_GeogFromText($4),
               ST_Centroid(ST_GeogFromText($4)::geometry)::geography)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name,
             city = EXCLUDED.city,
             boundary = EXCLUDED.boundary,
             centroid = EXCLUDED.centroid`,
      [zone.code, zone.name, zone.city, wkt],
    );
  }

  for (const [zoneCode, neighbourCode] of neighbours) {
    await pool.query(
      `INSERT INTO service_zone_neighbours (zone_id, neighbour_zone_id, is_travel_allowed)
       VALUES ((SELECT id FROM service_zones WHERE code = $1),
               (SELECT id FROM service_zones WHERE code = $2),
               true)
       ON CONFLICT (zone_id, neighbour_zone_id) DO NOTHING`,
      [zoneCode, neighbourCode],
    );
  }

  console.log(
    `seeded ${categories.length} categories, ${services.length} services, ` +
      `${skills.length} skills, ${zones.length} zones`,
  );
}

// Only runs the seed when this file is executed directly, not when a test imports it.
if (process.argv[1]?.endsWith('seed.ts')) {
  seed()
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
