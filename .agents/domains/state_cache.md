# 領域知識庫：狀態持久化、SWR 快取與自癒 (state_cache)

> **所屬領域**: SWR v2, Zustand v5, 自癒狀態機, 深層連結 (Deep Link), 路由跳轉

## 🏛️ 架構決策 (Decisions)
- **Realtime 有界佇列＋單調 Epoch ABA 防線、DO 延後決議、鎖定 maplibre-gl@6.22.0 與 Next.js 16 'use cache' 分享頁契約 (AD-333)**: frontend/lib/hooks/useTripRealtime.ts 禁建未訂閱 fallbackChannel，採有界 TTL queueMap（32 trips / 20 items / 30s）＋單調 epochMap ＋ isAttachmentActive/isEffectActive 堵 ABA 雙派發、重入排空與飛行中 detach() 殭屍復活；旅遊低頻協同明確續用 $0 Supabase Realtime＋Postgres 行鎖＋agent_fallback_tasks，延後 $5+/月 Cloudflare Durable Objects。刻意鎖定 maplibre-gl@6.22.0（後續已於 2cbd4a9 控管升級至 6.23.1）並於 dependabot.yml 雙排 maplibre-gl 與 react-map-gl（0 CVE 下免強迫重抓 506KB sw.js Worker 並避 8.2.0 回歸）。share/[shareCode]/page.tsx 必用純伺服端 getServerApiHost()、外層 PUBLIC_ID_REGEX 短路（-100% 非法擊穿）、'use cache' 顯式 60/60/3600 與 404 10/10/30、8000ms 逾時、429/5xx/髒資料 throw ＋ error.tsx router.refresh() ＋ noindex（10 人/分請求 -95%；不動 PublicTripView.tsx）。

- **全球自適應 Open-Meteo 前端天氣快取鍵統一契約 (AD-331)**: frontend/lib/weather-api.ts 全面採用全球座標自適應 timezone=auto&forecast_days=1（AQI 與 Ensemble）、parseIsoYmdStrict Date.UTC 回驗、sanitizeAqiArray、1h TTL + 跨午夜日期比對驅逐、safe*StorageItem 防無痕 SecurityError/QuotaExceededError，並以 isValidWeatherCoord 保留格林威治 lng=0 與基多 lat=0（僅擋 Null Island (0,0)）。frontend/lib/weather-location.ts 統一 itinerary-view.tsx 與 chat-widget.tsx 座標與時區解析，根除小寫標題偷渡東京、以 res.ok + forecast.length > 0 防止空陣列毒化 24h/7d 快取、並以 getFiveDayData?.() 維護測試相容。

- **Partner /pt/[slug] 12 處同級隔離、非 Route Group 凍結守衛與方案 B 領取交接契約 (AD-321)**: 公開合作頁 /pt/[slug] 嚴禁拆 Next.js Route Groups 搬移 app/page.tsx（保 6 大凍結檔 0 異動與 11+ 既有哨兵測試），必於 app/layout.tsx 以同級 <Suspense fallback={null}><AppChromeRouteGate /></Suspense> 閘控 5 支 App-Chrome 元件並原位保留 <ServiceWorkerRegister />。route-guard.ts 精確匹配 p === '/pt' || p.startsWith('/pt/')；TripProvider 必藉 <PartnerPathObserver> 響應式切換 useTrips(isPartnerRoute ? null : userId) 護軟導航回 / 立即恢復；PwaHardSkeleton 必於讀 sessionStorage 前對 /pt* 早退；LanguageContext 與 HtmlLangSync 豁免 /pt* 改由 PartnerLanguageContext 獨立管理並以 isLanguageResolved 門控 page_view 遙測；ThemeContext 與全部 Storage 讀寫必包 try/catch 防 Safari/IAB 無痕崩潰；registry.ts 與 claim-handoff.ts 必用 Object.prototype.hasOwnProperty（封殺 constructor/tostring）、10 分鐘有界 TTL、線上且非 tbj_rec_* 真 UUID 才自動領取，並同步檢查 pending.lang 與 URL ?lang= 避免外國客吐中文 Toast。

- **True Opaque Realtime Signal 雙向白名單與未鑑權快取禁寫契約 (AD-316)**: frontend/lib/hooks/useTripRealtime.ts 必於出站與入站雙向強制 ALLOWED_REALTIME_EVENTS 與 sanitizeOpaqueBroadcastPayload() 嚴格白名單：公開房間 realtime-trip-${tripId} 僅允許無 PII 門鈴（scope/dayIndex/dayNumber/day_number/type/action/orderedItemIds<=500/id/deleted_id），嚴禁 PNR、飯店碼、清單/筆記明文、封面 URL、標題或原始 author_id UUID 上線；必以 Object.prototype.hasOwnProperty 取值、封殺 __proto__/constructor/prototype 與控制字元、將 tripId/senderSessionId/timestamp 置於 ...safeData 後防信封覆蓋、入站拒收跨行程 tripId 與陣列。接收端嚴禁直寫未鑑權廣播資料至 SWR 快取或元件 state，一律改呼 mutate(..., undefined, { revalidate: true })（實證穿透 8s dedupingInterval），僅保留無 PII item:reorder 0ms 鏡像與 info-view detail.scope==='flight_hotel' 草稿保護提示。

- **無競態 L1+L2 逐鍵 IDB 離線 Store 與 SWR 快取換行程同步圍欄契約 (AD-314)**: 離線查詢型 Store（holidayStore.ts）棄用非同步 Zustand persist 防 t=0ms hydration 競態，採 L1 記憶體 Map + L2 逐鍵 idb-keyval（30d supported / 1d unsupported TTL、元素級 every(isValidPublicHoliday) 驗核、typeof indexedDB 置於 try/catch 內防受限 iframe 拋 SecurityError、外層 try/finally 清除 inFlightRequests 防 L2 提早 return 洩漏、裸 fetch credentials:'omit' + 5s 超時 + 60s 冷卻 + [2020,2035] 短路）。itinerary-view.tsx 必以 dailyLocsTripId 追蹤 dailyLocs 所屬行程防 SWR 快取同步切換首幀殘影；selectEffectiveDailyLocs() 防空 {} 遮蔽 trip.daily_locations；useTripHolidays 僅依賴原始字串 [pairsFingerprint]。

- **前端帶書籤滾動聊天記憶、單次消費 sessionStorage 跨頁 AI 匯入交接與無污點 MISSING_KEY_SENTINEL 契約 (AD-310)**: frontend/components/chat-widget.tsx 必採 (summary, coveredCount) 帶書籤滾動壓縮確保送往後端之歷史為 [0..coveredCount-1 摘要] + [coveredCount..最新原文] 零中段蒸發，切點經 computeRollingSummaryCutIndex 對齊用戶回合並以 summaryTripGenRef 阻斷跨行程串場；後端摘要端點對 [對話記憶摘要] 放寬至 1,200 字防二輪腰斬。缺金鑰提示必以 MISSING_KEY_SENTINEL='__SETUP_REQUIRED__' 於渲染期翻譯並自歷史陣列排除（消滅 CodeQL #200 污點流且即時切換語系）。frontend/lib/ai-import-handoff.ts 採 60s TTL、100K 上限、全 try/catch 單次消費 sessionStorage 交接以解詳情頁缺 CreateTripModal 事件蒸發，關窗清草稿並以 useCallback 穩定 onOpenChange；批次卡支援中文數字天數、混合/別名結構、取消 3 筆截斷、錯誤提示與單筆防連點鎖。

- **SWR 響應式鍵去重與 AppShell 預熱錯峰暨 TripDialogs AbortError 禁同步重跑契約 (AD-303)**: frontend/lib/hooks.ts 嚴禁於掛載期以無條件 useEffect(() => mutate()) 繞過 SWR 去重，統一由響應式鍵 [tripId, userId] 搭配 revalidateOnMount: true 與 dedupingInterval: 8000 對齊 app-shell.tsx 3500ms 隱形預熱（保留 __resetTripDetailMutateMapForTesting 匯出），將 iOS 冷啟動 /api/trips/{id} 穩控於 1x。TripDialogs.tsx 必建 AbortController 透傳 aiApi.generateTripStream，關窗/卸載自動 abort() 且 catch 中遇 AbortError 或 signal.aborted 立即退出，嚴禁落入 aiApi.generateTrip 同步重跑；api.ts consumeTripStream 必於 finally 呼叫 reader.cancel()。

- **全棧行程天數單一真相 (trip-days.ts)、0ms 樂觀縮短隔離與純日曆防滾動契約 (AD-297)**: 前端全站天數與日期算術統一走 frontend/lib/trip-days.ts（MAX_TRIP_DAYS=365，嚴禁 || 7 或 Math.max(..., 5) 墊底）：parseLocalYmd 必回驗年月日防 2026-02-31 靜默滾動；diffDaysLocal 用 Date.UTC 免疫 DST 23h/25h；addDaysLocal/formatLocalYmd 全程本地日曆防跨時區 ±1 日偏移。當具明確起迄日（effectiveDates > 0）時僅採 Math.max(1, effectiveDates, effectiveActivities)，嚴禁計入 daily_locations 或陳舊 total_days（護 itinerary-view.tsx 0ms 樂觀縮短不反彈）；僅無日期草稿才參照正整數 daily_locations 與 total_days。ChatWidget 必以 tripDetail?.id === activeTripId 隔離殘留快取；DateTimePickers 無有效 tripStartDate 必隱藏月曆、上下月鎖定行程月份、於 Popover onOpenChange 同步月份（合規 React Compiler）；ExpenseDialog 統一 normalizeDateYmd 並為區間外舊帳自動保留原日期 <option>。

- **城市優先詞界目的地推斷與彈窗／清單防 Stale Prop 彈回契約 (AD-290)**: affiliate-destinations.ts / affiliate-utils.ts / airport-mapping.ts 的目的地與機場推斷必採「城市鍵嚴格優先於國家／省級鍵、同層最長優先」＋ ASCII 詞界匹配＋句中 'us' 限大寫 US＋Token 級 CJK 去雜訊（剩餘長度>=2 才剝前綴以保護蜜月灣）。DetailDialog 必於關窗清除 isEditing/showCompareTickets、以 lastSyncedPropsRef 防止儲存清空 reservation_code 後遭舊 prop 彈回、統一 reservationCode.trim() 並於收合態省略 aria-controls。EditableDailyChecklist 必以 latestItemsPropRef 於本地提交與協同合併時推進同步指標，且 resolveOwnerId 必對 userId/localStorage 執行 .trim()。

- **Token-Bound 200-Only 保險庫冷卻、CAS Epoch 與分頁作用域 Dirty-Flag 刷新契約 (AD-281)**: frontend/lib/auth-session.ts 背景保險庫同步強制檢查 document.visibilityState === 'visible'、綁定當前 token 與 CAS syncId epoch，且僅於 HTTP 200 時啟動 5 分鐘冷卻；全 5 支生產會話／換帳函式（ensureValidSession、restoreAccountWithKey、rotateAccountRecoveryKey、reanchorSessionWithKey、resetAndStartFreshSession）皆必須呼叫 resetVaultSyncState() 重置狀態。app-client-layer.tsx 顯式傳入 { force: true }；refresh-active-view 須於 target 過濾後以 if (!isActive) 記錄 pendingRefresh dirty-flag，待切回分頁再補刷（含 useMapillaryAutoFill 定向 itinerary），杜絕 45x credential 與 10x 全域刷新風暴。

- **個人頁 Traveler 佔位名防覆蓋鎖、四重非同步競態防線與登入孤兒 UUID 自癒重試契約 (AD-256)**: 純模組 frontend/lib/nickname-utils.ts 獨立提供 normalizeUserInputNickname / sanitizeEffectiveNickname（auth-session.ts 再匯出），避免測試 vi.mock('@/lib/auth-session') 關閉 UI 清洗。LandingPage handleLogin 與 ProfileView handleSaveProfile 皆須先經 normalizeUserInputNickname 清洗（拒收純隱形字元與字面 null/undefined，確保 ensureValidSession、localStorage.user_nickname 與 usersApi.updateProfile 寫入一致，絕不讓 updateProfile 反覆蓋原子清洗暱稱）；LandingPage 於 (!uuid || !hasCachedToken) && navigator.onLine 單步帶入真名（modern tbj_rec_* 換票省略 name），若既有孤兒 UUID 遭訪客自癒清除則立即補發全新建帳並保留 updateProfile 跨雲過渡保底。ProfileView 嚴禁後端預設佔位名（Traveler 等）或無效字面值覆蓋本機有效真名，並以 isMountedRef、profileReqSeqRef（每次拉取與存檔遞增作廢舊請求）、isEditingRef 與 localStorage.getItem('user_uuid') === userId 四重防線封堵競態與跨帳號回滾污染。

- **零外洩後落盤即時廣播、本地私密保留合併、防抖計數守恆與 Day 0/1 清單同步契約 (AD-250；傳輸層已由 `AD-316` 升級為全面純門鈴 Opaque Signal)**: 協同端點 broadcastTripEvent 必須在 await tripsApi.updateDayData(...) 後端落盤成功後才發送；自 `19d1e6e` (`AD-316`) 起傳輸層與接收端已進一步升級為嚴格純門鈴白名單＋鑑權 SWR 重拉（不再經 WebSocket 傳送清單／筆記明文或直寫 SWR 快取，僅保留 `stripPrivateForBroadcast()`/`mergeIncomingWithLocalPrivate()` 匯出供既有測試與本端合併相容）。其餘防禦契約維持不變：itinerary-view.tsx 須以 useMemo 穩定每日陣列參照並對 500 錯誤去重單一 Toast；Day 1 清單樂觀寫入須同步歸零 day_checklists[0] = [] 對齊後端 Day 0 合併清理；500ms 勾選防抖必以 hasPendingDebounceRef 每視窗僅累加一次 pendingUpdatesCount、失敗回滾至 committedItemsRef，且所有立即變更 (add/remove/privacy/saveEdit) 前須先執行 cancelPendingDebounce() 杜絕過期計時器復活已刪項目。

- **雙語儲存雙獨立容錯、執行期白名單與安全模板插值契約 (AD-236)**: LanguageContext.tsx 必須將 localStorage.setItem 與 document.cookie 分離為兩個獨立 try/catch 區塊（QuotaExceededError 不可阻斷 Cookie 同步），並於掛載讀取與 LandingPage 掛載 useEffect 全面包裹 try/catch；setLang 必須執行 isValidLanguage() 校驗同時保持 useCallback([], []) 穩定性。共用 translateTemplate() 必須以 Object.prototype.hasOwnProperty.call(dict, key) 阻擋原型鍵查詢，並以 split/join 替代動態 RegExp.replace 消除 $& 展開缺陷且支援 SSR fallback params。

- **認證失敗指紋鎖與永久彈窗靜默取代短時間冷卻法 (AD-228)**: 當 SWR refreshInterval (15s) 大於冷卻時間時，10s/5s 時間冷卻會演變為無限 401 風暴。ensureValidSession 必須改採 JSON 防碰撞憑證指紋鎖 (lastFailedExchangeFingerprint)：相同憑證指紋於本頁內永久阻斷重試，憑證一更新立即解鎖；dismissReauthPrompt 以 isReauthDismissedInMemory 在當前頁面維持離線靜默（僅保留 lastRestoredAt < 5000ms 吸收恢復前在途請求）；useExpenses/useTripCapsules/usePoiPool 一律停試 401/403/404。

- **TripDialogs Daily Locations Clearing on Existing Trip Merge**: In TripDialogs.tsx, when merging AI/Markdown parsed results into an existing trip (saveTarget === 'existing'), tripsApi.importToTrip must pass daily_locations: {} to prevent stale destination anchors from a prior parse from poisoning the target existing trip's spatial anchor.

- **isUserLoggedIn() Operator Precedence & In-Place Reauth Boundary**: In frontend/lib/auth-session.ts, isUserLoggedIn() MUST maintain backward compatibility for orphan recovery keys (where user_recovery_key exists without nickname) so that 401 triggers in-place re-auth modal (auth-session-resilience TC-10/TC-11). Do NOT conflate visitor mount suppression with isUserLoggedIn definition.

- **Unauthenticated Visitor Session Lifecycle & Recovery Toast Isolation**: In frontend/components/app-client-layer.tsx and frontend/lib/auth-session.ts, unauthenticated visitors accessing '/' MUST NOT trigger toast notifications for '✨ 帳號引繼碼已自其他裝置同步更新' or automatically call ensureValidSession() on mount/reconnect. All tabiji:recovery_key_updated custom events MUST carry a detail.source tag ('initial_bootstrap', 'session_exchange', 'remote_sync', 'local_reanchor'). AppClientLayer MUST filter strictly with 'if (!isUserLoggedIn()) return;' and 'if (customEvent.detail?.source !== "remote_sync") return;'.

- **Temporal Lifecycle Non-Inhibition Invariant**: Temporal service lifecycle status (BEFORE_TRIP, IN_TRIP, AFTER_TRIP) must never inhibit mutation tool calling. The prompt must explicitly state that users have full simulation and planning permissions regardless of dates.

- **Unauthenticated Visitor Reauth Suppression & Identity Self-Healing**: triggerReauthPrompt and SessionReauthModal must strictly verify isUserLoggedIn() (checking user_nickname && user_uuid || user_recovery_key) before broadcasting or opening. In ensureValidSession, 401 for unauthenticated visitors purges orphan UUIDs and resets lastFailedExchangeFingerprint = null, unlocking login. LandingPage handleLogin must implement dual-track bootstrap (online: ensureValidSession server registration, offline: generateUUID fallback).

- **Non-Blocking Preferences Graceful Degradation & Debounced Revalidation Loop**: usersApi.getPreferences must catch 401/403/404 and network errors, gracefully returning empty array [] without throwing unhandled exceptions to console. ProfileView must listen to 'tabiji:recovery_key_updated' with a 300ms debounce to auto-revalidate preferences and profile data upon in-place re-anchoring.

- **401 Self-Healing Token Retention & In-Place Modal Prompt**: In api.ts and hooks.ts, existing session tokens must be preserved across 401 as proof-of-possession for ensureValidSession exchange; upon exchange failure, token is purged and triggerReauthPrompt is fired to wake SessionReauthModal in-place without manual logout.

- **Stale Token CAS Purge & Credential Fingerprint Lock (Superseded 10s Cooldown in be7a32c/bdf1d8a)**: When background vault synchronization (/api/auth/credential) returns 401 Unauthorized, client must apply Compare-And-Swap cleanup (only remove TOKEN_KEY if localStorage still holds the same rejected token). In ensureValidSession, replace fixed 10000ms timers (which clash with 15s SWR polling) with JSON fingerprint locking (lastFailedExchangeFingerprint): identical credentials stay locked until changed, while transient network/5xx errors remain retryable.

- **Post-Restoration Grace Window Against Modal Thrashing**: Client-side triggerReauthPrompt must enforce a 5000ms grace cooldown based on lastRestoredAt timestamp to absorb in-flight stale 401 responses fired before re-anchoring, preventing modal reopening thrashing.

- **Root Layer Realtime Subscription & Event Bus Invariant**: Account-level Realtime broadcast channels must be subscribed exclusively at the top-level client layer and communicate to deep views via DOM CustomEvents to avoid blindspots and redundant connections.

- **Opaque Invalidation Signal for Realtime WebSocket Channels**: Realtime broadcast events (e.g. CREDENTIAL_ROTATED) must never contain plaintext secrets or user tokens in their payload. Broadcasts must function strictly as opaque invalidation signals (timestamp only), forcing clients to fetch fresh state over authenticated HTTPS.

- **Realtime Channel Coordinator Detach Queue Pruning**: When unmounting a realtime channel via RealtimeChannelCoordinator.detach(tripId), queueMap for that tripId must be pruned atomically to prevent stale event replay upon rejoining the trip.

- **Predicate Invalidation for SWR Tuple Keys**: When SWR keys are declared as Tuples (e.g. ['/api/trips/...', userId]), mutations must use Predicate matching functions (key => Array.isArray(key) && key[0].startsWith(...)) and explicitly pass undefined, { revalidate: true }.

- **Service Worker Dynamic Trip API NetworkOnly Invariant**: Dynamic trip APIs (/api/trips/) must be routed as NetworkOnly in the Service Worker. Never apply StaleWhileRevalidate in the SW when SWR and IndexedDB (L0/L1) manage client-side state, preventing double-cache overwrite.

- **Strict Local-First Recovery Key Anti-Overwrite Invariant**: In client auth-session handling, if a local recovery key exists in localStorage, it must never be overwritten if a session response returns a mismatched user_id. Such occurrences must trigger an alert and throw an error to preserve account ownership.

- **UX 機能融合與雙軌自癒備援法則 (INV-UI-024 / INV-STATE-037 / Dual-Purpose UI)**: 系統必須維持即時同步（增量廣播，主打多人 0ms 極速體驗）與手動/手勢重整（全量快照，主打手機休眠喚醒、丟包與競態調和）雙軌架構。手動重整應無感封裝於通知鈴鐺或下拉手勢中，兼顧介面極簡留白與 100% 狀態自癒防呆。

- **即時記憶體廣播鏡像與 0ms 樂觀解耦法則 (AD-149)**: 協同廣播通道必須利用 clientSessionId 物理過濾本端回環；同伴拖曳排序廣播以 orderedItemIds 在記憶體中 0ms 鏡像重排卡片以消弭 SWR 提前拉取導致的資料庫競態回彈；所有本機表單操作必須先更新 State 並立即關閉表單，背景發送請求且遇錯自動回滾；廣播接收端必須強制注入 Array.isArray(data) 邊界斷言。

- **前端 401 自動換票重試遞迴熔斷法則 (AD-148)**: 全域 Fetch 攔截器與串流發起端在收到 401 觸發靜默換票與重試時，必須強制標記 _isRetry: true 並跳過認證端點本身與已消費 Request Body (input.bodyUsed)；嚴禁無限制重試，徹底杜絕 Token 刷新死循環與 Stream 耗盡崩潰。

- **前端無感 Session 自動換發與生命週期自癒法則 (AD-146)**: 前端應用必須於 AppClientLayer 掛載期預檢並靜默換發 Session JWT，並註冊 online 與 visibilitychange 生命週期監聽器於前景喚醒時提前自動刷新憑證；全域 API 代理層必須具備 401 攔截與單次透明換票重試機制，徹底消除用戶因 Token 過期產生的操作中斷。

- **前端動態代理與單例換票防抖法則 (AD-145)**: 前端包裝全域 fetch 時，嚴禁在模組載入期以 bind(window) 鎖定靜態參照，必須於執行期動態獲取 globalThis.fetch 以確保 Vitest/Node 測試相容性；同時，會話換票必須實施單例 Promise 防抖與離線 short-circuit，防止開機併發風暴。

- **模組單例可測性與狀態隔離重置法則 (Module Throttle Singleton Reset Invariance)**: 凡在組件外部宣告之模組層級單例狀態（如 globalLastRefreshTimestamp），必須顯式導出 __reset...ForTesting() 介面，並於單元測試 beforeEach/afterEach 中強制調用，徹底杜絕跨測試狀態洩漏與 Flaky Tests。

- **雙重核驗型別化自癒架構 (Double-Checked Silent Self-Healing)**: 404 自癒嚴禁憑單次 HTTP 404 就清除快取。必須透過行程總清單二次核驗證實死透後，才在 300ms 內靜默導正至最新行程。
- **SWR 404 立即熔斷機制 (Zero-Retry 404 Guard)**: 在 onErrorRetry 中強制判定 error.status === 404 立即終止重試，消除冷啟動請求風暴。
- **型別化 HTTP 錯誤傳遞**: Fetcher 遇到 !r.ok 必須主動拋出標準 HttpError(status, detail)，防止 404 誤入合法快取。
- **本地快取雙清原則 (Dual-Storage Coherence)**: Zustand persist 與 legacy storage 自癒清理時，以 store action 為單一真實來源並同步清理 legacy 鍵。
- **暫時性目標參數脫敏 (Ephemeral Target Parameter Cleanup)**: 定位完成後立即以 window.history.replaceState 拔除 expense_id，達成單次消費即銷毀。
- **深層天數意圖優先原則**: 外部明確意圖 (Deep Link URL / Intent Store) > 內部預設落地值 (Day 1)，推播可直達 Day 0 封面卡片。
- **虛擬化清單篩選器穿透機制**: 長清單尋址時自動歸零前置篩選器，調用 virtuosoRef.current.scrollToIndex 尋址。
- **全域通知連動重新整理與標頭瘦身**: 徹底移除所有 ZenRenew 按鈕。通知鈴鐺展開時 2000ms 節流廣播 tabidachi-trigger-refresh；模組單例戳記必須匯出 __resetGlobalRefreshTimestampForTesting。
- **全域景點口袋庫 (Global POI Pocket & D1 Topology)**: 抽屜、全螢幕清單與口袋地圖結合 Cloudflare D1 微服務與 Next.js 代理，支援 SSRF 防護與跨應用互通。
- **記憶體動態類別收割與零註冊表解耦法則 (Dynamic In-Memory Category Harvesting)**: 自訂分類嚴禁在後端建立 category 表與 CRUD 端點。類別自包含於 POI 的 custom:<emoji>:<name>:<colorHex> 字串中；UI 篩選器透過純函數 extractCategoriesFromPois 在記憶體中動態收割並依據 name 複合主鍵收斂，實現零伺服器負擔、離線天生相容與無 POI 時自動消退。

## 🛡️ 踩坑記錄 (Failed Paths)
- **Next.js 16 'use cache' 省略 stale/expire 負快取、2500ms 短於冷啟、unified@11 非 tuple 與 !lat||!lng 誤殺 0 度陷阱 (FP-218)**: Next.js 16 'use cache' 省略 stale/expire 會繼承 INFINITE_CACHE 或預設 300s stale 讓 404 長留負快取；AbortSignal.timeout(2500) 短於 Cloud Run 3-5s 冷啟動必設 8000ms；unified@11 remark plugin 未以 [plugin, options] 標準 tuple 傳入會靜默產出 0 顆引用膠囊；weather-api.ts 以 !lat || !lng 檢核座標會誤殺格林威治 lng=0 與基多 lat=0。

- **useTripRealtime.ts ABA 監聽器雙派發／飛行中 detach() 殭屍佇列復活與單測直連外網 CDN 抖動陷阱 (FP-217)**: useTripRealtime.ts setSubscribed() 未驗證通道身分與單調 epoch 會於晚到回呼洩漏 statusMap、於同實例通道重用（ABA）觸發 channel.on('broadcast') 雙重派發、並讓飛行中失敗之 broadcast() 在 detach() 後回落 queueMap 復活殭屍佇列；另 trip-days-and-picker.test.tsx 漏 mock @/lib/currency 會讓 Vitest 直連 cdn.jsdelivr.net 引發外網逾時抖動。

- **React 子早於父 Effect 語系競態、靜態路徑軟導航失靈與原型鍵名 constructor 繞過陷阱 (FP-206)**: 子元件 useEffect 早於父 Provider 執行導致 PartnerVenueView 在 PartnerLanguageContext 解析 ?lang=en 前搶發 page_view（100% 誤報 zh），且 TripProvider 在 LanguageProvider 採用 ?lang=en 前讀舊 app_language（對外國客噴中文 Toast）——必以 isLanguageResolved 與同步檢查 pending.lang/URL ?lang= 根治；TripProvider 靜態讀 window.location.pathname 會於軟導航回 / 時失效（必用 usePathname 觀察者）；正則 ^[a-z0-9-]{1,32}$ 會放行 constructor/tostring 命中原型屬性（必採 Object.prototype.hasOwnProperty）。

- **僅封 checklist/tip 漏抓 info:update 機票 PNR 與雙處 author_id 公開廣播外洩及靜態區塊測試耦合陷阱 (FP-198)**: 初版待辦僅列 checklist:update/tip:update，實碼複查才揭露 info-view.tsx 裸送整包 flight_info（PNR/座位/航廈）與 hotel_info、PolaroidCapsuleModal 與 itinerary-view capsule:unveil 雙雙裸送 author_id UUID、另有 3 元件送封面 URL/標題（全站 29 處廣播中 13 處須源頭清理）；另 daily-dashboard-cards.test.tsx 以 fs.readFileSync 切塊斷言 itinerary-view.tsx 先 await updateDayData 後 broadcastTripEvent，重構不得抽離該區塊。

- **holidayStore L2 命中洩漏 Singleflight、SWR 快取換行程 1 幀殘影與空 {} 遮蔽陷阱 (FP-195)**: ensureHolidays() 於 L2 IDB 命中提前 return 略過內層 finally 清除 inFlightRequests，致 TTL 到期後永久回傳舊 Promise；typeof indexedDB 放 try/catch 外在受限 iframe 同步拋 SecurityError；SWR 同步回傳快取行程時 dailyLocs 滯後 1 幀清空會閃現他國假日；dailyLocsOverride ?? trip.daily_locations 會被空 {} 遮蔽。

- **聊天一次摘要缺 coveredCount 挖空中段記憶、後端 200 字腰斬舊摘要與詳情頁 CreateTripModal 缺席事件蒸發陷阱 (FP-187)**: 舊版聊天記憶聊滿 21 句壓縮第 0-10 句後永不更新也不記書籤，超過 25 句硬接最後 10 句時直接挖空第 11-16 句蒸發剛推薦景點；後端摘要端點原把每條歷史硬截 200 字致二輪滾動腰斬舊小抄；行程詳情頁未掛載 CreateTripModal 導致點擊「立即匯入行程」自訂事件石沉大海，必改採 sessionStorage 單次交接。

- **AppShell 2,000ms 預熱撞破 SWR dedupingInterval: 2000、無條件 mutate() 繞過去重與模擬 iOS Object.defineProperty 踩雷陷阱 (FP-183)**: AppShell 2000ms 預熱加 chunk 載入精準踩破 2000ms 去重窗，且 hooks.ts 顯式 mutate() 繞過去重致 iOS 冷啟動重複抓行程 2-4x；於 Chrome DevTools 模擬無 requestIdleCallback 之 iOS Safari 時不可用 Object.defineProperty(window, 'requestIdleCallback', { value: undefined })（使 'requestIdleCallback' in window 仍為 true 拋 TypeError），必用 delete window.requestIdleCallback。

- **activeTrip?.total_days 恆為 undefined 回退 7、單測自造欄位盲區、月曆無日期變 Day 25 與樂觀縮短反彈陷阱 (FP-174)**: GET /api/trips 缺 total_days 加單測 mock 捏造 total_days: 3 掩蓋全站 1-6 天顯示 7 天缺陷；DateTimePickers 硬鎖 Math.max(..., 5) 且無 start_date 時點擊 25 號直傳 onChangeDay(25)；有明確起迄日時將 daily_locations 計入天數會破壞 itinerary-view.tsx 0ms 樂觀縮短；Postgres 空白時間戳未經 normalizeDateYmd 會在 ExpenseDialog 產生畸形重複選項。

- **裸子字串機場劫持、國家壓蓋城市與無邊界去雜訊截殘陷阱 (FP-165)**: airport-mapping.ts 雙向 includes 導致 Shinjuku/Tsukiji/Bukchon/Fukuoka 誤配 'uk'->LHR、'US' 反配 'brussels'->BRU；不分大小寫 'us' 劫持英文代詞 'Help us plan...'；國家與城市混表純按長度排序讓 '義大利羅馬5日遊' 匹配 '義大利' 丟失羅馬 cityId=343；無邊界剝除 CJK 雜訊前綴會把 '蜜月灣 2日遊' 截殘為 '灣'。

- **前端 'undefined' 字串穿透路由、SSE 缺 EOF flush/reader.cancel 與 Tailwind v4 動態類別消失陷阱 (FP-141)**: JS 中 'undefined' 為 truthy，前端缺 isValidUuid(id) 致 2 秒連打 16 筆 /api/trips/undefined/* 炸 500；chat-widget.tsx 誤讀不存在之 tripDetail.items?.length 致深度研究景點數恆為 0 並錯傳中文標題當 IATA；sse-parser.ts 缺 EOF flush 與中止 reader.cancel() 會漏末事件或洩漏連線；Tailwind v4 若未靜態完整寫出亮/暗色類別（如 border-sky-500/30 dark:border-sky-500/20）將遭編譯期裁除。

- **AI Schema 誤將非地圖網址歸入 link_url、website_link 未渲染於此地備忘錄與 sw.js 建置雜訊陷阱 (FP-134)**: AI 工具宣告將 link_url 描述為官網或相關連結導致 IG Reel 污染導航網址，使 TimelineCard 導航鈕誤開 IG；且「此地備忘錄 -> 相關連結」實際渲染欄位為 sub_items 而非未掛載於彈窗的 website_link，若僅改存 website_link 使用者將看不到連結，必同步寫入 sub_items（去重）。另推送前若 `frontend/public/sw.js` 僅變動 `gitRev` 短 SHA 雜訊則應還原（但凡實際修改 `sw.ts`/`sw-routing.ts` 或預快取資產檔名如 MapLibre 版號 Worker 時須重跑 `copy-maplibre-worker.mjs && build-sw.mjs` 並同步提交），且永遠嚴禁提交 `sw.js.map` 與根目錄 `*.log` 以通過 Root Hygiene Gate。

- **暱稱清洗僅折疊 ASCII 空白、截斷後漏檢 null、撕裂 Emoji Grapheme、二次 updateProfile 反覆蓋與 ProfileView 競態陷阱 (FP-127)**: 前後端暱稱清洗若僅壓縮 ASCII 空格 ( {2,}) 會漏放全形空白/NBSP ('New\u3000Traveler')，未在 64 碼點截斷後重驗佔位名會讓 'null'+'e'+'\u0301'*61 截成 'null'，未剝除零寬/Bidi 碼點會放行隱形字串，原始切片會撕裂 ZWJ Emoji 與國旗對；若僅在 POST /api/auth/session 清洗而 LandingPage.handleLogin 與 ProfileView.handleSaveProfile 裸用 .trim()，20ms 後即以未清洗字串透過 localStorage 與 usersApi.updateProfile 反覆蓋 DB 並放行 '\u200b'/'null'/'undefined'，須抽離純模組 nickname-utils.ts 統一清洗；另 ProfileView 須以 isMountedRef/profileReqSeqRef/isEditingRef 與 user_uuid 核對封堵慢速舊回應覆蓋與跨帳號回滾競態。

- **SWR v2 dequal 參照穩定性導致失敗不回滾與 useEffect([..., isEditing]) 覆蓋離線編輯陷阱 (FP-120)**: 前端突變失敗 (401/409/500) 時伺服器資料未變，SWR v2 dequal 會保留同一份 activeTripData 物件參照，導致 useEffect([activeTripData]) 永不重跑，單靠 reloadTripDetail() 無法回滾樂觀狀態；寫入處理器必須快照前態並顯式回滾，同時將 200 成功後之 reloadTripDetail()/tripMutate() 加上 .catch(() => {}) 避免重抓抖動觸發假回滾。反之若將 isEditing/innerEditing 放入 useEffect 而未以 lastSyncedTripRef 追蹤 (tripId, activeTripData)，離線排隊存檔後退出編輯態時會被舊快取反寫覆蓋樂觀編輯。

- **僅護 Context 漏護 LandingPage 掛載期 Web Storage 導致受限環境整頁崩潰陷阱 (FP-105)**: 僅在 LanguageContext 補齊 localStorage try/catch 並只用 renderHook(() => useLanguage()) 測試會誤以為具備 Safari 隱私瀏覽／受限 iframe 防護；實測掛載 <LandingPage />（特別是 URL 含 ?trip= 時）會在掛載 useEffect 裸呼叫 sessionStorage.setItem / localStorage.getItem 處拋出未捕獲 DOMException('SecurityError') 導致整頁崩潰。Web Storage 防護必須於入口元件對稱落地並以整頁元件渲染驗證。

- **SSE 註解心跳行誤殺整段資料區塊與 Stream Mock 契約破壞陷阱 (FP-104)**: frontend/lib/api.ts 解析 SSE \n\n 區塊時，嚴禁只判斷 trimmed.startsWith(':') 就 continue 整段區塊（會把同區塊內的 event:/data: 一併吞掉），必須先以 line => !line.startsWith(':') 逐行剔除註解行。後端將核心端點重構為 call_extraction_stream 時，必須加入 _is_mocked 相容檢查，否則既有用例 mock 舊 call_extraction 將被靜默繞過。

- **Supabase RLS 靜默回空與 REST Broadcast 重複加 realtime: 前綴失聯陷阱 (FP-101, FP-102)**: 未跑 Supabase Auth 僅用 Publishable Key 時，RLS 綁定 auth.uid() 會使查詢靜默回傳 [] 且 postgres_changes 靜默丟棄事件；實作即時同步應全數改為不透明 Broadcast 訊號搭配認證後端 API 拉取。透過 Supabase Realtime REST API 發送廣播時，topic 嚴禁手動加上 'realtime:' 前綴（客戶端 SDK 已自動附加），否則雙邊主題永遠無法匹配。

- **fetchLatestRecoveryKey 遲到 401 盲刪剛刷新 Session JWT 之競態陷阱 (FP-097)**: 並發請求中若其他路徑已透過 ensureValidSession(true) 換發並寫入新 tabiji_session_token，較慢返回之背景 /api/auth/credential 401 回應在清除或搬移 TOKEN_KEY 前必須嚴格執行 Compare-And-Swap Check (if (localStorage.getItem(TOKEN_KEY) === token))，禁止無條件刪除已更新之最新憑證。

- **模組載入期自生未註冊 UUID 與提前寫入 user_nickname 引發 401 鎖死陷阱 (FP-095)**: tripStore.ts 嚴禁在模組 import 期生成本地 UUID 寫入 localStorage 並隨即呼叫 ensureValidSession()；LandingPage handleLogin 嚴禁在後端註冊完成前先行寫入 user_nickname 並必須過濾 'null'/'undefined' 字串。否則未入庫的孤兒 UUID 會使 isUserLoggedIn() 回傳 true，開機即吃 /api/auth/session 401 陷入無解的引繼碼重驗證死結。

- **過期 JWT 預先清除導致 90 天寬限期 PoP 驗證失效**: getCachedToken() 若在 ensureValidSession()、rotateAccountRecoveryKey() 或 fetchLatestRecoveryKey() 讀取前直接移除過期 tabiji_session_token，會導致後端 auth.py 90 天寬限期 PoP 驗證失敗。必須在清除前將語法有效的過期 JWT 備份至 tabiji_pop_token（僅於登出、重設或 visitor 401 時清除），且 profile-view handleClearCache() 必須完整保留 user_uuid、user_recovery_key、tabiji_session_token、tabiji_pop_token、user_nickname 與 user_avatar 六項鍵值。

- **子路由 layout 宣告 head 導致 React 19 與 Next.js 16 渲染層水合錯誤**: 在 Next.js App Router 架構下，只有根路由 app/layout.tsx 允許渲染 html, body, head。子路由（如 app/official/layout.tsx）若重複宣告 head，會觸發 In HTML, head cannot be a child of body 水合失敗。資源預載應透過 Image priority 或 route metadata 宣告。

- **Orphan Client UUID Inducing Reauth Modal Trap on Root Landing Page**: Symptom: First-time visitor opening root '/' was immediately confronted with an alarming '需要原地驗證最新引繼碼' modal with a 10s cooldown lock. Cause: Client-side generated UUID was persisted in localStorage without server registration, causing ensureValidSession to receive 401 and trigger triggerReauthPrompt. Lesson: Unauthenticated visitors must be strictly gated with isUserLoggedIn() and orphan UUIDs silently purged.

- **Deep-View Scoped Realtime Blindspot Trap**: Scoping realtime credential sync listeners inside specific subviews causes devices on other pages to miss critical rotation signals.

- **Realtime Broadcast Plaintext & State Poisoning Trap**: Broadcasting plaintext secrets over WebSocket channels leaks credentials and allows state poisoning. Always use opaque signals and authenticated pull.

- **React Async State Closure Stale Overwrite**: Calling save immediately after setState reads previous frame state. Pass override data directly into save handler.

- **SWR Tuple Key String Mutation Silent Failure**: Mutating a string key does not match SWR tuple keys. Use predicate matcher over cache keys.

- **Double Cache Clashing between Service Worker and SWR**: SW StaleWhileRevalidate overrides optimistic SWR updates with 7-day stale disk cache. Keep SW NetworkOnly for dynamic entities.

- **SWR 提早 Revalidate 引發資料庫非同步寫入競態與卡片回彈陷阱**: 當同伴重排卡片時，監聽端收到廣播後若立即呼叫 SWR mutate() 重新發起 GET 請求，後端 DB 若仍在執行批次 update，GET 拉取到的仍是舊的 sort_order，導致卡片剛排好又瞬間「彈回舊位置」。修復準則：即時重排必須走「記憶體鏡像先行」：廣播封包中夾帶最終的 orderedItemIds，監聽端直接在記憶體中執行本地陣列重排，待平靜期後再行背景靜默校驗。

- **協同廣播非陣列資料引發 React TypeError 白屏崩潰陷阱**: 當即時廣播頻道接收到格式異常或空物件之 tip:update 事件時，detail.data.map(...) 拋出 TypeError: detail.data.map is not a function，摧毀整棵 React 元件樹引發白屏。修復準則：任何自外部長連線（WebSocket/WebRTC/CustomEvent）接收的動態資料，在餵入 React 狀態或呼叫陣列方法前，一律強制實施 Array.isArray(data) 邊界斷言。

- **前端 401 自動重試引發 Request Body 耗盡與無限遞迴陷阱**: 在全域 Fetch 攔截器中若未檢測 input.bodyUsed，重放已消費之 Request 會拋出 TypeError: Cannot construct a Request with a Request object that has already been used；若 401 來自驗證端點本身，未設 _isRetry 標記會造成換票死循環。修復準則：401 重試必須具備雙重前置防禦：(1) _isRetry: true 單次限制標記；(2) input instanceof Request && input.bodyUsed 檢查，排除認證端點本身。

- **Vitest 模組載入期 Fetch 綁定穿透 Mock 陷阱**: 在 api.ts 頂層以 const _rawFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch; 儲存引用，導致 Vitest 測試套件的 global.fetch = mockFetch 完全失效，Node 拋出 ERR_INVALID_URL。修復準則：代理函式必須在執行調用當下動態獲取 activeFetch，嚴禁在模組 import 期凍結全域參照。

- **FP-004 (SWR 快取鍵錯位)**: 使用 new Date().toISOString() 在 UTC+8 深夜產生前一天日期。所有日期快取鍵一律採用 new Date().toLocaleDateString('en-CA')。
- **FP-005 (非同步狀態機解耦)**: Open-Meteo 等長耗時請求嚴禁寫入組件局部 state，必須由獨立模組寫入 Zustand store 並以 in-flight Promise 池去重。
- **FP-006 (骨架屏死鎖)**: 依賴遠端資料的骨架屏必須內建 4 秒硬逾時定時器，連線中斷自動退回暫無資料並支援手動重試。
- **FP-048 (React Compiler Purity)**: 在組件本體呼叫 Date.now() 觸發 react-hooks/purity 報警。時間相依的副作用抽成模組層級純函式。
