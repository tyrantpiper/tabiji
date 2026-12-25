"""
GDPR Router
-----------
Handles GDPR compliance endpoints for user data deletion.
"""

from typing import Set, Tuple, Dict
from fastapi import APIRouter, Depends, HTTPException
from starlette.concurrency import run_in_threadpool

from routers.users import collect_cloudinary_urls, destroy_cloudinary_assets
from utils.deps import get_supabase, get_verified_user

router = APIRouter(prefix="/api", tags=["gdpr"])


@router.delete("/user/{user_id}/data")
async def delete_user_data(
    user_id: str, 
    caller_user_id: str = Depends(get_verified_user),
    supabase=Depends(get_supabase)
):
    """
    🗑️ 刪除用戶的所有資料 (GDPR 合規)
    
    刪除順序（避免外鍵約束）：
    1. expenses (消費記錄)
    2. itinerary_items (行程細項)
    3. trip_capsule_entries (旅途膠囊；在刪除主行程前收集 photo_url，因 Supabase 無此表觸發器)
    4. trip_members (成員關係)
    5. itineraries (主行程；itineraries/itinerary_items/expenses 的 Cloudinary 資產由 DB Trigger 清理)
    6. user_preferences / notifications / push_subscriptions
    7. users (用戶主檔，並回收 avatar_url)
    """
    if str(caller_user_id or "").strip().lower() != str(user_id or "").strip().lower():
        raise HTTPException(status_code=403, detail="只能刪除自己的資料")

    target_user_id = str(caller_user_id).strip()

    def _delete_db_records() -> Tuple[Dict[str, int], Set[str]]:
        print(f"🗑️ GDPR 刪除請求: user_id = {target_user_id}")
        deleted_counts: Dict[str, int] = {}
        media_urls: Set[str] = set()

        def _rows(res) -> list:
            data = getattr(res, "data", None)
            return data if isinstance(data, list) else []

        # 1. 先取得該用戶創建的所有行程 ID，以及其參與的 SYSTEM 範例行程候選
        trips_res = supabase.table("itineraries").select("id").eq("created_by", target_user_id).execute()
        trip_ids = [t["id"] for t in _rows(trips_res) if isinstance(t, dict) and t.get("id")]
        owned_trip_set = set(trip_ids)
        print(f"   📋 找到 {len(trip_ids)} 個自建行程")

        member_rows_res = supabase.table("trip_members").select("itinerary_id").eq("user_id", target_user_id).execute()
        member_only_ids = list(dict.fromkeys(
            row["itinerary_id"]
            for row in _rows(member_rows_res)
            if isinstance(row, dict) and row.get("itinerary_id") and row["itinerary_id"] not in owned_trip_set
        ))
        candidate_system_trip_ids = []
        for idx in range(0, len(member_only_ids), 50):
            chunk = member_only_ids[idx:idx + 50]
            sys_res = (
                supabase.table("itineraries")
                .select("id")
                .in_("id", chunk)
                .in_("created_by", ["SYSTEM", "PARTNER"])
                .execute()
            )
            candidate_system_trip_ids.extend(
                row["id"] for row in _rows(sys_res) if isinstance(row, dict) and row.get("id")
            )
        
        # 2. 刪除消費記錄 (by created_by)
        exp_res = supabase.table("expenses").delete().eq("created_by", target_user_id).execute()
        deleted_counts["expenses"] = len(_rows(exp_res))
        print(f"   ✅ 消費記錄: {deleted_counts['expenses']} 筆")
        
        # 3. 刪除行程細項 (by itinerary_id)
        items_deleted = 0
        for trip_id in trip_ids:
            items_res = supabase.table("itinerary_items").delete().eq("itinerary_id", trip_id).execute()
            items_deleted += len(_rows(items_res))
        deleted_counts["items"] = items_deleted
        print(f"   ✅ 行程細項: {items_deleted} 筆")

        # 3.5. 刪除旅途膠囊 (在主行程級聯刪除前擷取所有 photo_url；此表目前無 DB Trigger 清理)
        capsules_deleted = 0
        author_cap_res = supabase.table("trip_capsule_entries").delete().eq("author_id", target_user_id).execute()
        author_cap_rows = _rows(author_cap_res)
        capsules_deleted += len(author_cap_rows)
        media_urls.update(collect_cloudinary_urls(author_cap_rows, fields=("photo_url",)))
        for trip_id in trip_ids:
            trip_cap_res = supabase.table("trip_capsule_entries").delete().eq("trip_id", trip_id).execute()
            trip_cap_rows = _rows(trip_cap_res)
            capsules_deleted += len(trip_cap_rows)
            media_urls.update(collect_cloudinary_urls(trip_cap_rows, fields=("photo_url",)))
        deleted_counts["capsules"] = capsules_deleted
        print(f"   ✅ 旅途膠囊: {capsules_deleted} 筆")
        
        # 4. 刪除成員關係 (by user_id)
        mem_res = supabase.table("trip_members").delete().eq("user_id", target_user_id).execute()
        deleted_counts["members"] = len(_rows(mem_res))
        print(f"   ✅ 成員關係: {deleted_counts['members']} 筆")

        # 4.5. 回收無其他成員的孤兒 SYSTEM / PARTNER 行程（避免 GDPR 刪帳後留下殭屍範例/聯名列）
        orphan_system_trips_deleted = 0
        for sys_tid in candidate_system_trip_ids:
            rem_res = supabase.table("trip_members").select("user_id").eq("itinerary_id", sys_tid).limit(1).execute()
            if _rows(rem_res):
                continue
            sys_exp_res = supabase.table("expenses").delete().eq("itinerary_id", sys_tid).execute()
            deleted_counts["expenses"] = deleted_counts.get("expenses", 0) + len(_rows(sys_exp_res))
            sys_items_res = supabase.table("itinerary_items").delete().eq("itinerary_id", sys_tid).execute()
            deleted_counts["items"] = deleted_counts.get("items", 0) + len(_rows(sys_items_res))
            sys_cap_res = supabase.table("trip_capsule_entries").delete().eq("trip_id", sys_tid).execute()
            sys_cap_rows = _rows(sys_cap_res)
            deleted_counts["capsules"] = deleted_counts.get("capsules", 0) + len(sys_cap_rows)
            media_urls.update(collect_cloudinary_urls(sys_cap_rows, fields=("photo_url",)))
            sys_del_res = (
                supabase.table("itineraries")
                .delete()
                .eq("id", sys_tid)
                .in_("created_by", ["SYSTEM", "PARTNER"])
                .execute()
            )
            orphan_system_trips_deleted += len(_rows(sys_del_res))
        if orphan_system_trips_deleted:
            print(f"   🧹 回收孤兒 SYSTEM 範例行程: {orphan_system_trips_deleted} 筆")
        
        # 5. 刪除主行程 (by creator_id)
        trip_res = supabase.table("itineraries").delete().eq("created_by", target_user_id).execute()
        deleted_counts["trips"] = len(_rows(trip_res)) + orphan_system_trips_deleted
        print(f"   ✅ 主行程: {deleted_counts['trips']} 筆")

        # 6. 刪除個人偏好設定與無 FK 的通知/推播訂閱（並立即失效 60s 偏好快取）
        try:
            pref_res = supabase.table("user_preferences").delete().eq("user_id", target_user_id).execute()
            deleted_counts["preferences"] = len(_rows(pref_res))
        finally:
            from services.memory_service import MemoryService
            MemoryService.invalidate_user_cache(target_user_id)

        notif_res = supabase.table("notifications").delete().eq("user_id", target_user_id).execute()
        deleted_counts["notifications"] = len(_rows(notif_res))

        push_res = supabase.table("push_subscriptions").delete().eq("user_id", target_user_id).execute()
        deleted_counts["push_subscriptions"] = len(_rows(push_res))

        # 7. 刪除使用者主檔並收集大頭貼 URL (此表無 DB Trigger)
        user_res = supabase.table("users").delete().eq("id", target_user_id).execute()
        user_rows = _rows(user_res)
        deleted_counts["users"] = len(user_rows)
        media_urls.update(collect_cloudinary_urls(user_rows, fields=("avatar_url",)))
        return deleted_counts, media_urls

    try:
        deleted_counts, media_urls = await run_in_threadpool(_delete_db_records)
        deleted_counts["cloudinary_assets"] = await destroy_cloudinary_assets(media_urls)
        
        print(f"🎉 GDPR 刪除完成: {deleted_counts}")
        return {
            "status": "success",
            "message": "所有資料已刪除",
            "deleted": deleted_counts
        }
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"🔥 GDPR Delete Error: {e}")
        raise HTTPException(status_code=500, detail="刪除用戶資料失敗，請稍後重試")
