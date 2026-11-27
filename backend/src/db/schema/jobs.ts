import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { serviceCategories, services, skills } from './catalog.ts';
import { jobState, priorityLevel, unassignedReasonClass } from './enums.ts';
import { geographyPoint, serviceZones } from './geo.ts';
import { customers, users } from './identity.ts';

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Short human readable code shown to the customer and the dispatcher. */
    reference: text('reference').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'restrict' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    zoneId: uuid('zone_id').references(() => serviceZones.id, { onDelete: 'set null' }),

    problemSummary: text('problem_summary').notNull(),
    problemDescription: text('problem_description').notNull(),
    safetyNotes: text('safety_notes'),
    additionalNotes: text('additional_notes'),

    addressLine: text('address_line').notNull(),
    location: geographyPoint('location').notNull(),

    /** Customer preference. The optimizer treats it as a window, not a promise. */
    preferredWindowStart: timestamp('preferred_window_start', { withTimezone: true }),
    preferredWindowEnd: timestamp('preferred_window_end', { withTimezone: true }),

    estimatedDurationMinutes: integer('estimated_duration_minutes').notNull(),
    slaDeadline: timestamp('sla_deadline', { withTimezone: true }).notNull(),

    /** Set by the rules engine, not copied from the customer's own choice. */
    priority: priorityLevel('priority').notNull().default('MEDIUM'),
    customerStatedUrgency: priorityLevel('customer_stated_urgency'),

    state: jobState('state').notNull().default('PENDING'),
    unassignedReasonClass: unassignedReasonClass('unassigned_reason_class'),
    unassignedReason: text('unassigned_reason'),

    /** Stops a double-tapped submit from creating two jobs. */
    idempotencyKey: text('idempotency_key'),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('jobs_reference_unique').on(table.reference),
    uniqueIndex('jobs_idempotency_unique').on(table.customerId, table.idempotencyKey),
    index('jobs_state_category_idx').on(table.state, table.categoryId),
    index('jobs_priority_deadline_idx').on(table.priority, table.slaDeadline),
    index('jobs_location_gist').using('gist', table.location),
    check(
      'jobs_window_order',
      sql`${table.preferredWindowStart} IS NULL
        OR ${table.preferredWindowEnd} IS NULL
        OR ${table.preferredWindowStart} < ${table.preferredWindowEnd}`,
    ),
    check('jobs_duration_positive', sql`${table.estimatedDurationMinutes} > 0`),
    // An unassigned job must say why. "No technician available" alone is not acceptable.
    check(
      'jobs_unassigned_needs_reason',
      sql`${table.state} <> 'UNASSIGNED' OR ${table.unassignedReasonClass} IS NOT NULL`,
    ),
  ],
);

/** Skills this specific job needs, resolved from the service at intake time. */
export const jobRequirements = pgTable(
  'job_requirements',
  {
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'restrict' }),
    isMandatory: boolean('is_mandatory').notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.skillId] })],
);

export const jobAttachments = pgTable(
  'job_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    storagePath: text('storage_path').notNull(),
    mimeType: text('mime_type').notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('job_attachments_job_idx').on(table.jobId)],
);

/** Every state change, with who did it and why. Nothing changes state silently. */
export const jobStatusHistory = pgTable(
  'job_status_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fromState: jobState('from_state'),
    toState: jobState('to_state').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('job_status_history_job_idx').on(table.jobId, table.occurredAt)],
);

/**
 * How the rules engine reached a priority, including inconsistency flags. Kept so a
 * dispatcher can see the reasoning and override it with an audited reason.
 */
export const priorityAssessments = pgTable(
  'priority_assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    assessedPriority: priorityLevel('assessed_priority').notNull(),
    safetyRiskScore: integer('safety_risk_score').notNull(),
    severityScore: integer('severity_score').notNull(),
    impactScore: integer('impact_score').notNull(),
    /** True when the answers contradict each other. Never delays a safety escalation. */
    inconsistencyFlagged: boolean('inconsistency_flagged').notNull().default(false),
    safetyEscalated: boolean('safety_escalated').notNull().default(false),
    ruleTrace: jsonb('rule_trace').notNull(),
    overriddenByUserId: uuid('overridden_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    overrideReason: text('override_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('priority_assessments_job_idx').on(table.jobId)],
);
