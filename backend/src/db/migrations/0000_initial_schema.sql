CREATE TYPE "public"."account_status" AS ENUM('ACTIVE', 'SUSPENDED', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."assignment_source" AS ENUM('OPTIMIZER', 'DISPATCHER_OVERRIDE');--> statement-breakpoint
CREATE TYPE "public"."assignment_state" AS ENUM('PROPOSED', 'CONFIRMED', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."audience_role" AS ENUM('CUSTOMER', 'COMPANY', 'TECHNICIAN');--> statement-breakpoint
CREATE TYPE "public"."document_review_status" AS ENUM('SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUESTED', 'ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."job_state" AS ENUM('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'UNASSIGNED');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('IN_APP', 'WHATSAPP', 'SMS');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('PENDING', 'SENT', 'FAILED', 'STORED_ONLY');--> statement-breakpoint
CREATE TYPE "public"."priority_level" AS ENUM('EMERGENCY', 'HIGH', 'MEDIUM', 'LOW');--> statement-breakpoint
CREATE TYPE "public"."scheduling_run_kind" AS ENUM('OPTIMIZE', 'RECOVERY');--> statement-breakpoint
CREATE TYPE "public"."solver_status" AS ENUM('OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'UNKNOWN', 'RUNNING', 'ERROR');--> statement-breakpoint
CREATE TYPE "public"."travel_source" AS ENUM('ROAD', 'ESTIMATE');--> statement-breakpoint
CREATE TYPE "public"."unassigned_reason_class" AS ENUM('CURRENTLY_INFEASIBLE', 'IMPOSSIBLE_WITH_CURRENT_RESOURCES', 'PENDING_REVIEW');--> statement-breakpoint
CREATE TYPE "public"."unavailability_kind" AS ENUM('LEAVE', 'SICK', 'TRAINING', 'EMERGENCY', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('CUSTOMER', 'DISPATCHER', 'ADMIN', 'TECHNICIAN');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"default_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"password_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"role" "user_role" NOT NULL,
	"status" "account_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"icon_key" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_skill_requirements" (
	"service_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"is_mandatory" boolean DEFAULT true NOT NULL,
	CONSTRAINT "service_skill_requirements_service_id_skill_id_pk" PRIMARY KEY("service_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"default_duration_minutes" integer NOT NULL,
	"sla_hours" integer NOT NULL,
	"is_safety_critical" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"requires_verification" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_zone_neighbours" (
	"zone_id" uuid NOT NULL,
	"neighbour_zone_id" uuid NOT NULL,
	"is_travel_allowed" boolean DEFAULT true NOT NULL,
	CONSTRAINT "service_zone_neighbours_zone_id_neighbour_zone_id_pk" PRIMARY KEY("zone_id","neighbour_zone_id"),
	CONSTRAINT "service_zone_neighbours_distinct" CHECK ("service_zone_neighbours"."zone_id" <> "service_zone_neighbours"."neighbour_zone_id")
);
--> statement-breakpoint
CREATE TABLE "service_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"boundary" geography(MultiPolygon, 4326) NOT NULL,
	"centroid" geography(Point, 4326) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_skill_id" uuid NOT NULL,
	"assessed_by_user_id" uuid NOT NULL,
	"score" integer,
	"passed" boolean,
	"notes" text,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_verification_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_skill_id" uuid NOT NULL,
	"from_status" "verification_status",
	"to_status" "verification_status" NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "technician_breaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	CONSTRAINT "technician_breaks_time_order" CHECK ("technician_breaks"."start_time" < "technician_breaks"."end_time")
);
--> statement-breakpoint
CREATE TABLE "technician_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_skill_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"storage_path" text NOT NULL,
	"mime_type" text NOT NULL,
	"review_status" "document_review_status" DEFAULT 'SUBMITTED' NOT NULL,
	"reviewer_note" text,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "technician_service_zones" (
	"technician_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	CONSTRAINT "technician_service_zones_technician_id_zone_id_pk" PRIMARY KEY("technician_id","zone_id")
);
--> statement-breakpoint
CREATE TABLE "technician_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"day_of_week" smallint NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"effective_from" date,
	"effective_to" date,
	CONSTRAINT "technician_shifts_day_range" CHECK ("technician_shifts"."day_of_week" BETWEEN 0 AND 6),
	CONSTRAINT "technician_shifts_time_order" CHECK ("technician_shifts"."start_time" < "technician_shifts"."end_time")
);
--> statement-breakpoint
CREATE TABLE "technician_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"self_declared" boolean DEFAULT true NOT NULL,
	"status" "verification_status" DEFAULT 'PENDING' NOT NULL,
	"approved_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "technician_unavailability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technician_id" uuid NOT NULL,
	"kind" "unavailability_kind" DEFAULT 'OTHER' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"reason" text,
	"reported_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "technician_unavailability_order" CHECK ("technician_unavailability"."starts_at" < "technician_unavailability"."ends_at")
);
--> statement-breakpoint
CREATE TABLE "technicians" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"employee_code" text NOT NULL,
	"experience_years" integer DEFAULT 0 NOT NULL,
	"qualifications" text,
	"base_location" geography(Point, 4326) NOT NULL,
	"current_location" geography(Point, 4326),
	"location_updated_at" timestamp with time zone,
	"status" "account_status" DEFAULT 'ACTIVE' NOT NULL,
	"overtime_allowed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"storage_path" text NOT NULL,
	"mime_type" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_requirements" (
	"job_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"is_mandatory" boolean DEFAULT true NOT NULL,
	CONSTRAINT "job_requirements_job_id_skill_id_pk" PRIMARY KEY("job_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "job_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"from_state" "job_state",
	"to_state" "job_state" NOT NULL,
	"actor_user_id" uuid,
	"reason" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"zone_id" uuid,
	"problem_summary" text NOT NULL,
	"problem_description" text NOT NULL,
	"safety_notes" text,
	"additional_notes" text,
	"address_line" text NOT NULL,
	"location" geography(Point, 4326) NOT NULL,
	"preferred_window_start" timestamp with time zone,
	"preferred_window_end" timestamp with time zone,
	"estimated_duration_minutes" integer NOT NULL,
	"sla_deadline" timestamp with time zone NOT NULL,
	"priority" "priority_level" DEFAULT 'MEDIUM' NOT NULL,
	"customer_stated_urgency" "priority_level",
	"state" "job_state" DEFAULT 'PENDING' NOT NULL,
	"unassigned_reason_class" "unassigned_reason_class",
	"unassigned_reason" text,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "jobs_window_order" CHECK ("jobs"."preferred_window_start" IS NULL
        OR "jobs"."preferred_window_end" IS NULL
        OR "jobs"."preferred_window_start" < "jobs"."preferred_window_end"),
	CONSTRAINT "jobs_duration_positive" CHECK ("jobs"."estimated_duration_minutes" > 0),
	CONSTRAINT "jobs_unassigned_needs_reason" CHECK ("jobs"."state" <> 'UNASSIGNED' OR "jobs"."unassigned_reason_class" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "priority_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"assessed_priority" "priority_level" NOT NULL,
	"safety_risk_score" integer NOT NULL,
	"severity_score" integer NOT NULL,
	"impact_score" integer NOT NULL,
	"inconsistency_flagged" boolean DEFAULT false NOT NULL,
	"safety_escalated" boolean DEFAULT false NOT NULL,
	"rule_trace" jsonb NOT NULL,
	"overridden_by_user_id" uuid,
	"override_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"technician_id" uuid NOT NULL,
	"planned_start" timestamp with time zone NOT NULL,
	"planned_end" timestamp with time zone NOT NULL,
	"travel_seconds" integer DEFAULT 0 NOT NULL,
	"travel_source_kind" "travel_source" DEFAULT 'ESTIMATE' NOT NULL,
	"state" "assignment_state" DEFAULT 'PROPOSED' NOT NULL,
	"source" "assignment_source" DEFAULT 'OPTIMIZER' NOT NULL,
	"assignment_score" double precision,
	"selection_reason" text,
	"override_reason" text,
	"confirmed_by_user_id" uuid,
	"confirmed_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignments_time_order" CHECK ("assignments"."planned_start" < "assignments"."planned_end"),
	CONSTRAINT "assignments_travel_non_negative" CHECK ("assignments"."travel_seconds" >= 0),
	CONSTRAINT "assignments_override_needs_reason" CHECK ("assignments"."source" <> 'DISPATCHER_OVERRIDE' OR "assignments"."override_reason" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "scheduling_run_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"technician_id" uuid,
	"previous_technician_id" uuid,
	"planned_start" timestamp with time zone,
	"planned_end" timestamp with time zone,
	"travel_seconds" integer,
	"assignment_score" double precision,
	"change_kind" text NOT NULL,
	"explanation" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduling_run_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"priority_at_run" "priority_level" NOT NULL,
	"was_frozen" text,
	"candidate_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduling_run_rejections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"technician_id" uuid NOT NULL,
	"reason_code" text NOT NULL,
	"reason_detail" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduling_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "scheduling_run_kind" DEFAULT 'OPTIMIZE' NOT NULL,
	"status" "solver_status" DEFAULT 'RUNNING' NOT NULL,
	"triggered_by_user_id" uuid,
	"trigger_reason" text NOT NULL,
	"horizon_start" timestamp with time zone NOT NULL,
	"horizon_end" timestamp with time zone NOT NULL,
	"jobs_considered" integer DEFAULT 0 NOT NULL,
	"jobs_assigned" integer DEFAULT 0 NOT NULL,
	"jobs_unassigned" integer DEFAULT 0 NOT NULL,
	"objective_value" double precision,
	"solver_wall_time_ms" integer,
	"weights_used" jsonb,
	"notes" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "scheduling_runs_horizon_order" CHECK ("scheduling_runs"."horizon_start" < "scheduling_runs"."horizon_end")
);
--> statement-breakpoint
CREATE TABLE "travel_estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"origin" geography(Point, 4326) NOT NULL,
	"destination" geography(Point, 4326) NOT NULL,
	"cache_key" text NOT NULL,
	"distance_meters" double precision NOT NULL,
	"duration_seconds" integer NOT NULL,
	"source_kind" "travel_source" NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"detail" jsonb,
	"ip_address" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "company_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"description" text NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"technician_id" uuid NOT NULL,
	"submitted_by_user_id" uuid NOT NULL,
	"technical_quality" smallint NOT NULL,
	"punctuality" smallint NOT NULL,
	"professionalism" smallint NOT NULL,
	"communication" smallint NOT NULL,
	"overall_satisfaction" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_ratings_range" CHECK ("feedback"."technical_quality" BETWEEN 1 AND 5
        AND "feedback"."punctuality" BETWEEN 1 AND 5
        AND "feedback"."professionalism" BETWEEN 1 AND 5
        AND "feedback"."communication" BETWEEN 1 AND 5
        AND "feedback"."overall_satisfaction" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE TABLE "feedback_tag_links" (
	"feedback_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "feedback_tag_links_feedback_id_tag_id_pk" PRIMARY KEY("feedback_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "feedback_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"is_positive" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_user_id" uuid,
	"audience" "audience_role" NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"job_id" uuid,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" "notification_status" DEFAULT 'PENDING' NOT NULL,
	"failure_reason" text,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_phone_is_customer_only" CHECK ("notifications"."channel" = 'IN_APP' OR "notifications"."audience" = 'CUSTOMER')
);
--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_skill_requirements" ADD CONSTRAINT "service_skill_requirements_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_skill_requirements" ADD CONSTRAINT "service_skill_requirements_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_zone_neighbours" ADD CONSTRAINT "service_zone_neighbours_zone_id_service_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."service_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_zone_neighbours" ADD CONSTRAINT "service_zone_neighbours_neighbour_zone_id_service_zones_id_fk" FOREIGN KEY ("neighbour_zone_id") REFERENCES "public"."service_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_assessments" ADD CONSTRAINT "skill_assessments_technician_skill_id_technician_skills_id_fk" FOREIGN KEY ("technician_skill_id") REFERENCES "public"."technician_skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_assessments" ADD CONSTRAINT "skill_assessments_assessed_by_user_id_users_id_fk" FOREIGN KEY ("assessed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_verification_events" ADD CONSTRAINT "skill_verification_events_technician_skill_id_technician_skills_id_fk" FOREIGN KEY ("technician_skill_id") REFERENCES "public"."technician_skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_verification_events" ADD CONSTRAINT "skill_verification_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_breaks" ADD CONSTRAINT "technician_breaks_shift_id_technician_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."technician_shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_documents" ADD CONSTRAINT "technician_documents_technician_skill_id_technician_skills_id_fk" FOREIGN KEY ("technician_skill_id") REFERENCES "public"."technician_skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_service_zones" ADD CONSTRAINT "technician_service_zones_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_service_zones" ADD CONSTRAINT "technician_service_zones_zone_id_service_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."service_zones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_shifts" ADD CONSTRAINT "technician_shifts_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_skills" ADD CONSTRAINT "technician_skills_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_skills" ADD CONSTRAINT "technician_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_unavailability" ADD CONSTRAINT "technician_unavailability_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technician_unavailability" ADD CONSTRAINT "technician_unavailability_reported_by_user_id_users_id_fk" FOREIGN KEY ("reported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "technicians" ADD CONSTRAINT "technicians_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_attachments" ADD CONSTRAINT "job_attachments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_requirements" ADD CONSTRAINT "job_requirements_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_requirements" ADD CONSTRAINT "job_requirements_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_status_history" ADD CONSTRAINT "job_status_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_zone_id_service_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."service_zones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priority_assessments" ADD CONSTRAINT "priority_assessments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "priority_assessments" ADD CONSTRAINT "priority_assessments_overridden_by_user_id_users_id_fk" FOREIGN KEY ("overridden_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_confirmed_by_user_id_users_id_fk" FOREIGN KEY ("confirmed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_assignments" ADD CONSTRAINT "scheduling_run_assignments_run_id_scheduling_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."scheduling_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_assignments" ADD CONSTRAINT "scheduling_run_assignments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_assignments" ADD CONSTRAINT "scheduling_run_assignments_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_assignments" ADD CONSTRAINT "scheduling_run_assignments_previous_technician_id_technicians_id_fk" FOREIGN KEY ("previous_technician_id") REFERENCES "public"."technicians"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_jobs" ADD CONSTRAINT "scheduling_run_jobs_run_id_scheduling_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."scheduling_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_jobs" ADD CONSTRAINT "scheduling_run_jobs_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_rejections" ADD CONSTRAINT "scheduling_run_rejections_run_id_scheduling_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."scheduling_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_rejections" ADD CONSTRAINT "scheduling_run_rejections_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_run_rejections" ADD CONSTRAINT "scheduling_run_rejections_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheduling_runs" ADD CONSTRAINT "scheduling_runs_triggered_by_user_id_users_id_fk" FOREIGN KEY ("triggered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_policies" ADD CONSTRAINT "company_policies_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_technician_id_technicians_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technicians"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_tag_links" ADD CONSTRAINT "feedback_tag_links_feedback_id_feedback_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."feedback"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_tag_links" ADD CONSTRAINT "feedback_tag_links_tag_id_feedback_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."feedback_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_user_unique" ON "customers" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_tokens_hash_unique" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_idx" ON "refresh_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role");--> statement-breakpoint
CREATE UNIQUE INDEX "service_categories_code_unique" ON "service_categories" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "services_code_unique" ON "services" USING btree ("code");--> statement-breakpoint
CREATE INDEX "services_category_idx" ON "services" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skills_code_unique" ON "skills" USING btree ("code");--> statement-breakpoint
CREATE INDEX "skills_category_idx" ON "skills" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_zones_code_unique" ON "service_zones" USING btree ("code");--> statement-breakpoint
CREATE INDEX "service_zones_boundary_gist" ON "service_zones" USING gist ("boundary");--> statement-breakpoint
CREATE INDEX "skill_assessments_skill_idx" ON "skill_assessments" USING btree ("technician_skill_id");--> statement-breakpoint
CREATE INDEX "skill_verification_events_skill_idx" ON "skill_verification_events" USING btree ("technician_skill_id");--> statement-breakpoint
CREATE INDEX "technician_breaks_shift_idx" ON "technician_breaks" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "technician_documents_skill_idx" ON "technician_documents" USING btree ("technician_skill_id");--> statement-breakpoint
CREATE INDEX "technician_shifts_tech_idx" ON "technician_shifts" USING btree ("technician_id","day_of_week");--> statement-breakpoint
CREATE UNIQUE INDEX "technician_skills_unique" ON "technician_skills" USING btree ("technician_id","skill_id");--> statement-breakpoint
CREATE INDEX "technician_skills_status_idx" ON "technician_skills" USING btree ("skill_id","status");--> statement-breakpoint
CREATE INDEX "technician_unavailability_window_idx" ON "technician_unavailability" USING btree ("technician_id","starts_at","ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX "technicians_user_unique" ON "technicians" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "technicians_employee_code_unique" ON "technicians" USING btree ("employee_code");--> statement-breakpoint
CREATE INDEX "technicians_base_location_gist" ON "technicians" USING gist ("base_location");--> statement-breakpoint
CREATE INDEX "job_attachments_job_idx" ON "job_attachments" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_status_history_job_idx" ON "job_status_history" USING btree ("job_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_reference_unique" ON "jobs" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_idempotency_unique" ON "jobs" USING btree ("customer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "jobs_state_category_idx" ON "jobs" USING btree ("state","category_id");--> statement-breakpoint
CREATE INDEX "jobs_priority_deadline_idx" ON "jobs" USING btree ("priority","sla_deadline");--> statement-breakpoint
CREATE INDEX "jobs_location_gist" ON "jobs" USING gist ("location");--> statement-breakpoint
CREATE INDEX "priority_assessments_job_idx" ON "priority_assessments" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "assignments_tech_window_idx" ON "assignments" USING btree ("technician_id","planned_start","planned_end");--> statement-breakpoint
CREATE INDEX "assignments_job_idx" ON "assignments" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "assignments_state_idx" ON "assignments" USING btree ("state");--> statement-breakpoint
CREATE INDEX "scheduling_run_assignments_run_idx" ON "scheduling_run_assignments" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scheduling_run_jobs_unique" ON "scheduling_run_jobs" USING btree ("run_id","job_id");--> statement-breakpoint
CREATE INDEX "scheduling_run_rejections_run_job_idx" ON "scheduling_run_rejections" USING btree ("run_id","job_id");--> statement-breakpoint
CREATE INDEX "scheduling_runs_status_idx" ON "scheduling_runs" USING btree ("status","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "travel_estimates_key_unique" ON "travel_estimates" USING btree ("cache_key");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_user_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "company_policies_key_unique" ON "company_policies" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "feedback_job_unique" ON "feedback" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "feedback_technician_idx" ON "feedback" USING btree ("technician_id");--> statement-breakpoint
CREATE UNIQUE INDEX "feedback_tags_code_unique" ON "feedback_tags" USING btree ("code");--> statement-breakpoint
CREATE INDEX "idempotency_keys_user_idx" ON "idempotency_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notifications_recipient_idx" ON "notifications" USING btree ("recipient_user_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_job_idx" ON "notifications" USING btree ("job_id");