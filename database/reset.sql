-- =====================================================================
-- !!!  DEV ONLY — DELETES ALL DATA  !!!
-- =====================================================================
-- Drops every table so schema.sql can recreate them with the latest
-- changes (CREATE TABLE IF NOT EXISTS never changes an existing table).
-- NEVER run this on a database with real customer data.
--
-- Use:  node database/run-sql.js database/reset.sql --yes
--       node database/run-sql.js database/schema.sql
--       node database/run-sql.js database/seed.sql
-- =====================================================================

-- Children first, then parents (CASCADE also removes their indexes and constraints).
DROP TABLE IF EXISTS ratings CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS device_photos CASCADE;
DROP TABLE IF EXISTS quotes CASCADE;
DROP TABLE IF EXISTS status_history CASCADE;
DROP TABLE IF EXISTS repair_orders CASCADE;
DROP TABLE IF EXISTS technicians CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS users CASCADE;
