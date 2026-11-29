BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE appointment_settings (
    company_id TEXT PRIMARY KEY REFERENCES companies(company_id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL,
    timezone TEXT NOT NULL,
    slot_minutes INTEGER NOT NULL CHECK (slot_minutes BETWEEN 5 AND 240 AND slot_minutes % 5 = 0),
    weekly JSONB NOT NULL CHECK (jsonb_typeof(weekly) = 'object')
);

CREATE TABLE appointments (
    id UUID PRIMARY KEY,
    company_id TEXT NOT NULL REFERENCES companies(company_id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    timezone TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (starts_at < ends_at),
    EXCLUDE USING gist (company_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
);

CREATE INDEX appointments_company_starts_idx ON appointments (company_id, starts_at, id);

ALTER TABLE appointment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON appointment_settings, appointments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON appointment_settings TO service_role;
GRANT SELECT, INSERT ON appointments TO service_role;

CREATE FUNCTION validate_appointment_slot() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
    schedule appointment_settings%ROWTYPE;
    local_start TIMESTAMP;
    local_end TIMESTAMP;
    slot_window JSONB;
    window_start TIMESTAMP;
    window_end TIMESTAMP;
BEGIN
    SELECT * INTO schedule FROM appointment_settings
        WHERE company_id = NEW.company_id FOR SHARE;
    IF NOT FOUND OR NOT schedule.enabled OR NEW.timezone <> schedule.timezone
       OR NEW.starts_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'Slot unavailable' USING ERRCODE = '23514';
    END IF;

    local_start := NEW.starts_at AT TIME ZONE schedule.timezone;
    local_end := NEW.ends_at AT TIME ZONE schedule.timezone;
    IF NEW.ends_at - NEW.starts_at <> make_interval(mins => schedule.slot_minutes)
       OR local_end - local_start <> make_interval(mins => schedule.slot_minutes) THEN
        RAISE EXCEPTION 'Slot unavailable' USING ERRCODE = '23514';
    END IF;

    FOR slot_window IN SELECT value FROM jsonb_array_elements(
        COALESCE(schedule.weekly -> (extract(isodow FROM local_start)::integer - 1)::text, '[]'::jsonb)
    ) LOOP
        window_start := local_start::date + (slot_window->>'start')::time;
        window_end := local_start::date + (slot_window->>'end')::time;
        IF local_start >= window_start AND local_end <= window_end
           AND mod(extract(epoch FROM local_start - window_start), schedule.slot_minutes * 60) = 0 THEN
            RETURN NEW;
        END IF;
    END LOOP;
    RAISE EXCEPTION 'Slot unavailable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER appointments_check_slot BEFORE INSERT ON appointments
FOR EACH ROW EXECUTE FUNCTION validate_appointment_slot();

COMMIT;
