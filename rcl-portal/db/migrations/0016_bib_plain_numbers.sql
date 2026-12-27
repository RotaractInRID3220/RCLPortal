-- Bib numbers go back to a plain 3-digit number, unique per player (001, 002, ...): drop the club code columns of 0015.
-- bib_numbers must be empty (numbers are regenerated with the admin button afterwards).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM bib_numbers) THEN RAISE EXCEPTION 'bib_numbers is not empty: delete the generated numbers first'; END IF;
END $$;

ALTER TABLE bib_numbers
  DROP CONSTRAINT bib_numbers_club_code_seq_key,
  DROP CONSTRAINT bib_numbers_club_seq_check,
  DROP COLUMN club_code,
  DROP COLUMN club_seq;

CREATE OR REPLACE FUNCTION bib_numbers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bib numbers cannot be deleted';
  END IF;
  IF NEW.bib_number IS DISTINCT FROM OLD.bib_number THEN
    RAISE EXCEPTION 'a bib number cannot be changed';
  END IF;
  RETURN NEW;
END $$;
