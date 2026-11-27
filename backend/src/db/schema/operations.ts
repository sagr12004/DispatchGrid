import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  audienceRole,
  notificationChannel,
  notificationStatus,
} from './enums.ts';
import { users } from './identity.ts';
import { jobs } from './jobs.ts';
import { technicians } from './technicians.ts';

/**
 * Every alert is written here before any delivery attempt, so history survives a failed
 * send. Company and technician alerts are IN_APP only. Customers also get WHATSAPP and SMS.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientUserId: uuid('recipient_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    audience: audienceRole('audience').notNull(),
    channel: notificationChannel('channel').notNull(),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: notificationStatus('status').notNull().default('PENDING'),
    /** Set when no provider key exists, so the demo records what would have been sent. */
    failureReason: text('failure_reason'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('notifications_recipient_idx').on(table.recipientUserId, table.createdAt),
    index('notifications_job_idx').on(table.jobId),
    // The company and the technician are never messaged on a phone channel.
    check(
      'notifications_phone_is_customer_only',
      sql`${table.channel} = 'IN_APP' OR ${table.audience} = 'CUSTOMER'`,
    ),
  ],
);

/** One review per completed job, from the customer who owns that job. */
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    technicianId: uuid('technician_id')
      .notNull()
      .references(() => technicians.id, { onDelete: 'restrict' }),
    submittedByUserId: uuid('submitted_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    technicalQuality: smallint('technical_quality').notNull(),
    punctuality: smallint('punctuality').notNull(),
    professionalism: smallint('professionalism').notNull(),
    communication: smallint('communication').notNull(),
    overallSatisfaction: smallint('overall_satisfaction').notNull(),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Prevents duplicate feedback for the same job.
    uniqueIndex('feedback_job_unique').on(table.jobId),
    index('feedback_technician_idx').on(table.technicianId),
    check(
      'feedback_ratings_range',
      sql`${table.technicalQuality} BETWEEN 1 AND 5
        AND ${table.punctuality} BETWEEN 1 AND 5
        AND ${table.professionalism} BETWEEN 1 AND 5
        AND ${table.communication} BETWEEN 1 AND 5
        AND ${table.overallSatisfaction} BETWEEN 1 AND 5`,
    ),
  ],
);

export const feedbackTags = pgTable(
  'feedback_tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    isPositive: text('is_positive').notNull(),
  },
  (table) => [uniqueIndex('feedback_tags_code_unique').on(table.code)],
);

export const feedbackTagLinks = pgTable(
  'feedback_tag_links',
  {
    feedbackId: uuid('feedback_id')
      .notNull()
      .references(() => feedback.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => feedbackTags.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.feedbackId, table.tagId] })],
);

/** Company configuration. Weights and policy switches are data, not hard coded numbers. */
export const companyPolicies = pgTable(
  'company_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    description: text('description').notNull(),
    updatedByUserId: uuid('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('company_policies_key_unique').on(table.key)],
);

/** Append-only record of sensitive actions: overrides, verification, policy edits. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    detail: jsonb('detail'),
    ipAddress: text('ip_address'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_entity_idx').on(table.entityType, table.entityId),
    index('audit_logs_actor_idx').on(table.actorUserId, table.occurredAt),
  ],
);

/** Idempotency records for job creation retries. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: text('key').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idempotency_keys_user_idx').on(table.userId)],
);
