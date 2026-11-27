-- Extensions must exist before any table that uses geography or an exclusion constraint.
-- All three ship with the PostGIS 3.6.2 bundle for PostgreSQL 18, installed natively.

-- Spatial types and functions: ST_Contains, ST_DWithin, geography(Point, 4326).
CREATE EXTENSION IF NOT EXISTS postgis;

-- Lets a GiST index hold scalar types such as uuid, which an EXCLUDE constraint needs
-- in order to combine a uuid equality test with a time range overlap test.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Shortest path over the OpenStreetMap road graph, inside PostgreSQL. This replaces OSRM
-- because the project runs natively on Windows with no containers.
CREATE EXTENSION IF NOT EXISTS pgrouting;
