import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Electrical, Plumbing, AC. The only things a customer may choose between. */
export const serviceCategories = pgTable(
  'service_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    iconKey: text('icon_key'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('service_categories_code_unique').on(table.code)],
);

/** A specific job type, for example "wiring repair", with its default duration and SLA. */
export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    defaultDurationMinutes: integer('default_duration_minutes').notNull(),
    slaHours: integer('sla_hours').notNull(),
    isSafetyCritical: boolean('is_safety_critical').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('services_code_unique').on(table.code),
    index('services_category_idx').on(table.categoryId),
  ],
);

export const skills = pgTable(
  'skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'restrict' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    /** When true, company policy requires an APPROVED verification before assignment. */
    requiresVerification: boolean('requires_verification').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('skills_code_unique').on(table.code),
    index('skills_category_idx').on(table.categoryId),
  ],
);

/** Which skills a service needs. The scheduling engine reads this, not free text. */
export const serviceSkillRequirements = pgTable(
  'service_skill_requirements',
  {
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'restrict' }),
    isMandatory: boolean('is_mandatory').notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.serviceId, table.skillId] })],
);
