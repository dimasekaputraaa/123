-- ============================================================================
-- Digital Signature Wall & Attendance System
-- Supabase PostgreSQL Schema, Indexes, RLS, Storage, Realtime & RPC Functions
-- ============================================================================

-- 1. Enable required extension for UUID generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Create sites table (uploaded by Admin)
CREATE TABLE IF NOT EXISTS public.sites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Create participants table
CREATE TABLE IF NOT EXISTS public.participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier text UNIQUE NOT NULL,
    full_name text NOT NULL,
    department text NULL, -- Stores the participant's Site name
    access_code text NOT NULL DEFAULT 'SITE-SELF',
    has_signed boolean NOT NULL DEFAULT false,
    signature_url text NULL,
    message text NULL, -- Optional short quote/message from participant
    signed_at timestamptz NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure message column exists if table was already created earlier
ALTER TABLE public.participants
    ADD COLUMN IF NOT EXISTS message text NULL;

-- 4. Create performance indexes for 500+ concurrent burst & wall queries
CREATE INDEX IF NOT EXISTS idx_participants_identifier_access_code
    ON public.participants (identifier, access_code);

CREATE INDEX IF NOT EXISTS idx_participants_signed_status_time
    ON public.participants (has_signed, signed_at DESC);

CREATE INDEX IF NOT EXISTS idx_sites_name
    ON public.sites (name);

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if re-running script
DROP POLICY IF EXISTS "Admin full access on sites" ON public.sites;
DROP POLICY IF EXISTS "Public read sites" ON public.sites;
DROP POLICY IF EXISTS "Admin full access on participants" ON public.participants;

-- Sites policies: Admin full access, anon can read site list for dropdown
CREATE POLICY "Admin full access on sites"
    ON public.sites
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);

CREATE POLICY "Public read sites"
    ON public.sites
    FOR SELECT
    TO anon
    USING (true);

REVOKE ALL ON TABLE public.sites FROM anon;
GRANT SELECT ON TABLE public.sites TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sites TO authenticated;

-- Participants policies: Admin full access ONLY; block direct table access for anon
CREATE POLICY "Admin full access on participants"
    ON public.participants
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);

REVOKE ALL ON TABLE public.participants FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.participants TO authenticated;

-- 6. Enable Supabase Realtime on participants table
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'participants'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.participants;
    END IF;
END $$;

-- 7. Storage Bucket 'signatures' setup (Public Read + Upload for anon & authenticated)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'signatures',
    'signatures',
    true,
    524288, -- 512 KB max per PNG signature
    ARRAY['image/png']
)
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 524288,
    allowed_mime_types = ARRAY['image/png'];

-- Drop existing storage policies if re-running
DROP POLICY IF EXISTS "Public read signatures" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon and authenticated upload signatures" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated delete signatures" ON storage.objects;

CREATE POLICY "Public read signatures"
    ON storage.objects
    FOR SELECT
    TO public
    USING (bucket_id = 'signatures');

CREATE POLICY "Allow anon and authenticated upload signatures"
    ON storage.objects
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (bucket_id = 'signatures');

CREATE POLICY "Allow authenticated delete signatures"
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (bucket_id = 'signatures');

-- 8. RPC Function: login_or_register_participant(p_site text, p_full_name text)
-- Validates site against public.sites, creates participant if not exists, returns JSON
CREATE OR REPLACE FUNCTION public.login_or_register_participant(
    p_site text,
    p_full_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_site_name text;
    v_clean_name text;
    v_identifier text;
    v_participant public.participants%ROWTYPE;
BEGIN
    v_clean_name := trim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
    IF v_clean_name = '' THEN
        RETURN jsonb_build_object(
            'valid', false,
            'message', 'Nama lengkap wajib diisi.'
        );
    END IF;

    -- Verify site exists in public.sites
    SELECT name
    INTO v_site_name
    FROM public.sites
    WHERE lower(trim(name)) = lower(trim(coalesce(p_site, '')))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'valid', false,
            'message', 'Site yang dipilih tidak ditemukan.'
        );
    END IF;

    -- Deterministic identifier from site + full_name
    v_identifier := lower(regexp_replace(v_site_name, '[^a-zA-Z0-9]+', '-', 'g'))
        || '__'
        || lower(regexp_replace(v_clean_name, '[^a-zA-Z0-9]+', '-', 'g'));

    -- Insert if new (concurrent-safe)
    INSERT INTO public.participants (identifier, full_name, department, access_code)
    VALUES (v_identifier, v_clean_name, v_site_name, 'SITE-SELF')
    ON CONFLICT (identifier) DO NOTHING;

    SELECT *
    INTO v_participant
    FROM public.participants
    WHERE identifier = v_identifier
    LIMIT 1;

    RETURN jsonb_build_object(
        'valid', true,
        'identifier', v_participant.identifier,
        'access_code', v_participant.access_code,
        'full_name', v_participant.full_name,
        'department', v_participant.department,
        'has_signed', v_participant.has_signed,
        'signature_url', v_participant.signature_url,
        'message', v_participant.message,
        'signed_at', v_participant.signed_at
    );
END;
$$;

-- 9. RPC Function: verify_participant(p_identifier text, p_access_code text)
CREATE OR REPLACE FUNCTION public.verify_participant(
    p_identifier text,
    p_access_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_participant public.participants%ROWTYPE;
BEGIN
    SELECT *
    INTO v_participant
    FROM public.participants
    WHERE lower(trim(identifier)) = lower(trim(p_identifier))
      AND trim(access_code) = trim(p_access_code)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'valid', false,
            'identifier', NULL,
            'full_name', NULL,
            'department', NULL,
            'has_signed', false,
            'signature_url', NULL,
            'message', NULL,
            'signed_at', NULL
        );
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'identifier', v_participant.identifier,
        'access_code', v_participant.access_code,
        'full_name', v_participant.full_name,
        'department', v_participant.department,
        'has_signed', v_participant.has_signed,
        'signature_url', v_participant.signature_url,
        'message', v_participant.message,
        'signed_at', v_participant.signed_at
    );
END;
$$;

-- 10. RPC Function: submit_signature(p_identifier text, p_access_code text, p_signature_url text, p_message text)
DROP FUNCTION IF EXISTS public.submit_signature(text, text, text);

CREATE OR REPLACE FUNCTION public.submit_signature(
    p_identifier text,
    p_access_code text,
    p_signature_url text,
    p_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated public.participants%ROWTYPE;
    v_existing public.participants%ROWTYPE;
    v_clean_message text;
BEGIN
    IF p_signature_url IS NULL OR trim(p_signature_url) = '' THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_URL',
            'message', 'URL tanda tangan tidak valid.'
        );
    END IF;

    v_clean_message := NULLIF(left(trim(coalesce(p_message, '')), 200), '');

    UPDATE public.participants
    SET has_signed = true,
        signature_url = trim(p_signature_url),
        message = v_clean_message,
        signed_at = now()
    WHERE lower(trim(identifier)) = lower(trim(p_identifier))
      AND trim(access_code) = trim(p_access_code)
      AND has_signed = false
    RETURNING * INTO v_updated;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'code', 'OK',
            'message', 'Tanda tangan berhasil disimpan.',
            'identifier', v_updated.identifier,
            'full_name', v_updated.full_name,
            'department', v_updated.department,
            'has_signed', v_updated.has_signed,
            'signature_url', v_updated.signature_url,
            'participant_message', v_updated.message,
            'signed_at', v_updated.signed_at
        );
    END IF;

    SELECT *
    INTO v_existing
    FROM public.participants
    WHERE lower(trim(identifier)) = lower(trim(p_identifier))
      AND trim(access_code) = trim(p_access_code)
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'INVALID_CREDENTIALS',
            'message', 'Data peserta tidak ditemukan.'
        );
    END IF;

    IF v_existing.has_signed THEN
        RETURN jsonb_build_object(
            'success', false,
            'code', 'ALREADY_SIGNED',
            'message', 'Peserta sudah melakukan tanda tangan sebelumnya.',
            'signature_url', v_existing.signature_url,
            'participant_message', v_existing.message,
            'signed_at', v_existing.signed_at
        );
    END IF;

    RETURN jsonb_build_object(
        'success', false,
        'code', 'UNKNOWN_ERROR',
        'message', 'Gagal menyimpan tanda tangan.'
    );
END;
$$;

-- Grant execute permission on RPC functions to anon and authenticated
REVOKE ALL ON FUNCTION public.login_or_register_participant(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_or_register_participant(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.verify_participant(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_participant(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_signature(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_signature(text, text, text, text) TO anon, authenticated;

-- 11. Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
