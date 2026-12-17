-- Runs once when the database is first created. Tables and data are created by the backend at start-up
-- (backend/src/main/resources/schema.sql and data.sql).
CREATE EXTENSION IF NOT EXISTS postgis;
