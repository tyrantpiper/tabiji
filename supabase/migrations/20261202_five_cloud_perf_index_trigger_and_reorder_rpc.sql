-- Five-Cloud Performance Hardening, Trigger No-Op Safety Net & Atomic Reorder RPC (2026-12-02)
-- ============================================================================
-- 1. Create 3 empirically proven B-Tree indexes (notifications, expenses, itineraries).
-- 2. Drop 3 zero-hit duplicate indexes and 1 conflicting zombie FK (itineraries_user_id_fkey -> empty profiles).
-- 3. Harden public.webhook_cleanup_cloudinary() (based on live 20261126 Vault-HMAC + Mapillary + GIN spots ref-count)
--    with safe no-op early-exit guards on itineraries (DELETE/UPDATE), itinerary_items (5 media keys, stringified
--    JSONB bypass, scalar-safe CASE jsonb_array_length), and expenses (image_url + case-insensitive cloudinary details).
-- 4. Add SECURITY DEFINER, service_role-only public.reorder_itinerary_items_atomic(UUID, TEXT, JSONB, BOOLEAN)
--    with lock/statement timeouts, <=500 bound, in-transaction auth & private-item owner re-verification,
--    last-wins sort_order + last non-empty time_slot dedupe CTEs, and ORDER BY id FOR NO KEY UPDATE pre-locking.

-- ----------------------------------------------------------------------------
-- 1. Add 3 High-Impact B-Tree Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_notifications_user_created
    ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expenses_itinerary_id
    ON public.expenses (itinerary_id);

CREATE INDEX IF NOT EXISTS idx_itineraries_created_by
    ON public.itineraries (created_by);

-- ----------------------------------------------------------------------------
-- 2. Drop 3 Redundant Duplicate Indexes & Conflicting Zombie Foreign Key
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_itineraries_public_id;
DROP INDEX IF EXISTS public.idx_user_preferences_user_id;
DROP INDEX IF EXISTS public.idx_capsule_trip_day;

ALTER TABLE public.itineraries
    DROP CONSTRAINT IF EXISTS itineraries_user_id_fkey;

-- ----------------------------------------------------------------------------
-- 3. Harden public.webhook_cleanup_cloudinary() with Safe No-Op Guards
--    (Preserves live 20261126 Vault HMAC, Mapillary mly_*, and GIN spots ref-count)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.webhook_cleanup_cloudinary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_old_json jsonb;
    v_new_json jsonb;
    v_has_old_image_urls boolean;
    v_old_mly_thumb text;
    v_new_mly_thumb text;
    v_mly_id text;
    v_old_item_id uuid;
    v_old_img_url text;
    v_spot_id text;
    v_filtered_urls jsonb;
    v_payload jsonb;
    v_headers jsonb;
    v_hmac_secret text;
    v_ts bigint;
    v_sig text;
BEGIN
    v_old_json := to_jsonb(OLD);
    v_new_json := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(NEW) ELSE NULL END;

    -- Skip no-op UPDATE/DELETE on itineraries when cover_image is empty or unchanged
    IF TG_TABLE_NAME = 'itineraries' THEN
        IF NULLIF(btrim(COALESCE(v_old_json->>'cover_image', '')), '') IS NULL THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
        IF TG_OP = 'UPDATE'
           AND (v_old_json->>'cover_image') IS NOT DISTINCT FROM (v_new_json->>'cover_image') THEN
            RETURN NEW;
        END IF;
    END IF;

    -- Skip no-op updates/deletes on trip_capsule_entries (e.g., day_number shifts or text-only edits)
    IF TG_TABLE_NAME = 'trip_capsule_entries' THEN
        IF NULLIF(btrim(COALESCE(v_old_json->>'photo_url', '')), '') IS NULL THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
        IF TG_OP = 'UPDATE' AND (v_old_json->>'photo_url') IS NOT DISTINCT FROM (v_new_json->>'photo_url') THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
    END IF;

    -- Skip no-op UPDATE/DELETE on expenses when neither image_url nor details carries/changes Cloudinary assets
    IF TG_TABLE_NAME = 'expenses' THEN
        IF NULLIF(btrim(COALESCE(v_old_json->>'image_url', '')), '') IS NULL
           AND lower(COALESCE(v_old_json->>'details', '')) NOT LIKE '%cloudinary%' THEN
            RETURN COALESCE(NEW, OLD);
        END IF;
        IF TG_OP = 'UPDATE'
           AND (v_old_json->>'image_url') IS NOT DISTINCT FROM (v_new_json->>'image_url')
           AND (v_old_json->'details') IS NOT DISTINCT FROM (v_new_json->'details') THEN
            RETURN NEW;
        END IF;
    END IF;

    -- Safe no-op early-exit + indexed reference-counting guards on itinerary_items:
    -- (0) No-op early-exit across all 5 media fields inspected by cleanup-cloudinary
    --     (image_url, image_urls, preview_metadata.{mapillary_thumb,map_image,og_image})
    -- (a) Mapillary streetviews (`mly_*`)
    -- (b) Shared spot photos (`ryan_travel/spots/<public_id>`) across `image_url` (text) & `image_urls` (jsonb)
    IF TG_TABLE_NAME = 'itinerary_items' AND v_old_json IS NOT NULL THEN
        -- Safety net: never early-exit if legacy stringified JSONB is present (cleanup-cloudinary uses parseJsonIfString)
        IF COALESCE(jsonb_typeof(v_old_json->'preview_metadata'), 'null') <> 'string'
           AND COALESCE(jsonb_typeof(v_old_json->'image_urls'), 'null') <> 'string' THEN
            -- Safety net: CASE guarantees jsonb_array_length is never invoked on 'null'::jsonb or scalar (avoids 22023)
            v_has_old_image_urls := CASE
                WHEN jsonb_typeof(v_old_json->'image_urls') = 'array'
                THEN jsonb_array_length(v_old_json->'image_urls') > 0
                ELSE false
            END;

            IF NULLIF(btrim(COALESCE(v_old_json->>'image_url', '')), '') IS NULL
               AND NOT v_has_old_image_urls
               AND NULLIF(btrim(COALESCE(v_old_json->'preview_metadata'->>'mapillary_thumb', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_old_json->'preview_metadata'->>'map_image', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_old_json->'preview_metadata'->>'og_image', '')), '') IS NULL THEN
                RETURN COALESCE(NEW, OLD);
            END IF;

            IF TG_OP = 'UPDATE'
               AND COALESCE(jsonb_typeof(v_new_json->'preview_metadata'), 'null') <> 'string'
               AND COALESCE(jsonb_typeof(v_new_json->'image_urls'), 'null') <> 'string'
               AND (v_old_json->>'image_url') IS NOT DISTINCT FROM (v_new_json->>'image_url')
               AND (v_old_json->'image_urls') IS NOT DISTINCT FROM (v_new_json->'image_urls')
               AND (v_old_json->'preview_metadata'->>'mapillary_thumb') IS NOT DISTINCT FROM (v_new_json->'preview_metadata'->>'mapillary_thumb')
               AND (v_old_json->'preview_metadata'->>'map_image') IS NOT DISTINCT FROM (v_new_json->'preview_metadata'->>'map_image')
               AND (v_old_json->'preview_metadata'->>'og_image') IS NOT DISTINCT FROM (v_new_json->'preview_metadata'->>'og_image') THEN
                RETURN NEW;
            END IF;
        END IF;

        v_old_item_id := NULLIF(v_old_json->>'id', '')::uuid;

        -- (a) Mapillary streetview guard
        BEGIN
            v_old_mly_thumb := v_old_json->'preview_metadata'->>'mapillary_thumb';
            v_new_mly_thumb := CASE
                WHEN v_new_json IS NOT NULL THEN v_new_json->'preview_metadata'->>'mapillary_thumb'
                ELSE NULL
            END;

            IF TG_OP = 'DELETE' OR v_old_mly_thumb IS DISTINCT FROM v_new_mly_thumb THEN
                v_mly_id := NULLIF(
                    COALESCE(
                        NULLIF(v_old_json->'preview_metadata'->>'mapillary_image_id', ''),
                        substring(v_old_mly_thumb FROM '/ryan_travel/streetview/mly_([0-9]+)')
                    ),
                    ''
                );

                IF v_mly_id IS NOT NULL THEN
                    IF EXISTS (
                        SELECT 1
                        FROM public.itinerary_items
                        WHERE id <> v_old_item_id
                          AND COALESCE(
                              NULLIF(preview_metadata->>'mapillary_image_id', ''),
                              substring(preview_metadata->>'mapillary_thumb' FROM '/ryan_travel/streetview/mly_([0-9]+)')
                          ) = v_mly_id
                    ) THEN
                        v_old_json := v_old_json #- '{preview_metadata,mapillary_thumb}';
                    END IF;
                END IF;
            END IF;
        EXCEPTION
            WHEN OTHERS THEN
                NULL;
        END;

        -- (b) Shared spot photos guard using GIN index idx_itinerary_items_spot_ref_ids
        BEGIN
            v_old_img_url := v_old_json->>'image_url';
            IF v_old_img_url IS NOT NULL AND v_old_img_url <> '' THEN
                v_spot_id := substring(v_old_img_url FROM '/ryan_travel/spots/([A-Za-z0-9_-]+)');
                IF v_spot_id IS NOT NULL AND v_spot_id <> '' THEN
                    IF EXISTS (
                        SELECT 1
                        FROM public.itinerary_items
                        WHERE id <> v_old_item_id
                          AND public.extract_spot_cloudinary_ids(image_url, image_urls) @> ARRAY[v_spot_id]
                    ) THEN
                        v_old_json := v_old_json - 'image_url';
                    END IF;
                END IF;
            END IF;

            IF v_old_json ? 'image_urls' AND jsonb_typeof(v_old_json->'image_urls') = 'array' THEN
                SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
                  INTO v_filtered_urls
                  FROM jsonb_array_elements(v_old_json->'image_urls') WITH ORDINALITY AS t(elem, ord)
                 WHERE jsonb_typeof(elem) <> 'string'
                    OR substring((elem #>> '{}') FROM '/ryan_travel/spots/([A-Za-z0-9_-]+)') IS NULL
                    OR NOT EXISTS (
                        SELECT 1
                        FROM public.itinerary_items
                        WHERE id <> v_old_item_id
                          AND public.extract_spot_cloudinary_ids(image_url, image_urls)
                              @> ARRAY[substring((elem #>> '{}') FROM '/ryan_travel/spots/([A-Za-z0-9_-]+)')]
                    );
                v_old_json := jsonb_set(v_old_json, '{image_urls}', v_filtered_urls, true);
            END IF;
        EXCEPTION
            WHEN OTHERS THEN
                NULL;
        END;
    END IF;

    v_payload := jsonb_build_object(
        'old_record', v_old_json,
        'new_record', v_new_json,
        'table', TG_TABLE_NAME,
        'type', TG_OP
    );

    SELECT decrypted_secret
      INTO v_hmac_secret
      FROM vault.decrypted_secrets
     WHERE name = 'cleanup_webhook_secret'
     LIMIT 1;

    -- Fail-Closed: zero plaintext Bearer fallback in net.http_request_queue
    IF v_hmac_secret IS NULL OR length(v_hmac_secret) < 32 THEN
        RAISE WARNING 'webhook_cleanup_cloudinary: Vault secret cleanup_webhook_secret missing or invalid; skipping dispatch';
        RETURN COALESCE(NEW, OLD);
    END IF;

    v_ts := floor(extract(epoch FROM clock_timestamp()))::bigint;
    v_sig := encode(
        extensions.hmac(
            convert_to(v_ts::text || '.' || v_payload::text, 'utf8'),
            convert_to(v_hmac_secret, 'utf8'),
            'sha256'
        ),
        'hex'
    );

    v_headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-timestamp', v_ts::text,
        'x-webhook-signature', v_sig
    );

    PERFORM net.http_post(
        url := 'https://oudnkmigfueuyvxqpqwn.supabase.co/functions/v1/cleanup-cloudinary',
        headers := v_headers,
        body := v_payload
    );

    RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.webhook_cleanup_cloudinary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.webhook_cleanup_cloudinary() TO postgres, service_role;

-- ----------------------------------------------------------------------------
-- 4. Atomic Batch Reorder RPC (AD-253 Security Template + Deadlock-Free Pre-Lock)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_itinerary_items_atomic(
    p_itinerary_id UUID,
    p_user_id TEXT,
    p_items JSONB,
    p_adjust_times BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_uid TEXT;
    v_item_count INTEGER;
    v_is_member BOOLEAN := false;
    v_created_by TEXT;
    v_is_owner BOOLEAN := false;
    v_target_ids UUID[];
    v_unique_count INTEGER;
    v_locked_count INTEGER;
    v_has_private BOOLEAN := false;
    v_updated_ids JSONB := '[]'::jsonb;
BEGIN
    PERFORM set_config('lock_timeout', '3000ms', true);
    PERFORM set_config('statement_timeout', '8000ms', true);

    v_uid := btrim(COALESCE(p_user_id, ''));
    IF p_itinerary_id IS NULL OR v_uid = '' THEN
        RETURN jsonb_build_object('status', 'forbidden');
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'p_items must be a JSON array' USING ERRCODE = '22023';
    END IF;

    v_item_count := jsonb_array_length(p_items);
    IF v_item_count = 0 THEN
        RETURN jsonb_build_object('status', 'ok', 'updated_ids', '[]'::jsonb);
    END IF;
    IF v_item_count > 500 THEN
        RAISE EXCEPTION 'Reorder batch exceeds maximum size of 500 items' USING ERRCODE = '22023';
    END IF;

    -- Validate item entry structure, UUID syntax, 32-bit integer sort_order bounds, and time_slot type before casting
    IF EXISTS (
        SELECT 1
          FROM jsonb_array_elements(p_items) AS elem
         WHERE jsonb_typeof(elem) <> 'object'
            OR NULLIF(btrim(COALESCE(elem->>'item_id', '')), '') IS NULL
            OR btrim(COALESCE(elem->>'item_id', '')) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            OR jsonb_typeof(elem->'sort_order') <> 'number'
            OR CASE
                   WHEN (elem->>'sort_order') ~ '^-?[0-9]{1,10}$'
                   THEN ((elem->>'sort_order')::bigint < -2147483648 OR (elem->>'sort_order')::bigint > 2147483647)
                   ELSE true
               END
            OR (elem ? 'time_slot' AND jsonb_typeof(elem->'time_slot') NOT IN ('null', 'string'))
    ) THEN
        RAISE EXCEPTION 'Invalid item entry in p_items' USING ERRCODE = '22023';
    END IF;

    -- Re-verify trip membership inside transaction (eliminates TOCTOU)
    SELECT EXISTS (
        SELECT 1
          FROM public.trip_members
         WHERE itinerary_id = p_itinerary_id
           AND user_id::text = v_uid
    ) INTO v_is_member;

    IF NOT v_is_member THEN
        RETURN jsonb_build_object('status', 'forbidden');
    END IF;

    SELECT created_by::text
      INTO v_created_by
      FROM public.itineraries
     WHERE id = p_itinerary_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    v_is_owner := COALESCE(btrim(COALESCE(v_created_by, '')) = v_uid, false);

    -- Collect unique target item UUIDs
    SELECT ARRAY(
        SELECT DISTINCT (btrim(elem->>'item_id'))::uuid
          FROM jsonb_array_elements(p_items) AS elem
         ORDER BY 1
    ) INTO v_target_ids;

    v_unique_count := COALESCE(array_length(v_target_ids, 1), 0);
    IF v_unique_count = 0 THEN
        RETURN jsonb_build_object('status', 'ok', 'updated_ids', '[]'::jsonb);
    END IF;

    -- Pre-lock target rows in deterministic primary-key order to prevent 40P01 deadlocks
    SELECT
        COUNT(*),
        COALESCE(BOOL_OR(COALESCE(is_private, false)), false)
      INTO v_locked_count, v_has_private
      FROM (
          SELECT id, is_private
            FROM public.itinerary_items
           WHERE itinerary_id = p_itinerary_id
             AND id = ANY(v_target_ids)
           ORDER BY id
           FOR NO KEY UPDATE
      ) AS locked_rows;

    IF v_locked_count <> v_unique_count THEN
        IF EXISTS (
            SELECT 1
              FROM public.itinerary_items
             WHERE id = ANY(v_target_ids)
               AND itinerary_id <> p_itinerary_id
        ) THEN
            RETURN jsonb_build_object('status', 'cross_itinerary');
        END IF;
        RETURN jsonb_build_object('status', 'not_found');
    END IF;

    -- Enforce owner-only private item invariant (AD-251) under row lock
    IF v_has_private AND NOT v_is_owner THEN
        RETURN jsonb_build_object('status', 'forbidden_private');
    END IF;

    -- Single set-based atomic UPDATE with per-item last-wins sort_order and last non-empty time_slot
    WITH parsed AS (
        SELECT
            ord,
            (btrim(elem->>'item_id'))::uuid AS item_id,
            (elem->>'sort_order')::integer AS sort_order,
            NULLIF(btrim(COALESCE(elem->>'time_slot', '')), '') AS time_slot
          FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
    ),
    dedup_sort AS (
        SELECT DISTINCT ON (item_id)
            item_id,
            sort_order
          FROM parsed
         ORDER BY item_id, ord DESC
    ),
    dedup_time AS (
        SELECT DISTINCT ON (item_id)
            item_id,
            time_slot
          FROM parsed
         WHERE time_slot IS NOT NULL
         ORDER BY item_id, ord DESC
    ),
    merged AS (
        SELECT
            s.item_id,
            s.sort_order,
            t.time_slot
          FROM dedup_sort s
          LEFT JOIN dedup_time t ON t.item_id = s.item_id
    ),
    updated AS (
        UPDATE public.itinerary_items AS i
           SET sort_order = m.sort_order,
               time_slot = CASE
                   WHEN COALESCE(p_adjust_times, false) AND m.time_slot IS NOT NULL
                   THEN m.time_slot
                   ELSE i.time_slot
               END
          FROM merged AS m
         WHERE i.id = m.item_id
           AND i.itinerary_id = p_itinerary_id
        RETURNING i.id::text AS id
    )
    SELECT COALESCE(jsonb_agg(id ORDER BY id), '[]'::jsonb)
      INTO v_updated_ids
      FROM updated;

    RETURN jsonb_build_object(
        'status', 'ok',
        'updated_ids', v_updated_ids
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.reorder_itinerary_items_atomic(UUID, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_itinerary_items_atomic(UUID, TEXT, JSONB, BOOLEAN) TO service_role;
