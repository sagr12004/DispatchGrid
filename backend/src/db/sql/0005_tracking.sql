-- Minutes the engineer has said they will be late, shown on the customer's route.
ALTER TABLE assignments
  ADD COLUMN IF NOT EXISTS delay_minutes integer NOT NULL DEFAULT 0;

ALTER TABLE assignments
  ADD COLUMN IF NOT EXISTS delay_reason text;

ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_delay_non_negative;
ALTER TABLE assignments
  ADD CONSTRAINT assignments_delay_non_negative CHECK (delay_minutes >= 0);
