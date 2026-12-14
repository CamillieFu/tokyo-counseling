-- Runs once, on the first start of the local Postgres container.
-- Marks this database as local so the test sign-in is allowed (ADR 0008, 06 §1).
ALTER DATABASE hidamari SET hidamari.env = 'local';
