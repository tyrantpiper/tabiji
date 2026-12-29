/**
 * 共用常量定義
 * 從 itinerary-view.tsx 和 info-view.tsx 抽取的共用數據
 */
import type { DataDrivenPropertyValueSpecification } from "@maplibre/maplibre-gl-style-spec"

/**
 * 國家與地區對照表
 * 用於地點搜尋的國家/地區下拉選單
 */
export const COUNTRY_REGIONS: { [key: string]: string[] } = {
    "Japan": ["Tokyo 東京", "Osaka 大阪", "Kyoto 京都", "Hokkaido 北海道", "Okinawa 沖繩", "Fukuoka 福岡", "Nagoya 名古屋", "Yokohama 橫濱", "Nara 奈良", "Hiroshima 廣島"],
    "Taiwan": ["Taipei 台北", "Kaohsiung 高雄", "Taichung 台中", "Tainan 台南", "Hualien 花蓮", "Yilan 宜蘭", "Taitung 台東"],
    "South Korea": ["Seoul 首爾", "Busan 釜山", "Jeju 濟州島", "Incheon 仁川", "Daegu 大邱"],
    "Thailand": ["Bangkok 曼谷", "Chiang Mai 清邁", "Phuket 普吉島", "Pattaya 芭達雅"],
    "Vietnam": ["Ho Chi Minh City 胡志明市", "Hanoi 河內", "Da Nang 峴港", "Hoi An 會安"],
    "Hong Kong": ["Central 中環", "Tsim Sha Tsui 尖沙咀", "Mong Kok 旺角", "Causeway Bay 銅鑼灣"],
    "Singapore": ["Marina Bay 濱海灣", "Sentosa 聖淘沙", "Chinatown 牛車水", "Orchard 烏節路"],
    "USA": ["New York 紐約", "Los Angeles 洛杉磯", "San Francisco 舊金山", "Las Vegas 拉斯維加斯", "Chicago 芝加哥"],
    "UK": ["London 倫敦", "Edinburgh 愛丁堡", "Manchester 曼徹斯特", "Oxford 牛津"],
    "France": ["Paris 巴黎", "Nice 尼斯", "Lyon 里昂", "Marseille 馬賽"],
    "Italy": ["Rome 羅馬", "Milan 米蘭", "Venice 威尼斯", "Florence 佛羅倫斯"],
}

/**
 * 地圖樣式配置 (Terra-Cognita 架構)
 * 可透過環境變數覆寫實現解耦
 */
export const MAP_STYLES = {
    // OpenFreeMap 向量底圖 (免費、無限制、無 API Key)
    VECTOR: process.env.NEXT_PUBLIC_MAP_STYLE_VECTOR || "https://tiles.openfreemap.org/styles/liberty",

    // OpenFreeMap 高對比暗夜向量底圖 (Tabiji Partner / 夜間散步空間引擎)
    FIORD: process.env.NEXT_PUBLIC_MAP_STYLE_FIORD || "https://tiles.openfreemap.org/styles/fiord",

    // Esri 衛星影像 (免費，需標註來源)
    // Legacy Raster Tile: 不需要 Token，但僅地圖磚
    SATELLITE: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",

    // Esri modern Basemap Styles API v2 (需要 ArcGIS API Token)
    // Monthly 2M requests free: https://location.arcgis.com/
    SATELLITE_V2: (token: string) => `https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery?token=${token}`,

    // 3D 建築設定 (Apple Maps 柔光清透風 + 牆角 AO + 微圓角)
    BUILDING_3D: {
        LAYER_ID: "building-3d",
        MIN_ZOOM: 14,                  // zoom >= 14 平滑長高 (PLOD)
        MAX_HEIGHT: 200,               // 保留向後相容高度常數 (米)
        OPACITY: 0.85,
        COLOR: "#e6e4df",
        AO_WALL_INTENSITY: 0.38,
        AO_WALL_RADIUS: 4,
        ROUNDED_CORNER_DISTANCE: 1,
    },

    // ⛰️ 俯視多向山脈立體陰影設定（與 3D 地形分離獨立 source 並鎖定 source maxzoom: 12，同時消除 MapLibre 共源警告並根絕 z12.5..12.99 roundZoom 誤觸 z13 404）
    HILLSHADE: {
        SOURCE_ID: "mapterhorn-hillshade",
        SOURCE_MAX_ZOOM: 12,
        LAYER_ID: "terrain-hillshade",
        MIN_ZOOM: 5,
        MAX_ZOOM: 13,
        FADE_OUT_ZOOM: 12.9,
        ILLUMINATION_DIRECTIONS: [270, 315, 0, 45] as [number, number, number, number],
        ILLUMINATION_ALTITUDES: [30, 30, 30, 30] as [number, number, number, number],
        SHADOW_COLOR: "#6b7c93",
        HIGHLIGHT_COLOR: "#ffffff",
    },

    // ☀️ Apple Maps 柔光清透風環境與方向光 SSOT
    LIGHT: {
        anchor: "viewport" as const,
        color: "#fff8ef",
        intensity: 0.42,
        position: [1.15, 210, 35] as [number, number, number],
        "ambient-color": "#dfe8f5",
        "ambient-intensity": 0.52,
    },

    // 🌤️ 傾斜 3D 與地球儀遠景天空霧氣 SSOT
    SKY: {
        "sky-color": "#7db9f0",
        "sky-horizon-blend": 0.55,
        "horizon-color": "#e8f1fb",
        "horizon-fog-blend": 0.65,
        "fog-color": "#eef4fa",
        "fog-ground-blend": 0.55,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.85, 5, 0.65, 7, 0.15] as [
            "interpolate",
            ["linear"],
            ["zoom"],
            number,
            number,
            number,
            number,
            number,
            number,
        ],
    },

    // 衛星模式下需隱藏的圖層 (背景類)
    LAYERS_HIDE_ON_SATELLITE: [
        "background",
        "land",
        "landcover",
        "landuse",
        "water",
        "waterway",
    ],

    // 衛星模式下需調整透明度的圖層 (道路類)
    LAYERS_TRANSPARENT_ON_SATELLITE: [
        "road",
        "bridge",
        "tunnel",
    ],

    // 衛星模式道路透明度
    ROAD_OPACITY_ON_SATELLITE: 0.7,

    // 🏔️ 3D 地形高程設定 (Mapterhorn Free Global DEM)
    TERRAIN_3D: {
        SOURCE_ID: "mapterhorn-terrain",
        URL: "https://tiles.mapterhorn.com/tilejson.json",
        TILE_SIZE: 512,
        EXAGGERATION: 1.2,
        PITCH_TRIGGER_THRESHOLD: 30, // 傾斜大於 30 度自動拉起高程
        PITCH_RELEASE_THRESHOLD: 15, // 回正小於 15 度卸載地形以維護 FPS
    },
}

/**
 * 地圖雙語在地化配置
 * 支援繁體中文與英文動態切換，並保留舊版鍵名向後相容
 */
const ZH_LABEL_EXPRESSION = [
    'coalesce',
    ['get', 'name:zh-Hant'],  // 1. 繁體中文
    ['get', 'name:zh'],        // 2. 簡體中文
    ['get', 'name'],           // 3. 當地原名（修正京都／大阪／東京被 name:latin 劫持）
    ['get', 'name:en'],        // 4. 英文兜底（救回無 name 僅有英文標籤的 POI）
    ['get', 'name:latin'],     // 5. 拉丁字母兜底
] as DataDrivenPropertyValueSpecification<string>

const EN_LABEL_EXPRESSION = [
    'coalesce',
    ['get', 'name:en'],        // 1. 英文
    ['get', 'name:ja-Latn'],   // 2. 日文羅馬拼音
    ['get', 'name:ko-Latn'],   // 3. 韓文羅馬拼音
    ['get', 'name:latin'],     // 4. 拉丁字母
    ['get', 'name'],           // 5. 當地原名（最終回退）
] as DataDrivenPropertyValueSpecification<string>

const ZH_NAME_KEYS = ['name:zh-Hant', 'name:zh', 'name', 'name:en', 'name:latin'] as const
const EN_NAME_KEYS = ['name:en', 'name:ja-Latn', 'name:ko-Latn', 'name:latin', 'name'] as const

export const MAP_LOCALIZATION = {
    ZH_LABEL_EXPRESSION,
    EN_LABEL_EXPRESSION,
    ZH_NAME_KEYS,
    EN_NAME_KEYS,
    // 向後相容別名
    CHINESE_LABEL_EXPRESSION: ZH_LABEL_EXPRESSION,
    CHINESE_NAME_KEYS: ZH_NAME_KEYS,
}

/**
 * Mapillary 街景配置
 * Token 為 Client Token (MLY|...)，可安全暴露在前端
 * 使用 getter 避免 template literal + as const 的型別推導問題
 */
export const MAPILLARY = {
    TOKEN: process.env.NEXT_PUBLIC_MAPILLARY_TOKEN || '',

    API_BASE: 'https://graph.mapillary.com',

    // ⚠️ Vector Tiles 必須帶 access_token，否則 HTTP 401
    get TILES_URL(): string {
        return `https://tiles.mapillary.com/maps/vtp/mly1_public/2/{z}/{x}/{y}?access_token=${this.TOKEN}`
    },

    // 圖層可見性門檻
    COVERAGE_MIN_ZOOM: 6,
    COVERAGE_MAX_ZOOM: 14,
    IMAGE_POINT_MIN_ZOOM: 14,

    // 影像搜尋參數
    SEARCH_RADIUS: 50,         // 搜尋半徑 (公尺)
    SEARCH_LIMIT: 1,           // 預設搜尋數量
    THUMB_SIZE: 'thumb_1024_url' as const,

    // 快取與併發控制
    CACHE_TTL_DAYS: 30,
    MAX_CONCURRENT: 3,
} as const
