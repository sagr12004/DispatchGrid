import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  assignmentSource,
  assignmentState,
  priorityLevel,
  schedulingRunKind,
  solverStatus,
  travelSource,
} from './enums.ts';
import { geographyPoint } from './geo.ts';
import { users } from './identity.ts';
import { jobs } from './jobs.ts';
import { technicians } from './technicians.ts';

/**
 * A confirmed or proposed piece of work for one technician.
 *
 * The no-overlap rule is enforced by a PostgreSQL exclusion constraint added in
 * migration SQL, because Drizzle cannot express EXCLUDE USING gist. See
 * src/db/sql/0002_constraints.sql.
 */
export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'restrict' }),

    plannedStart: timestamp('planned_start', { withTimezone: true }).notNull(),
    plannedEnd: timestamp('planned_end', { withTimezone: true }).notNull(),
    travelSeconds: integer('travel_seconds').notNull().default(0),
    travelSourceKind: travelSource('travel_source_kind').notNull().default('ESTIMATE'),

    state: assignmentState('state').notNull().default('PROPOSED'),
    source: assignmentSource('source').notNull().default('OPTIMIZER'),
    assignmentScore: doublePrecision('assignment_score'),
    /** Plain words the dispatcher can read, not just a number. */
    selectionReason: text('selection_reason'),
    overrideReason: text('override_reason'),

    confirmedByUserId: uuid('confirmed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('assignments_tech_window_idx').on(
      table.technicianId,
      table.plannedStart,
      table.plannedEnd,
    ),
    index('assignments_job_idx').on(table.jobId),
    index('assignments_state_idx').on(table.state),
    check('assignments_time_order', sql`${table.plannedStart} < ${table.plannedEnd}`),
    check('assignments_travel_non_negative', sql`${table.travelSeconds} >= 0`),
    check(
      'assignments_override_needs_reason',
      sql`${table.source} <> 'DISPATCHER_OVERRIDE' OR ${table.overrideReason} IS NOT NULL`,
    ),
  ],
);

/** Cached road or estimated travel between two points, so pgRouting is not re-queried. */
export const travelEstimates = pgTable(
  'travel_estimates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    origin: geographyPoint('origin').notNull(),
    destination: geographyPoint('destination').notNull(),
    /** Rounded coordinate key, so repeated lookups hit the same row. */
    cacheKey: text('cache_key').notNull(),
    distanceMeters: doublePrecision('distance_meters').notNull(),
    durationSeconds: integer('duration_seconds').notNull(),
    sourceKind: travelSource('source_kind').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('travel_estimates_key_unique').on(table.cacheKey)],
);

/**
 * One row per scheduling attempt, saved even when the solver fails. A run is advice
 * until a dispatcher confirms it, so saving a run never changes the live schedule.
 */
export const schedulingRuns = pgTable(
  'scheduling_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: schedulingRunKind('kind').notNull().default('OPTIMIZE'),
    status: solverStatus('status').notNull().default('RUNNING'),
    triggeredByUserId: uuid('triggered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    triggerReason: text('trigger_reason').notNull(),
    horizonStart: timestamp('horizon_start', { withTimezone: true }).notNull(),
    horizonEnd: timestamp('horizon_end', { withTimezone: true }).notNull(),
    jobsConsidered: integer('jobs_considered').notNull().default(0),
    jobsAssigned: integer('jobs_assigned').notNull().default(0),
    jobsUnassigned: integer('jobs_unassigned').notNull().default(0),
    objectiveValue: doublePrecision('objective_value'),
    solverWallTimeMs: integer('solver_wall_time_ms'),
    /** Objective weights used, so an old run stays explainable after policy changes. */
    weightsUsed: jsonb('weights_used'),
    notes: text('notes'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('scheduling_runs_status_idx').on(table.status, table.startedAt),
    check('scheduling_runs_horizon_order', sql`${table.horizonStart} < ${table.horizonEnd}`),
  ],
);

/** Jobs fed into a run, including which ones were frozen and must not move. */
export const schedulingRunJobs = pgTable(
  'scheduling_run_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => schedulingRuns.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    priorityAtRun: priorityLevel('priority_at_run').notNull(),
    wasFrozen: text('was_frozen'),
    candidateCount: integer('candidate_count').notNull().default(0),
  },
  (table) => [uniqueIndex('scheduling_run_jobs_unique').on(table.runId, table.jobId)],
);

/** What the solver proposed, kept next to the previous plan for a before and after view. */
export const schedulingRunAssignments = pgTable(
  'scheduling_run_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => schedulingRuns.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    technicianId: uuid('technician_id').references(() => technicians.id, {
      onDelete: 'set null',
    }),
    previousTechnicianId: uuid('previous_technician_id').references(() => technicians.id, {
      onDelete: 'set null',
    }),
    plannedStart: timestamp('planned_start', { withTimezone: true }),
    plannedEnd: timestamp('planned_end', { withTimezone: true }),
    travelSeconds: integer('travel_seconds'),
    assignmentScore: doublePrecision('assignment_score'),
    changeKind: text('change_kind').notNull(),
    explanation: text('explanation').notNull(),
  },
  (table) => [index('scheduling_run_assignments_run_idx').on(table.runId)],
);

/** Why each candidate was rejected. This is what makes a recommendation defensible. */
export const schedulingRunRejections = pgTable(
  'scheduling_run_rejections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => schedulingRuns.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'cascade' }),
    reasonCode: text('reason_code').notNull(),
    reasonDetail: text('reason_detail').notNull(),
  },
  (table) => [index('scheduling_run_rejections_run_job_idx').on(table.runId, table.jobId)],
);
