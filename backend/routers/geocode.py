"""
Geocode Router
--------------
Handles all geocoding-related API endpoints.
"""

from typing import Optional
from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, Field
from models.base import GeocodeSearchRequest, GeocodeReverseRequest
from services.geocode_service import (
    smart_geocode_logic,
    reverse_geocode_with_photon,
    reverse_geocode_with_ai_enhancement,  # 🆕 AI 增強版
    log_debug,
    geocode_place, # 🆕 用於 Tier 3 Fallback
    resolve_address_pipeline,
    resolve_fusion_anchor_coords,
    haversine_km,
    normalize_cjk_chars,
)
from services.link_resolver import resolve_google_maps_link # 🆕 Link-to-Pin 核心
from models.base import ResolveAddressRequest, ResolveAddressErrorResponse
import httpx
import re
import asyncio
from utils.limiter import limiter, get_public_ip_rate_limit_key
from utils.search_util import is_poi_query
from services.smart_search_service import smart_search

router = APIRouter(prefix="/api/geocode", tags=["geocode"])


class GeocodeResolveLinkRequest(BaseModel):
    """公開連結解析請求（含長度上界防禦）"""
    url: Optional[str] = Field(default=None, max_length=2048)
    type: Optional[str] = Field(default="map", max_length=32)


async def _timed_smart_search(**kwargs):
    """獨立包裹 Task B (smart_search) 逾時保護，確保不拖垮並行的 Task A 地理編碼結果。"""
    try:
        return await asyncio.wait_for(smart_search(**kwargs), timeout=8.0)
    except asyncio.TimeoutError:
        log_debug("⏱️ [Fusion] smart_search timed out (>8.0s), falling back to base geocode")
        return None
    except Exception as exc:
        log_debug(f"⚠️ [Fusion] smart_search failed cleanly: {exc}")
        return None


@router.post("/search")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def geocode_search(
    request: Request,
    body: GeocodeSearchRequest,
    x_gemini_key: str = Header(None, alias="X-Gemini-Key"),
    x_gemini_api_key: str = Header(None, alias="X-Gemini-API-Key"),
):
    """🔍 智能地理編碼搜尋（四層架構）
    
    使用多層地理編碼策略：
    1. LANDMARKS_DB 秒回
    2. Photon 中文優化
    3. Nominatim 降級
    4. ArcGIS 最終降級
    
    🆕 支援結構化過濾參數 (country/region)
    """
    resolved_gemini_key = x_gemini_key or x_gemini_api_key
    raw_locale = str(body.locale or "zh").strip().lower()
    is_en = raw_locale.startswith("en")
    locale = "en" if is_en else "zh"
    log_debug(f"REQ: q='{body.query}', trip='{body.tripTitle}', country={body.country}, region={body.region}, zoom={body.zoom}, bias={body.lat},{body.lng}, locale={locale}")
    
    # 💡 搜尋融合 (Search Fusion) Phase 1: 意圖雙向觸發
    # 如果偵測到具體的 POI 意圖（如「拉麵」、「景點」），同步啟動 Smart Search 挖掘。
    search_tasks = []
    
    # Task A: 標考地編碼 (核心導航)
    search_tasks.append(smart_geocode_logic(
        body.query, 
        body.limit, 
        body.tripTitle, 
        resolved_gemini_key, 
        body.lat, 
        body.lng,
        body.country,
        body.region,
        body.zoom,
        body.bbox,
        locale=locale,
    ))
    
    # Task B: 智慧意圖挖掘（僅在偵測到意圖、有 API Key 且具備真實/城市/國別錨點時啟動，嚴禁無座標盲灌東京）
    fusion_lat, fusion_lng = resolve_fusion_anchor_coords(
        lat=body.lat,
        lng=body.lng,
        query=body.query,
        region=body.region,
        trip_title=body.tripTitle,
        country=body.country,
    )
    trigger_smart = bool(
        is_poi_query(body.query)
        and resolved_gemini_key
        and fusion_lat is not None
        and fusion_lng is not None
    )
    if trigger_smart:
        log_debug(f"🧠 [Fusion] POI Intent Detected: '{body.query}' @ ({fusion_lat:.4f}, {fusion_lng:.4f}) -> Triggering Smart Search")
        search_tasks.append(_timed_smart_search(
            api_key=resolved_gemini_key,
            query=body.query,
            lat=fusion_lat,
            lng=fusion_lng,
            region=body.region or body.tripTitle,
            trip_title=body.tripTitle,
            max_results=min(body.limit, 20) if (body.limit and body.limit > 0) else 10,
            locale=locale,
        ))
    
    # 並行處理
    results = await asyncio.gather(*search_tasks, return_exceptions=True)
    
    geocode_results = []
    smart_results = None
    
    # 解析 A: 地理編碼結果 (必然存在)
    if not isinstance(results[0], Exception):
        geocode_results = results[0]
        
    # 解析 B: 智慧搜尋結果 (選用)
    if trigger_smart and len(results) > 1 and not isinstance(results[1], Exception):
        smart_results = results[1]
        
    # 🧬 結果匯流 (Normalization)：優先讀取 v2 "results"，向後相容舊版 "recommendations"
    raw_smart_items = None
    if isinstance(smart_results, dict):
        if isinstance(smart_results.get("results"), list) and smart_results["results"]:
            raw_smart_items = smart_results["results"]
        elif isinstance(smart_results.get("recommendations"), list) and smart_results["recommendations"]:
            raw_smart_items = smart_results["recommendations"]

    if raw_smart_items:
        fusion_pois = []
        default_addr = "Nearby" if is_en else "推薦地點"
        default_name = "Unknown Place" if is_en else "未知地點"
        for rec in raw_smart_items:
            if not isinstance(rec, dict):
                continue
            lat_val = rec.get("lat")
            lng_val = rec.get("lng")
            if lat_val is None or lng_val is None:
                continue
            highlights = rec.get("highlights")
            first_highlight = highlights[0] if isinstance(highlights, list) and len(highlights) > 0 else None
            name = rec.get("name") or default_name
            address = rec.get("address") or first_highlight or default_addr
            reason = rec.get("reason")
            if reason:
                subtitle = reason
            elif rec.get("address"):
                subtitle = rec["address"]
            elif rec.get("distance") is not None:
                subtitle = f"{rec['distance']}m"
            else:
                subtitle = ""
            display_name = f"✨ {name} ({subtitle})" if subtitle else f"✨ {name}"
            fusion_pois.append({
                "name": name,
                "display_name": display_name,
                "lat": lat_val,
                "lng": lng_val,
                "type": "poi",
                "importance": 0.9,
                "address": address,
                "source": "smart_fusion"
            })
        if fusion_pois:
            # 決定混合策略：保留 Task A 既有智慧排序不二次重排，改以「同正規化名＋<50m」安全去重合併並嚴格遵守 body.limit
            base_list = geocode_results.get("results", []) if isinstance(geocode_results, dict) else (geocode_results if isinstance(geocode_results, list) else [])
            merged: list = []

            def _is_same_place(a: dict, b: dict) -> bool:
                na = re.sub(r"\s+", "", normalize_cjk_chars(str(a.get("name") or "")))
                nb = re.sub(r"\s+", "", normalize_cjk_chars(str(b.get("name") or "")))
                if not na or na != nb:
                    return False
                a_lat, a_lng = a.get("lat"), a.get("lng")
                b_lat, b_lng = b.get("lat"), b.get("lng")
                if a_lat is None or a_lng is None or b_lat is None or b_lng is None:
                    return False
                try:
                    return haversine_km(float(a_lat), float(a_lng), float(b_lat), float(b_lng)) < 0.05
                except (TypeError, ValueError):
                    return False

            for item in [*fusion_pois, *base_list]:
                if not isinstance(item, dict):
                    continue
                if any(_is_same_place(item, existing) for existing in merged):
                    continue
                merged.append(item)

            if body.limit is not None and body.limit > 0:
                merged = merged[:body.limit]
            return {"results": merged, "source": "smart_fusion"}
        
    return geocode_results


@router.post("/reverse")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def geocode_reverse(request: Request, body: GeocodeReverseRequest):
    """反向地理編碼：座標 → 地名
    
    使用 Photon（免費無限制）
    """
    print(f"🔍 Reverse geocode: ({body.lat}, {body.lng})")
    
    # 使用 Photon 反向地理編碼
    result = await reverse_geocode_with_photon(body.lat, body.lng)
    if result:
        return {"success": True, **result}
    
    return {"success": False, "name": "Unknown", "address": ""}


@router.post("/resolve-link")
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def geocode_resolve_link(request: Request, body: GeocodeResolveLinkRequest):
    """🆕 Heuristic Dual-Link Engine (2026)
    
    解析 Google Maps 座標或 官網/社群 媒體首圖。
    body: { url: str, type: "map" | "media" }
    """
    url = body.url
    res_type = body.type or "map"
    
    if not url:
        return {"success": False, "error": "No URL provided"}
        
    # 🛡️ Phase 1: Input Sanitization (針對 iPhone 分享雜訊)
    # 提取第一個 http/https 連結，過濾掉店名與地址雜訊
    if res_type == "map":
        url_match = re.search(r'(https?://[^\s]+)', url)
        if url_match:
            # ✂️ Surgical Strip: Remove trailing punctuation often found in mobile shares
            new_url = url_match.group(1).rstrip('.,!?:;"\'。，！？')
            if new_url != url:
                log_debug(f"🧹 Sanitization: Extracted clean URL from input blob: {new_url[:50]}...")
                url = new_url
        
    if res_type == "media":
        # 解析官網/IG/FB 首圖
        from services.link_resolver import resolve_generic_link
        result = await resolve_generic_link(url)
        return result

    # 預設：解析地圖 (Tier 1 & 2: Redirect + Regex)
    result = await resolve_google_maps_link(url)
    
    # Tier 3: Semantic Fallback
    if not result.get("lat") and result.get("query"):
        geo = await geocode_place(result["query"])
        if geo:
            result["lat"] = geo["lat"]
            result["lng"] = geo["lng"]
            result["method"] = f"{result['method']}+jit_geocode"
            
    return {"success": True, **result}


@router.post("/resolve-address", response_model=None)
@limiter.limit("60/minute", key_func=get_public_ip_rate_limit_key)
async def resolve_address(
    request: Request,
    body: ResolveAddressRequest,
    x_gemini_key: str = Header(None, alias="X-Gemini-Key"),
    x_gemini_api_key: str = Header(None, alias="X-Gemini-API-Key"),
):
    """📍 獨立地址解析器 (FOSS 規範)
    專門處理結構化地址與 5 大黃金屬性。
    統一返回 ResolveAddressErrorResponse DTO 以利前端判斷 retryable。
    """
    resolved_gemini_key = x_gemini_key or x_gemini_api_key
    try:
        result = await resolve_address_pipeline(body.address, user_gemini_key=resolved_gemini_key)
        if result:
            return {"success": True, **result}
        
        # 找不到但沒有拋錯
        from fastapi.responses import JSONResponse
        return JSONResponse(
            status_code=404,
            content={"code": "NOT_FOUND", "message": "無法在地圖上定位此地址", "retryable": False}
        )
        
    except httpx.HTTPStatusError as e:
        status = e.response.status_code
        retryable = status in [500, 502, 503, 504]
        
        if status in [429, 403]:
            # Nominatim 限流或 UA 阻擋
            retryable = True
            message = "解析服務繁忙或遭遇限流，請稍後再試"
            status = 429 # Normalize to 429
        else:
            message = "外部地圖服務暫時無法連線"
            
        from fastapi.responses import JSONResponse
        return JSONResponse(
            status_code=status,
            content={"code": f"HTTP_{status}", "message": message, "retryable": retryable}
        )
    except Exception as e:
        print(f"🔥 [Geocode] Resolve Link Internal Error: {e}")
        from fastapi.responses import JSONResponse
        return JSONResponse(
            status_code=500,
            content={"code": "INTERNAL_ERROR", "message": "連結解析發生內部錯誤，請稍後重試", "retryable": True}
        )
