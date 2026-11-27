import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { skills } from './catalog.ts';
import {
  accountStatus,
  documentReviewStatus,
  unavailabilityKind,
  verificationStatus,
} from './enums.ts';
import { geographyPoint, serviceZones } from './geo.ts';
import { users } from './identity.ts';

export const technicians = pgTable(
  'technicians',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    employeeCode: text('employee_code').notNull(),
    experienceYears: integer('experience_years').notNull().default(0),
    qualifications: text('qualifications'),
    baseLocation: geographyPoint('base_location').notNull(),
    /** Last known position, refreshed by status updates. Used only as a routing origin. */
    currentLocation: geographyPoint('current_location'),
    locationUpdatedAt: timestamp('location_updated_at', { withTimezone: true }),
    status: accountStatus('status').notNull().default('ACTIVE'),
    /** Overtime is only ever considered when company policy and this flag both allow it. */
    overtimeAllowed: boolean('overtime_allowed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('technicians_user_unique').on(table.userId),
    uniqueIndex('technicians_employee_code_unique').on(table.employeeCode),
    index('technicians_base_location_gist').using('gist', table.baseLocation),
  ],
);

/**
 * One row per technician per skill. A technician can hold one approved skill and one
 * pending skill at the same time, so verification is never a single flag on the person.
 */
export const technicianSkills = pgTable(
  'technician_skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'restrict' }),
    /** Declared by the technician. On its own this grants nothing. */
    selfDeclared: boolean('self_declared').notNull().default(true),
    status: verificationStatus('status').notNull().default('PENDING'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('technician_skills_unique').on(table.technicianId, table.skillId),
    index('technician_skills_status_idx').on(table.skillId, table.status),
  ],
);

export const technicianDocuments = pgTable(
  'technician_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianSkillId: uuid('technician_skill_id')
      .notNull()
      .references(() => technicianSkills.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    /** Path under the private uploads folder. Never a public URL. */
    storagePath: text('storage_path').notNull(),
    mimeType: text('mime_type').notNull(),
    reviewStatus: documentReviewStatus('review_status').notNull().default('SUBMITTED'),
    reviewerNote: text('reviewer_note'),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('technician_documents_skill_idx').on(table.technicianSkillId)],
);

export const skillAssessments = pgTable(
  'skill_assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianSkillId: uuid('technician_skill_id')
      .notNull()
      .references(() => technicianSkills.id, { onDelete: 'cascade' }),
    assessedByUserId: uuid('assessed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    score: integer('score'),
    passed: boolean('passed'),
    notes: text('notes'),
    assessedAt: timestamp('assessed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('skill_assessments_skill_idx').on(table.technicianSkillId)],
);

/** Audit trail of every verification decision, including who decided and why. */
export const skillVerificationEvents = pgTable(
  'skill_verification_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianSkillId: uuid('technician_skill_id')
      .notNull()
      .references(() => technicianSkills.id, { onDelete: 'cascade' }),
    fromStatus: verificationStatus('from_status'),
    toStatus: verificationStatus('to_status').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('skill_verification_events_skill_idx').on(table.technicianSkillId)],
);

export const technicianServiceZones = pgTable(
  'technician_service_zones',
  {
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'cascade' }),
    zoneId: uuid('zone_id')
      .notNull()
      .references(() => serviceZones.id, { onDelete: 'cascade' }),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.technicianId, table.zoneId] })],
);

/** Recurring weekly working hours. 0 is Sunday, matching PostgreSQL's EXTRACT(DOW). */
export const technicianShifts = pgTable(
  'technician_shifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'cascade' }),
    dayOfWeek: smallint('day_of_week').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    effectiveFrom: date('effective_from'),
    effectiveTo: date('effective_to'),
  },
  (table) => [
    index('technician_shifts_tech_idx').on(table.technicianId, table.dayOfWeek),
    check('technician_shifts_day_range', sql`${table.dayOfWeek} BETWEEN 0 AND 6`),
    check('technician_shifts_time_order', sql`${table.startTime} < ${table.endTime}`),
  ],
);

export const technicianBreaks = pgTable(
  'technician_breaks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => technicianShifts.id, { onDelete: 'cascade' }),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (table) => [
    index('technician_breaks_shift_idx').on(table.shiftId),
    check('technician_breaks_time_order', sql`${table.startTime} < ${table.endTime}`),
  ],
);

/** Dated absence. Blocks eligibility for any overlapping job window. */
export const technicianUnavailability = pgTable(
  'technician_unavailability',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'cascade' }),
    kind: unavailabilityKind('kind').notNull().default('OTHER'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    reason: text('reason'),
    reportedByUserId: uuid('reported_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('technician_unavailability_window_idx').on(
      table.technicianId,
      table.startsAt,
      table.endsAt,
    ),
    check('technician_unavailability_order', sql`${table.startsAt} < ${table.endsAt}`),
  ],
);
