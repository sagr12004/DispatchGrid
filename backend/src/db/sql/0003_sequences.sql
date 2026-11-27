-- Job reference numbers shown to customers, for example DG-2026-000042.
--
-- A sequence is used rather than counting existing rows, because two requests arriving
-- at the same moment would both count the same total and pick the same number. A
-- sequence hands out each value once, even to transactions that later roll back.
CREATE SEQUENCE IF NOT EXISTS job_reference_seq START 1;
