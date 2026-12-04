-- ============================================================================
-- Migration: 20261203_pg_net_timeout_and_push_resilience.sql
-- Purpose (Wave 2 Track A — Live Five-Cloud Remediation):
--   Raise pg_net net.http_post timeout from default 5000ms to 20000ms across
--   all three Edge Function dispatchers (`notify_event_webhook`,
--   `dispatch_trip_countdown_daily`, and `webhook_cleanup_cloudinary`) so cold
--   starts (observed 5001.72ms on live net._http_response id=12414) and 48-sub
--   countdown push batches complete cleanly within the 14s Edge push budget.
--
-- Security & Functional Invariants Preserved:
--   - SECURITY DEFINER + explicit SET search_path on all three functions
--   - Vault HMAC-SHA256 signing (notify_webhook_secret / cleanup_webhook_secret)
--   - Fail-closed with zero plaintext Bearer fallback
--   - Wave 1 (20261202) scalar-safe jsonb_typeof no-op guards, Mapillary mly_*
--     guard, and GIN extract_spot_cloudinary_ids cross-row ref-count guard
--   - Explicit REVOKE ALL FROM PUBLIC, anon, authenticated + service_role GRANT
--
-- Rollback (Down):
--   Re-apply the function definitions from
--   `20261126_harden_push_rls_and_notify_hmac.sql` (`notify_event_webhook`,
--   `dispatch_trip_countdown_daily`) and
--   `20261202_five_cloud_perf_index_trigger_and_reorder_rpc.sql`
--   (`webhook_cleanup_cloudinary`) without `timeout_milliseconds := 20000`.
-- ============================================================================

-- 1. public.notify_event_webhook() — timeout_milliseconds := 20000
CREATE OR REPLACE FUNCTION public.notify_event_webhook()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_edge_fn_url text := 'https://oudnkmigfueuyvxqpqwn.supabase.co/functions/v1/notify-event';
  v_payload jsonb;
  v_headers jsonb;
  v_hmac_secret text;
  v_ts bigint;
  v_sig text;
BEGIN
  v_payload := jsonb_build_object(
    'type', TG_OP,
    'table', TG_TABLE_NAME,
    'schema', TG_TABLE_SCHEMA,
    'record', row_to_json(NEW)::jsonb
  );

  SELECT decrypted_secret
    INTO v_hmac_secret
    FROM vault.decrypted_secrets
   WHERE name = 'notify_webhook_secret'
   LIMIT 1;

  IF v_hmac_secret IS NULL OR length(v_hmac_secret) < 32 THEN
    RAISE WARNING 'notify_event_webhook: Vault secret notify_webhook_secret missing or invalid; skipping dispatch';
    RETURN NEW;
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
    url := v_edge_fn_url,
    headers := v_headers,
    body := v_payload,
    timeout_milliseconds := 20000
  );

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_event_webhook() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_event_webhook() TO postgres, service_role;


-- 2. public.dispatch_trip_countdown_daily() — timeout_milliseconds := 20000
CREATE OR REPLACE FUNCTION public.dispatch_trip_countdown_daily()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_edge_fn_url text := 'https://oudnkmigfueuyvxqpqwn.supabase.co/functions/v1/notify-countdown';
  v_payload jsonb := '{}'::jsonb;
  v_headers jsonb;
  v_hmac_secret text;
  v_ts bigint;
  v_sig text;
  v_request_id bigint;
BEGIN
  SELECT decrypted_secret
    INTO v_hmac_secret
    FROM vault.decrypted_secrets
   WHERE name = 'notify_webhook_secret'
   LIMIT 1;

  IF v_hmac_secret IS NULL OR length(v_hmac_secret) < 32 THEN
    RAISE WARNING 'dispatch_trip_countdown_daily: Vault secret notify_webhook_secret missing or invalid; skipping dispatch';
    RETURN NULL;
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

  SELECT net.http_post(
    url := v_edge_fn_url,
    headers := v_headers,
    body := v_payload,
    timeout_milliseconds := 20000
  ) INTO v_request_id;

  RETURN v_request_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.dispatch_trip_countdown_daily() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_trip_countdown_daily() TO postgres, service_role;


-- 3. public.webhook_cleanup_cloudinary() — timeout_milliseconds := 20000
--    (Preserves live 20261202 scalar-safe no-op guards, Mapillary mly_*, and GIN spots ref-count)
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
        body := v_payload,
        timeout_milliseconds := 20000
    );

    RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.webhook_cleanup_cloudinary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.webhook_cleanup_cloudinary() TO postgres, service_role;
