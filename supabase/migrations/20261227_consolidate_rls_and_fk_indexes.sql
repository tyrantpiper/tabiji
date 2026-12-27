-- Wave 4.4: Consolidate RLS Policies (`TO authenticated` + `(SELECT auth.uid())` InitPlan)
-- and Add 4 Foreign-Key Covering Indexes / Drop 1 Redundant Index (2026-12-27)
-- ============================================================================
-- Scope (idempotent; verified against live schema & pg_policies on oudnkmigfueuyvxqpqwn):
--   1. Create 4 FK covering B-Tree indexes (IF NOT EXISTS):
--      - idx_expenses_payer_id ON public.expenses (payer_id)
--      - idx_expenses_created_by ON public.expenses (created_by)  [fk_expenses_user]
--      - idx_itineraries_user_id ON public.itineraries (user_id)  [fk_itineraries_user]
--      - idx_capsule_author_id ON public.trip_capsule_entries (author_id)  [fk_capsule_author_user]
--   2. Drop 1 unused redundant composite index:
--      - public.idx_capsule_trip_author (0 scans; trip_id covered by uq_trip_day_author,
--        author_id FK now covered by idx_capsule_author_id).
--   3. Consolidate permissive RLS policies across 9 tables to `TO authenticated` with
--      scalar-subquery `(SELECT auth.uid())` InitPlan evaluation (eliminating auth_rls_initplan
--      and multiple_permissive_policies performance advisories):
--      expenses, itineraries, itinerary_items, notifications, profiles,
--      trip_capsule_entries, trip_members, user_preferences, users.
--
-- Non-goals / Preserved Invariants:
--   - Does NOT touch pg_net, agent_fallback_tasks, push_subscriptions, app_settings, or medicines.
--   - Does NOT add or modify any GRANT on public.users (preserves 20261115 Data API lockdown).
--   - Does NOT add any DELETE policy on public.trip_capsule_entries (sealed time-capsule invariant).

-- ----------------------------------------------------------------------------
-- 1. Add 4 Foreign-Key Covering B-Tree Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_expenses_payer_id
    ON public.expenses (payer_id);

CREATE INDEX IF NOT EXISTS idx_expenses_created_by
    ON public.expenses (created_by);

CREATE INDEX IF NOT EXISTS idx_itineraries_user_id
    ON public.itineraries (user_id);

CREATE INDEX IF NOT EXISTS idx_capsule_author_id
    ON public.trip_capsule_entries (author_id);

-- ----------------------------------------------------------------------------
-- 2. Drop 1 Redundant Zero-Usage Composite Index
--    `idx_capsule_trip_author` (trip_id, author_id) has zero production scans;
--    leading `trip_id` lookups are covered by `uq_trip_day_author`, and the
--    `author_id` FK is now directly covered by `idx_capsule_author_id`.
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_capsule_trip_author;

-- ----------------------------------------------------------------------------
-- 3. Consolidate RLS Policies Across 9 Tables (`TO authenticated` + `(SELECT auth.uid())`)
-- ----------------------------------------------------------------------------

-- 3.1 public.expenses
DROP POLICY IF EXISTS "Users can crud own expenses" ON public.expenses;
CREATE POLICY "Users can crud own expenses" ON public.expenses
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.itineraries i
            WHERE i.id = expenses.itinerary_id
              AND i.user_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.itineraries i
            WHERE i.id = expenses.itinerary_id
              AND i.user_id = (SELECT auth.uid())
        )
    );

-- 3.2 public.itineraries (4 overlapping policies -> 4 distinct per-action v3 policies)
DROP POLICY IF EXISTS "Users can crud own itineraries" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_select_v2" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_update_v2" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_delete_v2" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_select_v3" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_insert_v3" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_update_v3" ON public.itineraries;
DROP POLICY IF EXISTS "itineraries_delete_v3" ON public.itineraries;

CREATE POLICY "itineraries_select_v3" ON public.itineraries
    FOR SELECT TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR created_by = (SELECT auth.uid())::text
        OR private.is_trip_member(id)
    );

CREATE POLICY "itineraries_insert_v3" ON public.itineraries
    FOR INSERT TO authenticated
    WITH CHECK (
        (
            user_id = (SELECT auth.uid())
            AND (created_by IS NULL OR created_by = (SELECT auth.uid())::text)
        )
        OR (
            user_id IS NULL
            AND created_by = (SELECT auth.uid())::text
        )
    );

CREATE POLICY "itineraries_update_v3" ON public.itineraries
    FOR UPDATE TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR created_by = (SELECT auth.uid())::text
        OR private.is_trip_member(id)
    )
    WITH CHECK (
        user_id = (SELECT auth.uid())
        OR created_by = (SELECT auth.uid())::text
        OR private.is_trip_member(id)
    );

CREATE POLICY "itineraries_delete_v3" ON public.itineraries
    FOR DELETE TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR created_by = (SELECT auth.uid())::text
    );

-- 3.3 public.itinerary_items (2 overlapping ALL policies -> 1 consolidated ALL v3 policy)
DROP POLICY IF EXISTS "Users can crud own items" ON public.itinerary_items;
DROP POLICY IF EXISTS "itinerary_items_all_v2" ON public.itinerary_items;
DROP POLICY IF EXISTS "itinerary_items_all_v3" ON public.itinerary_items;

CREATE POLICY "itinerary_items_all_v3" ON public.itinerary_items
    FOR ALL TO authenticated
    USING (
        private.is_trip_member(itinerary_id)
        OR private.is_trip_creator(itinerary_id)
    )
    WITH CHECK (
        private.is_trip_member(itinerary_id)
        OR private.is_trip_creator(itinerary_id)
    );

-- 3.4 public.notifications (3 per-action v2 policies with InitPlan subquery)
DROP POLICY IF EXISTS "Users read own notifications v2" ON public.notifications;
DROP POLICY IF EXISTS "Users update own notifications v2" ON public.notifications;
DROP POLICY IF EXISTS "Users delete own notifications v2" ON public.notifications;

CREATE POLICY "Users read own notifications v2" ON public.notifications
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid())::text);

CREATE POLICY "Users update own notifications v2" ON public.notifications
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid())::text)
    WITH CHECK (user_id = (SELECT auth.uid())::text);

CREATE POLICY "Users delete own notifications v2" ON public.notifications
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid())::text);

-- 3.5 public.profiles
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = id);

-- 3.6 public.trip_capsule_entries (3 policies; all auth.uid() wrapped in InitPlan; explicit UPDATE WITH CHECK; no DELETE policy)
DROP POLICY IF EXISTS "Capsule read security isolation" ON public.trip_capsule_entries;
DROP POLICY IF EXISTS "Capsule author insert policy" ON public.trip_capsule_entries;
DROP POLICY IF EXISTS "Capsule author update policy" ON public.trip_capsule_entries;

CREATE POLICY "Capsule read security isolation" ON public.trip_capsule_entries
    FOR SELECT TO authenticated
    USING (
        author_id = (SELECT auth.uid())
        OR EXISTS (
            SELECT 1
            FROM public.itineraries t
            LEFT JOIN public.trip_members tm ON tm.itinerary_id = t.id
            WHERE t.id = trip_capsule_entries.trip_id
              AND (
                  t.user_id = (SELECT auth.uid())
                  OR t.created_by = (SELECT auth.uid())::text
                  OR tm.user_id = (SELECT auth.uid())::text
              )
              AND t.is_capsule_unlocked = true
              AND CURRENT_TIMESTAMP >= t.end_date_utc
        )
    );

CREATE POLICY "Capsule author insert policy" ON public.trip_capsule_entries
    FOR INSERT TO authenticated
    WITH CHECK (
        author_id = (SELECT auth.uid())
        AND NOT EXISTS (
            SELECT 1
            FROM public.itineraries
            WHERE id = trip_capsule_entries.trip_id
              AND (is_capsule_unlocked = true OR CURRENT_TIMESTAMP >= end_date_utc)
        )
    );

CREATE POLICY "Capsule author update policy" ON public.trip_capsule_entries
    FOR UPDATE TO authenticated
    USING (
        author_id = (SELECT auth.uid())
        AND NOT EXISTS (
            SELECT 1
            FROM public.itineraries
            WHERE id = trip_capsule_entries.trip_id
              AND (is_capsule_unlocked = true OR CURRENT_TIMESTAMP >= end_date_utc)
        )
    )
    WITH CHECK (
        author_id = (SELECT auth.uid())
        AND NOT EXISTS (
            SELECT 1
            FROM public.itineraries
            WHERE id = trip_capsule_entries.trip_id
              AND (is_capsule_unlocked = true OR CURRENT_TIMESTAMP >= end_date_utc)
        )
    );

-- 3.7 public.trip_members
DROP POLICY IF EXISTS "trip_members_select_v2" ON public.trip_members;
DROP POLICY IF EXISTS "trip_members_delete_v2" ON public.trip_members;

CREATE POLICY "trip_members_select_v2" ON public.trip_members
    FOR SELECT TO authenticated
    USING (
        user_id = (SELECT auth.uid())::text
        OR private.is_trip_creator(itinerary_id)
        OR private.is_trip_member(itinerary_id)
    );

CREATE POLICY "trip_members_delete_v2" ON public.trip_members
    FOR DELETE TO authenticated
    USING (
        user_id = (SELECT auth.uid())::text
        OR private.is_trip_creator(itinerary_id)
    );

-- 3.8 public.user_preferences (2 overlapping policies -> 1 consolidated ALL policy)
DROP POLICY IF EXISTS "Users can view their own preferences" ON public.user_preferences;
DROP POLICY IF EXISTS "Users can manage their own preferences" ON public.user_preferences;

CREATE POLICY "Users can manage their own preferences" ON public.user_preferences
    FOR ALL TO authenticated
    USING ((SELECT auth.uid())::text = user_id::text)
    WITH CHECK ((SELECT auth.uid())::text = user_id::text);

-- 3.9 public.users (RLS InitPlan only; zero GRANT changes to preserve 20261115 Data API lockdown)
DROP POLICY IF EXISTS "Users can view own profile" ON public.users;
CREATE POLICY "Users can view own profile" ON public.users
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid())::text = id::text);
