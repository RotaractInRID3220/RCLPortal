-- Bib numbers become "club short code + 3 digits" (e.g. WEST001), numbered per club.
-- bib_number stays as the internal, globally unique id; the number people see is club_code + club_seq.
-- Any existing rows are backfilled (club code from the player's RMIS membership ID, numbered per club in bib order).
ALTER TABLE bib_numbers ADD COLUMN club_code text, ADD COLUMN club_seq integer;

ALTER TABLE bib_numbers DISABLE TRIGGER trg_bib_numbers_guard;
WITH code AS (
  SELECT DISTINCT ON (club_id) club_id, upper(regexp_replace(membership_id, '[0-9]+$', '')) AS c
  FROM (SELECT club_id, membership_id, count(*) OVER (PARTITION BY club_id, upper(regexp_replace(membership_id, '[0-9]+$', ''))) AS n
        FROM players WHERE membership_id IS NOT NULL) x
  ORDER BY club_id, n DESC, 2
), numbered AS (
  SELECT b.bib_number, coalesce(code.c, 'CLUB' || p.club_id) AS c,
         row_number() OVER (PARTITION BY coalesce(code.c, 'CLUB' || p.club_id) ORDER BY b.bib_number) AS s
  FROM bib_numbers b JOIN players p USING (member_id) LEFT JOIN code ON code.club_id = p.club_id
)
UPDATE bib_numbers b SET club_code = n.c, club_seq = n.s FROM numbered n WHERE n.bib_number = b.bib_number;
ALTER TABLE bib_numbers ENABLE TRIGGER trg_bib_numbers_guard;

ALTER TABLE bib_numbers
  ALTER COLUMN club_code SET NOT NULL,
  ALTER COLUMN club_seq SET NOT NULL,
  ADD CONSTRAINT bib_numbers_club_seq_check CHECK (club_seq BETWEEN 1 AND 999),
  ADD CONSTRAINT bib_numbers_club_code_seq_key UNIQUE (club_code, club_seq);

CREATE OR REPLACE FUNCTION bib_numbers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bib numbers cannot be deleted';
  END IF;
  IF NEW.bib_number IS DISTINCT FROM OLD.bib_number OR NEW.club_code IS DISTINCT FROM OLD.club_code OR NEW.club_seq IS DISTINCT FROM OLD.club_seq THEN
    RAISE EXCEPTION 'a bib number cannot be changed';
  END IF;
  RETURN NEW;
END $$;
