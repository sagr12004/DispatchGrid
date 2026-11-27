import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * PostGIS geography types. Drizzle has no native geography column, so these are declared
 * explicitly and written with ST_* functions in SQL. Values are read as GeoJSON text.
 */
export const geographyPoint = customType<{ data: string; driverData: string }>({
  dataType: () => 'geography(Point, 4326)',
});

export const geographyPolygon = customType<{ data: string; driverData: string }>({
  dataType: () => 'geography(MultiPolygon, 4326)',
});

/** Mysore North, Mysore South, Bangalore East, Bangalore West in the demo seed. */
export const serviceZones = pgTable(
  'service_zones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    city: text('city').notNull(),
    boundary: geographyPolygon('boundary').notNull(),
    centroid: geographyPoint('centroid').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('service_zones_code_unique').on(table.code),
    // GiST index, required for ST_Contains and ST_DWithin to use an index.
    index('service_zones_boundary_gist').using('gist', table.boundary),
  ],
);

/**
 * Zones that may serve each other. Travelling into a neighbour is an eligibility decision,
 * not an assumption, so the pairs are explicit data.
 */
export const serviceZoneNeighbours = pgTable(
  'service_zone_neighbours',
  {
    zoneId: uuid('zone_id')
      .notNull()
      .references(() => serviceZones.id, { onDelete: 'cascade' }),
    neighbourZoneId: uuid('neighbour_zone_id')
      .notNull()
      .references(() => serviceZones.id, { onDelete: 'cascade' }),
    isTravelAllowed: boolean('is_travel_allowed').notNull().default(true),
  },
  (table) => [
    primaryKey({ columns: [table.zoneId, table.neighbourZoneId] }),
    // A zone is not its own neighbour.
    check(
      'service_zone_neighbours_distinct',
      sql`${table.zoneId} <> ${table.neighbourZoneId}`,
    ),
  ],
);
