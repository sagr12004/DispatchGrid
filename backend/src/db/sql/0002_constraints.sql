-- Constraints Drizzle cannot express, applied after the generated migration.

-- ---------------------------------------------------------------------------
-- No technician may hold two active assignments that overlap in time.
--
-- This is the rule that keeps the schedule valid. It lives in the database, not in
-- JavaScript, so two dispatchers confirming at the same moment cannot both succeed.
-- The second transaction fails with a unique-violation style error and is retried or
-- reported, instead of silently double booking someone.
--
-- Only live states are covered. Rejected, cancelled and completed work may overlap
-- historically without blocking new planning.
-- ---------------------------------------------------------------------------
ALTER TABLE assignments
  DROP CONSTRAINT IF EXISTS assignments_no_overlap;

ALTER TABLE assignments
  ADD CONSTRAINT assignments_no_overlap
  EXCLUDE USING gist (
    technician_id WITH =,
    tstzrange(planned_start, planned_end, '[)') WITH &&
  )
  WHERE (state IN ('PROPOSED', 'CONFIRMED', 'ACCEPTED'));

-- ---------------------------------------------------------------------------
-- A technician cannot be booked during a declared absence.
-- Enforced in application logic during eligibility filtering; this index keeps the
-- overlap lookup fast.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS technician_unavailability_range_gist
  ON technician_unavailability
  USING gist (technician_id, tstzrange(starts_at, ends_at, '[)'));

-- ---------------------------------------------------------------------------
-- Spatial indexes on geography columns. Without these, ST_DWithin and ST_Contains
-- scan every row. PostGIS documents that ST_DWithin can use an available index.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS technicians_current_location_gist
  ON technicians USING gist (current_location);

CREATE INDEX IF NOT EXISTS service_zones_centroid_gist
  ON service_zones USING gist (centroid);
