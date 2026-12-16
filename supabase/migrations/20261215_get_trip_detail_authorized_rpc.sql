-- Five-Cloud Wave 2 (PERF-1): Single-RTT Authorized Trip Detail RPC (2026-12-15)
-- ============================================================================
-- Replaces 3 serial cross-ocean PostgREST queries (itineraries -> trip_members -> itinerary_items)
-- in GET /api/trips/{trip_id} with a single SECURITY DEFINER, service_role-only transaction.
--
-- Security Invariants:
--   1. Verifies caller authorization (created_by = p_user_id OR membership in trip_members)
--      STRICTLY BEFORE touching public.itinerary_items (0 item rows scanned on 403/404).
--   2. Restricted exclusively to service_role (REVOKE ALL FROM PUBLIC, anon, authenticated).
--   3. Bounded transaction timeouts (lock_timeout=3000ms, statement_timeout=8000ms).
--   4. Deterministic ordering parity with PostgREST:
--      ORDER BY day_number ASC NULLS LAST, time_slot ASC NULLS LAST, sort_order ASC NULLS LAST.
--
-- ROLLBACK (Down Migration):
--   DROP FUNCTION IF EXISTS public.get_trip_detail_authorized(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.get_trip_detail_authorized(
    p_trip_id UUID,
    p_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_trip public.itineraries%ROWTYPE;
    v_members JSONB := '[]'::jsonb;
    v_items JSONB := '[]'::jsonb;
    v_is_authorized BOOLEAN := FALSE;
    v_clean_uid TEXT := COALESCE(btrim(p_user_id), '');
BEGIN
    PERFORM set_config('lock_timeout', '3000ms', true);
    PERFORM set_config('statement_timeout', '8000ms', true);

    IF p_trip_id IS NULL THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    SELECT *
    INTO v_trip
    FROM public.itineraries
    WHERE id = p_trip_id
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    IF v_clean_uid = '' THEN
        RETURN jsonb_build_object('status', 'forbidden');
    END IF;

    v_is_authorized := (
        lower(btrim(COALESCE(v_trip.created_by::text, ''))) = lower(v_clean_uid)
        OR EXISTS (
            SELECT 1
            FROM public.trip_members tm
            WHERE tm.itinerary_id = p_trip_id
              AND lower(btrim(COALESCE(tm.user_id::text, ''))) = lower(v_clean_uid)
        )
    );

    IF NOT v_is_authorized THEN
        RETURN jsonb_build_object('status', 'forbidden');
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', tm.id,
                'user_id', tm.user_id,
                'user_name', tm.user_name,
                'user_avatar', tm.user_avatar
            )
        ),
        '[]'::jsonb
    )
    INTO v_members
    FROM public.trip_members tm
    WHERE tm.itinerary_id = p_trip_id;

    SELECT COALESCE(
        jsonb_agg(to_jsonb(ii) ORDER BY ii.day_number ASC NULLS LAST, ii.time_slot ASC NULLS LAST, ii.sort_order ASC NULLS LAST),
        '[]'::jsonb
    )
    INTO v_items
    FROM public.itinerary_items ii
    WHERE ii.itinerary_id = v_trip.id;

    RETURN jsonb_build_object(
        'status', 'ok',
        'trip', to_jsonb(v_trip),
        'members', v_members,
        'items', v_items
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_trip_detail_authorized(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_trip_detail_authorized(UUID, TEXT) TO service_role;
