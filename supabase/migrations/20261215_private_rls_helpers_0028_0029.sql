-- Five-Cloud Wave 3 (GOV-2): Move RLS Helper Functions to Non-Exposed `private` Schema (2026-12-15)
-- ===================================================================================================
-- Resolves Supabase Security Advisors 0028 (anon execute on public helper) and 0029 (authenticated
-- execute on public helper) WITHOUT causing HTTP 42501 permission denied for unauthenticated anon
-- PostgREST queries.
--
-- Ordering Safety Net (CRITICAL):
--   Step 1: Create non-exposed `private` schema & private.is_trip_creator / private.is_trip_member.
--   Step 2: Repoint all 5 `*_v2` RLS policies to `TO authenticated` calling `private.*` BEFORE
--           touching or dropping `public.is_trip_*`.
--   Step 3: Drop legacy `public.is_trip_creator(UUID)` / `public.is_trip_member(UUID)`.
--
-- NOTE: Requires human verification against live pg_policies names before executing in production.
--
-- ROLLBACK (Down Migration):
--   1. Recreate public.is_trip_creator(UUID) and public.is_trip_member(UUID)
--   2. Repoint policies back to public.is_trip_*
--   3. DROP FUNCTION IF EXISTS private.is_trip_creator(UUID);
--      DROP FUNCTION IF EXISTS private.is_trip_member(UUID);

BEGIN;

-- Step 1: Non-exposed private schema + SECURITY DEFINER helpers with locked search_path
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_trip_creator(p_trip_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.itineraries i
        WHERE i.id = p_trip_id
          AND (SELECT auth.uid()) IS NOT NULL
          AND (
              lower(btrim(COALESCE(i.created_by::text, ''))) = lower((SELECT auth.uid())::text)
              OR lower(btrim(COALESCE(i.user_id::text, ''))) = lower((SELECT auth.uid())::text)
          )
    );
$$;

CREATE OR REPLACE FUNCTION private.is_trip_member(p_trip_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.trip_members tm
        WHERE tm.itinerary_id = p_trip_id
          AND (SELECT auth.uid()) IS NOT NULL
          AND lower(btrim(COALESCE(tm.user_id::text, ''))) = lower((SELECT auth.uid())::text)
    );
$$;

REVOKE ALL ON FUNCTION private.is_trip_creator(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_trip_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_trip_creator(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_trip_member(UUID) TO authenticated, service_role;

-- Step 2: Dynamically repoint any public RLS policies referencing public.is_trip_* (or unqualified is_trip_*)
-- to TO authenticated + private.* using PostgreSQL POSIX ERE (never \b or [\w], and idempotent against private.*)
DO $$
DECLARE
    pol RECORD;
    v_qual TEXT;
    v_with_check TEXT;
    v_cmd TEXT;
    v_sql TEXT;
    v_pattern CONSTANT TEXT := '(^|[^.[:alnum:]_])(?:public\.)?is_trip_(creator|member)[[:space:]]*\(';
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname, cmd, permissive, roles, qual, with_check
        FROM pg_policies
        WHERE schemaname = 'public'
          AND (
              COALESCE(qual, '') ~ v_pattern
              OR COALESCE(with_check, '') ~ v_pattern
          )
    LOOP
        -- Safety-Net Guard: abort transaction if a matched policy mixes anonymous public-share predicates
        -- so converting TO authenticated can NEVER silently revoke anon public-share access.
        IF COALESCE(pol.qual, '') ~* '(is_public|public_id)'
           OR COALESCE(pol.with_check, '') ~* '(is_public|public_id)' THEN
            RAISE EXCEPTION
                'Refusing to convert mixed public/anon RLS policy %.% (%): inspect before restricting TO authenticated',
                pol.schemaname, pol.tablename, pol.policyname;
        END IF;

        RAISE NOTICE 'Repointing RLS policy %.% (%) from roles=% to TO authenticated + private.*',
            pol.schemaname, pol.tablename, pol.policyname, pol.roles;

        v_qual := regexp_replace(
            COALESCE(pol.qual, ''),
            v_pattern,
            '\1private.is_trip_\2(',
            'g'
        );
        v_with_check := regexp_replace(
            COALESCE(pol.with_check, ''),
            v_pattern,
            '\1private.is_trip_\2(',
            'g'
        );

        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);

        v_cmd := CASE upper(pol.cmd)
            WHEN 'ALL' THEN 'ALL'
            WHEN 'SELECT' THEN 'SELECT'
            WHEN 'INSERT' THEN 'INSERT'
            WHEN 'UPDATE' THEN 'UPDATE'
            WHEN 'DELETE' THEN 'DELETE'
            ELSE 'ALL'
        END;

        v_sql := format(
            'CREATE POLICY %I ON %I.%I AS %s FOR %s TO authenticated',
            pol.policyname,
            pol.schemaname,
            pol.tablename,
            CASE WHEN pol.permissive = 'PERMISSIVE' THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END,
            v_cmd
        );
        IF v_qual <> '' THEN
            v_sql := v_sql || format(' USING (%s)', v_qual);
        END IF;
        IF v_with_check <> '' THEN
            v_sql := v_sql || format(' WITH CHECK (%s)', v_with_check);
        END IF;
        EXECUTE v_sql;
    END LOOP;
END
$$;

-- Step 3: Remove exposed public helper functions after all policies point to private.*
DROP FUNCTION IF EXISTS public.is_trip_creator(UUID);
DROP FUNCTION IF EXISTS public.is_trip_member(UUID);

COMMIT;
