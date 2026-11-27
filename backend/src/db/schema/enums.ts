import { pgEnum } from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', [
  'CUSTOMER',
  'DISPATCHER',
  'ADMIN',
  'TECHNICIAN',
]);

export const accountStatus = pgEnum('account_status', ['ACTIVE', 'SUSPENDED', 'INACTIVE']);

/** Verification is per skill, never per technician. Uploading a file does not approve a skill. */
export const verificationStatus = pgEnum('verification_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
]);

export const documentReviewStatus = pgEnum('document_review_status', [
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFO_REQUESTED',
  'ACCEPTED',
  'REJECTED',
]);

export const jobState = pgEnum('job_state', [
  'PENDING',
  'ASSIGNED',
  'ACCEPTED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'UNASSIGNED',
]);

/** Detail for UNASSIGNED work. "No technician available" alone is not an acceptable answer. */
export const unassignedReasonClass = pgEnum('unassigned_reason_class', [
  'CURRENTLY_INFEASIBLE',
  'IMPOSSIBLE_WITH_CURRENT_RESOURCES',
  'PENDING_REVIEW',
]);

export const priorityLevel = pgEnum('priority_level', ['EMERGENCY', 'HIGH', 'MEDIUM', 'LOW']);

export const assignmentSource = pgEnum('assignment_source', [
  'OPTIMIZER',
  'DISPATCHER_OVERRIDE',
]);

export const assignmentState = pgEnum('assignment_state', [
  'PROPOSED',
  'CONFIRMED',
  'ACCEPTED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
]);

/** CP-SAT reports these. A time limit is never reported as OPTIMAL. */
export const solverStatus = pgEnum('solver_status', [
  'OPTIMAL',
  'FEASIBLE',
  'INFEASIBLE',
  'UNKNOWN',
  'RUNNING',
  'ERROR',
]);

export const schedulingRunKind = pgEnum('scheduling_run_kind', ['OPTIMIZE', 'RECOVERY']);

/** ROAD came from the pgRouting graph. ESTIMATE is distance based and must be labelled in the UI. */
export const travelSource = pgEnum('travel_source', ['ROAD', 'ESTIMATE']);

export const notificationChannel = pgEnum('notification_channel', [
  'IN_APP',
  'WHATSAPP',
  'SMS',
]);

export const notificationStatus = pgEnum('notification_status', [
  'PENDING',
  'SENT',
  'FAILED',
  'STORED_ONLY',
]);

export const audienceRole = pgEnum('audience_role', ['CUSTOMER', 'COMPANY', 'TECHNICIAN']);

export const unavailabilityKind = pgEnum('unavailability_kind', [
  'LEAVE',
  'SICK',
  'TRAINING',
  'EMERGENCY',
  'OTHER',
]);
