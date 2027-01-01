"""
Historical diagnostic probe script (backend/scripts/db_probe_rpc.py).

NOTE (AD-253):
`public.update_trip_credit_cards(UUID, JSONB)` was intentionally `DROP`ped in AD-253
and superseded by the 3 atomic Postgres 17 JSONB RPCs:
  - `patch_trip_day_data_atomic`
  - `patch_trip_info_atomic`
  - `merge_trip_import_content_atomic`

Set `PROBE_TRIP_ID=<uuid>` in the environment before running `audit_view_full()`.
"""

import os
import sys
from supabase import create_client

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))
except ImportError:
    pass

# Environment Setup
SUPABASE_URL = (os.environ.get("SUPABASE_URL") or "").strip()
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SECRET_KEY")
    or os.environ.get("SUPABASE_KEY")
    or os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or ""
).strip()

if not SUPABASE_URL or not SUPABASE_KEY:
    print("❌ ERROR: Missing Supabase environment variables.")
    sys.exit(1)

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

def probe_rpc():
    print("🔍 [PROBE] Checking for 'update_trip_credit_cards' RPC...")
    
    # Try to call it with a dummy ID
    dummy_id = "00000000-0000-0000-0000-000000000000"
    try:
        res = supabase.rpc("update_trip_credit_cards", {
            "target_trip_id": dummy_id,
            "new_cards": []
        }).execute()
        print("✅ RPC call finished (might not update if ID missing, but it exists)")
    except Exception as e:
        print(f"❌ RPC call FAILED: {e}")
        if "function" in str(e).lower() and "does not exist" in str(e).lower():
            print("🚨 LESION CONFIRMED: RPC function DOES NOT EXIST in the database!")

def audit_view_full():
    trip_id = (os.environ.get("PROBE_TRIP_ID") or "").strip() or "00000000-0000-0000-0000-000000000000"
    print(f"\n🔍 [PROBE] Auditing full content of trip_id={trip_id}...")
    res = supabase.table("itineraries").select("*").eq("id", trip_id).execute()
    if res.data:
        item = res.data[0]
        print(f"Title: {item.get('title')}")
        print(f"Content Field (Raw): {item.get('content')}")
        print(f"Content Keys: {list(item.get('content', {}).keys()) if item.get('content') else 'None/Empty'}")
    else:
        print("❌ Trip not found by ID")

if __name__ == "__main__":
    probe_rpc()
    audit_view_full()
