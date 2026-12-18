-- Second guard on the test sign-in (05 §7, ADR 0008), fail-closed: a 'dev' identity is rejected unless
-- the DATABASE is explicitly marked local. Only the local Postgres init script (and the integration-test
-- setup) runs: ALTER DATABASE hidamari SET hidamari.env = 'local';
CREATE FUNCTION reject_dev_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider = 'dev' AND coalesce(current_setting('hidamari.env', true), '') <> 'local' THEN
    RAISE EXCEPTION 'dev identities are only allowed in a local database';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER auth_identities_no_dev BEFORE INSERT OR UPDATE ON auth_identities
  FOR EACH ROW EXECUTE FUNCTION reject_dev_identity();
