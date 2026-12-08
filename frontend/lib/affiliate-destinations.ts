// 📍 frontend/lib/affiliate-destinations.ts
// Pure TypeScript static geographic registry for affiliate deep links.
// Zero Next.js / React dependency, zero hardcoded credentials (SDK-extractable).

/**
 * Chrome-verified Trip.com numeric cityId registry (25 cities).
 * Every ID was verified in real Chrome against tw.trip.com/hotels/list?city={id}&locale=zh-TW&curr=TWD
 * confirming accurate destination rendering and >0 active listings.
 *
 * NOTE: Exact city names only — province/region names (e.g. Hokkaido) are intentionally omitted
 * so trips like "北海道 函館" safely fall back to Trip.com's hotel search home instead of landing on Sapporo.
 * Exception: Okinawa main island maps to Naha (92573, 452 listings) because prefecture ID 11059 renders 0 listings.
 */
export const TRIP_VERIFIED_CITY_IDS: Record<string, number> = {
  // Japan (7)
  '東京': 228, 'tokyo': 228,
  '大阪': 219, 'osaka': 219,
  '京都': 734, 'kyoto': 734,
  '沖繩': 92573, '那霸': 92573, 'okinawa': 92573, 'naha': 92573,
  '札幌': 641, 'sapporo': 641,
  '福岡': 248, 'fukuoka': 248,
  '名古屋': 360, 'nagoya': 360,
  // South Korea (3)
  '首爾': 274, 'seoul': 274,
  '釜山': 253, 'busan': 253,
  '濟州': 737, '濟州島': 737, 'jeju': 737,
  // Southeast Asia & Hong Kong (6)
  '曼谷': 359, 'bangkok': 359,
  '清邁': 623, 'chiang mai': 623,
  '新加坡': 73, 'singapore': 73,
  '香港': 58, 'hong kong': 58,
  '峴港': 1356, 'da nang': 1356, 'danang': 1356,
  '河內': 286, 'hanoi': 286,
  // Europe (7)
  '巴黎': 192, 'paris': 192,
  '倫敦': 338, 'london': 338,
  '羅馬': 343, 'rome': 343,
  '米蘭': 361, 'milan': 361,
  '威尼斯': 688, 'venice': 688,
  '佛羅倫斯': 687, 'florence': 687,
  '蘇黎世': 434, 'zurich': 434,
  // Americas (2)
  '紐約': 633, 'new york': 633,
  '洛杉磯': 347, 'los angeles': 347,
}

/**
 * Live-verified Airalo 25-country eSIM slug map (25/25 confirmed HTTP 200 OK).
 * Bare /{iso2} paths return 404 or wrong-language homepages — always resolve via this table.
 */
export const AIRALO_COUNTRY_SLUG_MAP: Record<string, string> = {
  JP: 'japan-esim',
  KR: 'south-korea-esim',
  TH: 'thailand-esim',
  VN: 'vietnam-esim',
  HK: 'hong-kong-esim',
  SG: 'singapore-esim',
  TW: 'taiwan-esim',
  US: 'united-states-esim',
  GB: 'united-kingdom-esim',
  FR: 'france-esim',
  IT: 'italy-esim',
  AU: 'australia-esim',
  MY: 'malaysia-esim',
  PH: 'philippines-esim',
  ID: 'indonesia-esim',
  CH: 'switzerland-esim',
  DE: 'germany-esim',
  ES: 'spain-esim',
  NL: 'netherlands-esim',
  AT: 'austria-esim',
  CZ: 'czech-republic-esim',
  CA: 'canada-esim',
  NZ: 'new-zealand-esim',
  AE: 'united-arab-emirates-esim',
  MO: 'macao-esim',
}

/**
 * Verified Yesim full-country slug map (HTTP 200 OK only — never concatenate raw ISO-2 codes).
 */
export const YESIM_COUNTRY_SLUG_MAP: Record<string, string> = {
  JP: 'japan',
  KR: 'south-korea',
  TH: 'thailand',
  VN: 'vietnam',
  HK: 'hong-kong',
  SG: 'singapore',
  TW: 'taiwan',
  US: 'united-states',
  GB: 'united-kingdom',
  FR: 'france',
  IT: 'italy',
  CH: 'switzerland',
  DE: 'germany',
  ES: 'spain',
  AU: 'australia',
}

/**
 * Country display names for localized keyword queries (e.g. Trip.com eSIM search).
 */
export const COUNTRY_DISPLAY_NAMES: Record<string, { zh: string; en: string }> = {
  JP: { zh: '日本', en: 'Japan' },
  KR: { zh: '韓國', en: 'South Korea' },
  TH: { zh: '泰國', en: 'Thailand' },
  VN: { zh: '越南', en: 'Vietnam' },
  HK: { zh: '香港', en: 'Hong Kong' },
  MO: { zh: '澳門', en: 'Macau' },
  SG: { zh: '新加坡', en: 'Singapore' },
  TW: { zh: '台灣', en: 'Taiwan' },
  US: { zh: '美國', en: 'United States' },
  CA: { zh: '加拿大', en: 'Canada' },
  GB: { zh: '英國', en: 'United Kingdom' },
  FR: { zh: '法國', en: 'France' },
  IT: { zh: '義大利', en: 'Italy' },
  CH: { zh: '瑞士', en: 'Switzerland' },
  DE: { zh: '德國', en: 'Germany' },
  ES: { zh: '西班牙', en: 'Spain' },
  NL: { zh: '荷蘭', en: 'Netherlands' },
  AT: { zh: '奧地利', en: 'Austria' },
  CZ: { zh: '捷克', en: 'Czech Republic' },
  AU: { zh: '澳洲', en: 'Australia' },
  NZ: { zh: '紐西蘭', en: 'New Zealand' },
  MY: { zh: '馬來西亞', en: 'Malaysia' },
  PH: { zh: '菲律賓', en: 'Philippines' },
  ID: { zh: '印尼', en: 'Indonesia' },
  AE: { zh: '杜拜', en: 'UAE' },
}

/**
 * IATA airport code → Trip.com `showfarefirst` city code mapping.
 * Trip.com flights uses metropolitan city codes (e.g. NRT/HND → tyo, KIX → osa, ICN/GMP → sel).
 */
export const AIRPORT_TO_TRIP_CITY_CODE: Record<string, string> = {
  // Taiwan
  TPE: 'tpe', TSA: 'tpe', KHH: 'khh', RMQ: 'rmq',
  // Japan
  NRT: 'tyo', HND: 'tyo', TYO: 'tyo',
  KIX: 'osa', ITM: 'osa', UKB: 'osa', OSA: 'osa',
  CTS: 'spk', SPK: 'spk',
  FUK: 'fuk', OKA: 'oka', NGO: 'ngo', HIJ: 'hij', SDJ: 'sdj', KMJ: 'kmj', KOJ: 'koj', TAK: 'tak',
  // Korea
  ICN: 'sel', GMP: 'sel', SEL: 'sel',
  PUS: 'pus', CJU: 'cju', TAE: 'tae',
  // SEA & Greater China
  BKK: 'bkk', DMK: 'bkk', CNX: 'cnx', HKT: 'hkt',
  SIN: 'sin', HKG: 'hkg', MFM: 'mfm',
  SGN: 'sgn', HAN: 'han', DAD: 'dad', PQC: 'pqc',
  KUL: 'kul', PEN: 'pen', BKI: 'bki',
  DPS: 'dps', CGK: 'jkt', MNL: 'mnl', CEB: 'ceb',
  PVG: 'sha', SHA: 'sha', PEK: 'bjs', PKX: 'bjs', CAN: 'can', SZX: 'szx',
  // Europe
  CDG: 'par', ORY: 'par', PAR: 'par', NCE: 'nce',
  LHR: 'lon', LGW: 'lon', STN: 'lon', LON: 'lon', EDI: 'edi', MAN: 'man',
  FCO: 'rom', CIA: 'rom', ROM: 'rom',
  MXP: 'mil', LIN: 'mil', BGY: 'mil', MIL: 'mil',
  VCE: 'vce', FLR: 'flr', NAP: 'nap', BLQ: 'blq',
  ZRH: 'zrh', GVA: 'gva',
  FRA: 'fra', MUC: 'muc', BER: 'ber',
  MAD: 'mad', BCN: 'bcn',
  AMS: 'ams', BRU: 'bru', VIE: 'vie', PRG: 'prg', BUD: 'bud', LIS: 'lis', ATH: 'ath',
  // Americas & Oceania & Middle East
  JFK: 'nyc', EWR: 'nyc', LGA: 'nyc', NYC: 'nyc',
  LAX: 'lax', SFO: 'sfo', SEA: 'sea', LAS: 'las', ORD: 'chi', HNL: 'hnl',
  YVR: 'yvr', YYZ: 'yto',
  SYD: 'syd', MEL: 'mel', BNE: 'bne', AKL: 'akl', CHC: 'chc',
  DXB: 'dxb', AUH: 'auh', DOH: 'doh', IST: 'ist',
}

/**
 * Reverse airport IATA → canonical destination display name (for Layer 3 flight fallback inference).
 */
export const AIRPORT_TO_DESTINATION_NAME: Record<string, { zh: string; en: string; countryCode: string }> = {
  NRT: { zh: '東京', en: 'Tokyo', countryCode: 'JP' },
  HND: { zh: '東京', en: 'Tokyo', countryCode: 'JP' },
  TYO: { zh: '東京', en: 'Tokyo', countryCode: 'JP' },
  KIX: { zh: '大阪', en: 'Osaka', countryCode: 'JP' },
  ITM: { zh: '大阪', en: 'Osaka', countryCode: 'JP' },
  CTS: { zh: '札幌', en: 'Sapporo', countryCode: 'JP' },
  FUK: { zh: '福岡', en: 'Fukuoka', countryCode: 'JP' },
  OKA: { zh: '沖繩', en: 'Okinawa', countryCode: 'JP' },
  NGO: { zh: '名古屋', en: 'Nagoya', countryCode: 'JP' },
  ICN: { zh: '首爾', en: 'Seoul', countryCode: 'KR' },
  GMP: { zh: '首爾', en: 'Seoul', countryCode: 'KR' },
  PUS: { zh: '釜山', en: 'Busan', countryCode: 'KR' },
  CJU: { zh: '濟州', en: 'Jeju', countryCode: 'KR' },
  BKK: { zh: '曼谷', en: 'Bangkok', countryCode: 'TH' },
  DMK: { zh: '曼谷', en: 'Bangkok', countryCode: 'TH' },
  CNX: { zh: '清邁', en: 'Chiang Mai', countryCode: 'TH' },
  HKT: { zh: '普吉', en: 'Phuket', countryCode: 'TH' },
  SIN: { zh: '新加坡', en: 'Singapore', countryCode: 'SG' },
  HKG: { zh: '香港', en: 'Hong Kong', countryCode: 'HK' },
  MFM: { zh: '澳門', en: 'Macau', countryCode: 'MO' },
  SGN: { zh: '胡志明', en: 'Ho Chi Minh', countryCode: 'VN' },
  HAN: { zh: '河內', en: 'Hanoi', countryCode: 'VN' },
  DAD: { zh: '峴港', en: 'Da Nang', countryCode: 'VN' },
  KUL: { zh: '吉隆坡', en: 'Kuala Lumpur', countryCode: 'MY' },
  DPS: { zh: '峇里島', en: 'Bali', countryCode: 'ID' },
  MNL: { zh: '馬尼拉', en: 'Manila', countryCode: 'PH' },
  CDG: { zh: '巴黎', en: 'Paris', countryCode: 'FR' },
  ORY: { zh: '巴黎', en: 'Paris', countryCode: 'FR' },
  LHR: { zh: '倫敦', en: 'London', countryCode: 'GB' },
  LGW: { zh: '倫敦', en: 'London', countryCode: 'GB' },
  FCO: { zh: '羅馬', en: 'Rome', countryCode: 'IT' },
  MXP: { zh: '米蘭', en: 'Milan', countryCode: 'IT' },
  VCE: { zh: '威尼斯', en: 'Venice', countryCode: 'IT' },
  FLR: { zh: '佛羅倫斯', en: 'Florence', countryCode: 'IT' },
  ZRH: { zh: '蘇黎世', en: 'Zurich', countryCode: 'CH' },
  FRA: { zh: '法蘭克福', en: 'Frankfurt', countryCode: 'DE' },
  MUC: { zh: '慕尼黑', en: 'Munich', countryCode: 'DE' },
  MAD: { zh: '馬德里', en: 'Madrid', countryCode: 'ES' },
  BCN: { zh: '巴塞隆納', en: 'Barcelona', countryCode: 'ES' },
  AMS: { zh: '阿姆斯特丹', en: 'Amsterdam', countryCode: 'NL' },
  VIE: { zh: '維也納', en: 'Vienna', countryCode: 'AT' },
  PRG: { zh: '布拉格', en: 'Prague', countryCode: 'CZ' },
  JFK: { zh: '紐約', en: 'New York', countryCode: 'US' },
  EWR: { zh: '紐約', en: 'New York', countryCode: 'US' },
  LAX: { zh: '洛杉磯', en: 'Los Angeles', countryCode: 'US' },
  SFO: { zh: '舊金山', en: 'San Francisco', countryCode: 'US' },
  YVR: { zh: '溫哥華', en: 'Vancouver', countryCode: 'CA' },
  YYZ: { zh: '多倫多', en: 'Toronto', countryCode: 'CA' },
  SYD: { zh: '雪梨', en: 'Sydney', countryCode: 'AU' },
  MEL: { zh: '墨爾本', en: 'Melbourne', countryCode: 'AU' },
  AKL: { zh: '奧克蘭', en: 'Auckland', countryCode: 'NZ' },
  DXB: { zh: '杜拜', en: 'Dubai', countryCode: 'AE' },
}

/**
 * Comprehensive 40+ country / major destination → ISO 3166-1 alpha-2 country code dictionary.
 * All ASCII keys MUST be matched using `matchesDestinationKey` (word-bounded) to prevent
 * substring hijacks like "Shinjuku" / "Ikebukuro" / "Tsukiji" / "Bukchon" matching "uk".
 */
export const DESTINATION_COUNTRY_MAP: Record<string, string> = {
  // Japan
  '東京': 'JP', 'tokyo': 'JP', '大阪': 'JP', 'osaka': 'JP',
  '京都': 'JP', 'kyoto': 'JP', '北海道': 'JP', 'hokkaido': 'JP',
  '札幌': 'JP', 'sapporo': 'JP', '函館': 'JP', 'hakodate': 'JP', '小樽': 'JP', 'otaru': 'JP',
  '神戶': 'JP', 'kobe': 'JP', '箱根': 'JP', 'hakone': 'JP',
  '河口湖': 'JP', 'kawaguchiko': 'JP', '輕井澤': 'JP', 'karuizawa': 'JP',
  '沖繩': 'JP', 'okinawa': 'JP', '那霸': 'JP', 'naha': 'JP',
  '福岡': 'JP', 'fukuoka': 'JP', '名古屋': 'JP', 'nagoya': 'JP',
  '奈良': 'JP', 'nara': 'JP', '廣島': 'JP', 'hiroshima': 'JP',
  '仙台': 'JP', 'sendai': 'JP', '金澤': 'JP', 'kanazawa': 'JP', '熊本': 'JP', 'kumamoto': 'JP',
  'japan': 'JP', '日本': 'JP',
  // South Korea
  '首爾': 'KR', 'seoul': 'KR', '釜山': 'KR', 'busan': 'KR',
  '濟州': 'KR', '濟州島': 'KR', 'jeju': 'KR', '仁川': 'KR', 'incheon': 'KR',
  '大邱': 'KR', 'daegu': 'KR', '慶州': 'KR', 'gyeongju': 'KR',
  'south korea': 'KR', 'korea': 'KR', '韓國': 'KR', '南韓': 'KR',
  // Thailand
  '曼谷': 'TH', 'bangkok': 'TH', '清邁': 'TH', 'chiang mai': 'TH',
  '普吉': 'TH', '普吉島': 'TH', 'phuket': 'TH', '芭達雅': 'TH', 'pattaya': 'TH',
  'thailand': 'TH', '泰國': 'TH',
  // Vietnam
  '河內': 'VN', 'hanoi': 'VN', '胡志明': 'VN', '胡志明市': 'VN', 'ho chi minh': 'VN',
  '峴港': 'VN', 'da nang': 'VN', 'danang': 'VN', '富國島': 'VN', 'phu quoc': 'VN',
  '會安': 'VN', 'hoi an': 'VN', 'vietnam': 'VN', '越南': 'VN',
  // Hong Kong & Macau
  '香港': 'HK', 'hong kong': 'HK',
  '澳門': 'MO', 'macau': 'MO', 'macao': 'MO',
  // Singapore
  '新加坡': 'SG', 'singapore': 'SG',
  // Taiwan
  '台北': 'TW', 'taipei': 'TW', '高雄': 'TW', 'kaohsiung': 'TW',
  '台中': 'TW', 'taichung': 'TW', '台南': 'TW', 'tainan': 'TW',
  '花蓮': 'TW', 'hualien': 'TW', '台東': 'TW', 'taitung': 'TW',
  '墾丁': 'TW', 'kenting': 'TW', '宜蘭': 'TW', 'yilan': 'TW',
  'taiwan': 'TW', '台灣': 'TW', '臺灣': 'TW',
  // Malaysia, Philippines, Indonesia, Cambodia, India
  '吉隆坡': 'MY', 'kuala lumpur': 'MY', '檳城': 'MY', 'penang': 'MY', '沙巴': 'MY', 'sabah': 'MY',
  'malaysia': 'MY', '馬來西亞': 'MY',
  '馬尼拉': 'PH', 'manila': 'PH', '長灘島': 'PH', 'boracay': 'PH', '宿霧': 'PH', 'cebu': 'PH',
  'philippines': 'PH', '菲律賓': 'PH',
  '峇里島': 'ID', 'bali': 'ID', '雅加達': 'ID', 'jakarta': 'ID', 'indonesia': 'ID', '印尼': 'ID',
  '柬埔寨': 'KH', 'cambodia': 'KH', '暹粒': 'KH', 'siem reap': 'KH',
  '印度': 'IN', 'india': 'IN',
  // China
  '上海': 'CN', 'shanghai': 'CN', '北京': 'CN', 'beijing': 'CN',
  '成都': 'CN', 'chengdu': 'CN', '深圳': 'CN', 'shenzhen': 'CN', '廣州': 'CN', 'guangzhou': 'CN',
  'china': 'CN', '中國': 'CN',
  // USA & Canada & Mexico & Brazil
  '紐約': 'US', 'new york': 'US', '洛杉磯': 'US', 'los angeles': 'US',
  '舊金山': 'US', 'san francisco': 'US', '拉斯維加斯': 'US', 'las vegas': 'US',
  '西雅圖': 'US', 'seattle': 'US', '芝加哥': 'US', 'chicago': 'US',
  '夏威夷': 'US', 'hawaii': 'US', '波士頓': 'US', 'boston': 'US',
  'united states': 'US', 'usa': 'US', 'us': 'US', '美國': 'US',
  '溫哥華': 'CA', 'vancouver': 'CA', '多倫多': 'CA', 'toronto': 'CA', '蒙特婁': 'CA', 'montreal': 'CA',
  'canada': 'CA', '加拿大': 'CA',
  '墨西哥': 'MX', 'mexico': 'MX', '坎昆': 'MX', 'cancun': 'MX',
  '巴西': 'BR', 'brazil': 'BR',
  // UK & Ireland
  '倫敦': 'GB', 'london': 'GB', '愛丁堡': 'GB', 'edinburgh': 'GB', '曼徹斯特': 'GB', 'manchester': 'GB',
  'united kingdom': 'GB', 'uk': 'GB', 'britain': 'GB', '英國': 'GB',
  '愛爾蘭': 'IE', 'ireland': 'IE', '都柏林': 'IE', 'dublin': 'IE',
  // Western, Southern, Central & Northern Europe
  '巴黎': 'FR', 'paris': 'FR', '尼斯': 'FR', 'nice': 'FR', '里昂': 'FR', 'lyon': 'FR',
  'france': 'FR', '法國': 'FR',
  '羅馬': 'IT', 'rome': 'IT', '米蘭': 'IT', 'milan': 'IT',
  '威尼斯': 'IT', 'venice': 'IT', '佛羅倫斯': 'IT', 'florence': 'IT',
  '拿坡里': 'IT', 'naples': 'IT', '西西里': 'IT', 'sicily': 'IT', '比薩': 'IT', 'pisa': 'IT',
  'italy': 'IT', '義大利': 'IT',
  '蘇黎世': 'CH', 'zurich': 'CH', '日內瓦': 'CH', 'geneva': 'CH', '策馬特': 'CH', 'zermatt': 'CH',
  '琉森': 'CH', 'lucerne': 'CH', '瑞士': 'CH', 'switzerland': 'CH',
  '德國': 'DE', 'germany': 'DE', '慕尼黑': 'DE', 'munich': 'DE', '柏林': 'DE', 'berlin': 'DE', '法蘭克福': 'DE', 'frankfurt': 'DE',
  '西班牙': 'ES', 'spain': 'ES', '巴塞隆納': 'ES', 'barcelona': 'ES', '馬德里': 'ES', 'madrid': 'ES', '塞維亞': 'ES', 'seville': 'ES',
  '荷蘭': 'NL', 'netherlands': 'NL', '阿姆斯特丹': 'NL', 'amsterdam': 'NL',
  '比利時': 'BE', 'belgium': 'BE', '布魯塞爾': 'BE', 'brussels': 'BE', '布魯日': 'BE', 'bruges': 'BE',
  '奧地利': 'AT', 'austria': 'AT', '維也納': 'AT', 'vienna': 'AT', '薩爾茨堡': 'AT', 'salzburg': 'AT',
  '捷克': 'CZ', 'czech': 'CZ', 'czech republic': 'CZ', '布拉格': 'CZ', 'prague': 'CZ',
  '葡萄牙': 'PT', 'portugal': 'PT', '里斯本': 'PT', 'lisbon': 'PT', '波多': 'PT', 'porto': 'PT',
  '希臘': 'GR', 'greece': 'GR', '雅典': 'GR', 'athens': 'GR', '聖托里尼': 'GR', 'santorini': 'GR',
  '匈牙利': 'HU', 'hungary': 'HU', '布達佩斯': 'HU', 'budapest': 'HU',
  '波蘭': 'PL', 'poland': 'PL', '華沙': 'PL', 'warsaw': 'PL', '克拉科夫': 'PL', 'krakow': 'PL',
  '克羅埃西亞': 'HR', 'croatia': 'HR', '杜布羅夫尼克': 'HR', 'dubrovnik': 'HR',
  '冰島': 'IS', 'iceland': 'IS', '雷克雅維克': 'IS', 'reykjavik': 'IS',
  '挪威': 'NO', 'norway': 'NO', '奧斯陸': 'NO', 'oslo': 'NO',
  '瑞典': 'SE', 'sweden': 'SE', '斯德哥爾摩': 'SE', 'stockholm': 'SE',
  '丹麥': 'DK', 'denmark': 'DK', '哥本哈根': 'DK', 'copenhagen': 'DK',
  '芬蘭': 'FI', 'finland': 'FI', '赫爾辛基': 'FI', 'helsinki': 'FI',
  // Oceania
  '雪梨': 'AU', 'sydney': 'AU', '墨爾本': 'AU', 'melbourne': 'AU', '布里斯本': 'AU', 'brisbane': 'AU',
  'australia': 'AU', '澳洲': 'AU',
  '紐西蘭': 'NZ', 'new zealand': 'NZ', '奧克蘭': 'NZ', 'auckland': 'NZ', '皇后鎮': 'NZ', 'queenstown': 'NZ',
  // Middle East & Africa
  '杜拜': 'AE', 'dubai': 'AE', '阿布達比': 'AE', 'abu dhabi': 'AE', '阿聯酋': 'AE', 'uae': 'AE',
  '土耳其': 'TR', 'turkey': 'TR', '伊斯坦堡': 'TR', 'istanbul': 'TR',
  '卡達': 'QA', 'qatar': 'QA', '杜哈': 'QA', 'doha': 'QA',
  '埃及': 'EG', 'egypt': 'EG', '開羅': 'EG', 'cairo': 'EG',
  '摩洛哥': 'MA', 'morocco': 'MA',
}

export const WELCOME_PICKUPS_CITY_MAP: Record<string, string> = {
  '羅馬': 'rome', 'rome': 'rome',
  '米蘭': 'milan', 'milan': 'milan',
  '威尼斯': 'venice', 'venice': 'venice',
  '佛羅倫斯': 'florence', 'florence': 'florence',
  '拿坡里': 'naples', 'naples': 'naples',
  '東京': 'tokyo', 'tokyo': 'tokyo',
  '大阪': 'osaka', 'osaka': 'osaka',
  '京都': 'kyoto', 'kyoto': 'kyoto',
  '巴黎': 'paris', 'paris': 'paris',
  '倫敦': 'london', 'london': 'london',
  '巴塞隆納': 'barcelona', 'barcelona': 'barcelona',
  '馬德里': 'madrid', 'madrid': 'madrid',
  '柏林': 'berlin', 'berlin': 'berlin',
  '慕尼黑': 'munich', 'munich': 'munich',
  '維也納': 'vienna', 'vienna': 'vienna',
  '布拉格': 'prague', 'prague': 'prague',
  '雅典': 'athens', 'athens': 'athens',
  '阿姆斯特丹': 'amsterdam', 'amsterdam': 'amsterdam',
  '里斯本': 'lisbon', 'lisbon': 'lisbon',
  '曼谷': 'bangkok', 'bangkok': 'bangkok',
  '新加坡': 'singapore', 'singapore': 'singapore',
  '台北': 'taipei', 'taipei': 'taipei',
  '首爾': 'seoul', 'seoul': 'seoul',
  '杜拜': 'dubai', 'dubai': 'dubai',
  '紐約': 'new-york', 'new york': 'new-york',
  '洛杉磯': 'los-angeles', 'los angeles': 'los-angeles',
}

export const RADICAL_STORAGE_CITY_MAP: Record<string, string> = {
  '東京': 'tokyo', 'tokyo': 'tokyo',
  '大阪': 'osaka', 'osaka': 'osaka',
  '京都': 'kyoto', 'kyoto': 'kyoto',
  '札幌': 'sapporo', 'sapporo': 'sapporo',
  '福岡': 'fukuoka', 'fukuoka': 'fukuoka',
  '首爾': 'seoul', 'seoul': 'seoul',
  '釜山': 'busan', 'busan': 'busan',
  '曼谷': 'bangkok', 'bangkok': 'bangkok',
  '新加坡': 'singapore', 'singapore': 'singapore',
  '香港': 'hong-kong', 'hong kong': 'hong-kong',
  '台北': 'taipei', 'taipei': 'taipei',
  '巴黎': 'paris', 'paris': 'paris',
  '倫敦': 'london', 'london': 'london',
  '羅馬': 'rome', 'rome': 'rome',
  '米蘭': 'milan', 'milan': 'milan',
  '威尼斯': 'venice', 'venice': 'venice',
  '佛羅倫斯': 'florence', 'florence': 'florence',
  '巴塞隆納': 'barcelona', 'barcelona': 'barcelona',
  '馬德里': 'madrid', 'madrid': 'madrid',
  '阿姆斯特丹': 'amsterdam', 'amsterdam': 'amsterdam',
  '柏林': 'berlin', 'berlin': 'berlin',
  '慕尼黑': 'munich', 'munich': 'munich',
  '維也納': 'vienna', 'vienna': 'vienna',
  '布拉格': 'prague', 'prague': 'prague',
  '蘇黎世': 'zurich', 'zurich': 'zurich',
  '紐約': 'new-york', 'new york': 'new-york',
  '洛杉磯': 'los-angeles', 'los angeles': 'los-angeles',
  '雪梨': 'sydney', 'sydney': 'sydney',
  '杜拜': 'dubai', 'dubai': 'dubai',
}

const EUROPE_COUNTRY_CODES = new Set([
  'IT', 'FR', 'GB', 'DE', 'CH', 'ES', 'NL', 'BE', 'AT', 'CZ',
  'PT', 'GR', 'HU', 'PL', 'HR', 'IS', 'NO', 'SE', 'DK', 'FI', 'IE',
])

const EUROPE_TEXT_RE = /義大利|法國|英國|德國|瑞士|西班牙|歐洲|奧地利|荷蘭|比利時|捷克|葡萄牙|希臘|羅馬|米蘭|威尼斯|佛羅倫斯|拿坡里|巴黎|倫敦|蘇黎世|慕尼黑|柏林|馬德里|巴塞隆納|阿姆斯特丹|維也納|布拉格|\b(?:Italy|France|UK|United Kingdom|Germany|Switzerland|Spain|Europe|Austria|Netherlands|Belgium|Czech|Portugal|Greece|Rome|Milan|Venice|Florence|Naples|Paris|London|Zurich|Munich|Berlin|Madrid|Barcelona|Amsterdam|Vienna|Prague)\b/i

/**
 * Country and province/region keys inside DESTINATION_COUNTRY_MAP.
 * Kept separate from city-level keys so multi-word titles like "義大利羅馬5日遊" or "Thailand Bangkok Trip"
 * resolve the specific city ("羅馬" / "Bangkok") first instead of being shadowed by the longer country name.
 * Note: City-states & island hubs with verified cityIds (新加坡, 香港, 澳門, 沖繩) intentionally remain city-level.
 */
export const COUNTRY_OR_REGION_KEYS: ReadonlySet<string> = new Set([
  'japan', '日本', '北海道', 'hokkaido',
  'south korea', 'korea', '韓國', '南韓',
  'thailand', '泰國',
  'vietnam', '越南',
  'taiwan', '台灣', '臺灣',
  'malaysia', '馬來西亞',
  'philippines', '菲律賓',
  'indonesia', '印尼',
  'cambodia', '柬埔寨',
  'india', '印度',
  'china', '中國',
  'united states', 'usa', 'us', '美國',
  'canada', '加拿大',
  'mexico', '墨西哥',
  'brazil', '巴西',
  'united kingdom', 'uk', 'britain', '英國',
  'ireland', '愛爾蘭',
  'france', '法國',
  'italy', '義大利',
  'switzerland', '瑞士',
  'germany', '德國',
  'spain', '西班牙',
  'netherlands', '荷蘭',
  'belgium', '比利時',
  'austria', '奧地利',
  'czech', 'czech republic', '捷克',
  'portugal', '葡萄牙',
  'greece', '希臘',
  'hungary', '匈牙利',
  'poland', '波蘭',
  'croatia', '克羅埃西亞',
  'iceland', '冰島',
  'norway', '挪威',
  'sweden', '瑞典',
  'denmark', '丹麥',
  'finland', '芬蘭',
  'australia', '澳洲',
  'new zealand', '紐西蘭',
  'uae', '阿聯酋',
  'turkey', '土耳其',
  'qatar', '卡達',
  'egypt', '埃及',
  'morocco', '摩洛哥',
])

const UPPERCASE_DISPLAY_ABBRS = new Set(['us', 'uk', 'usa', 'uae'])

/**
 * Format matched ASCII destination keys into clean Title-Case / acronym display labels
 * (e.g. "tokyo" -> "Tokyo", "new york" -> "New York", "us" -> "US"). CJK strings pass through unchanged.
 */
export function formatMatchedDestination(key: string): string {
  if (!/^[a-z\s]+$/.test(key)) return key
  if (UPPERCASE_DISPLAY_ABBRS.has(key)) return key.toUpperCase()
  return key
    .split(/\s+/)
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ')
}

/**
 * Word-bounded ASCII / substring CJK matcher.
 * Prevents short ASCII keys like "uk" or "us" from hijacking words like "Shinjuku", "Tsukiji", "Bukchon", or "Busan".
 * When rawHaystack is provided, the 2-letter key "us" requires uppercase "US" so English pronoun "us"
 * (e.g. "Help us plan a trip", "Come with us 2026") never falsely resolves to United States.
 */
export function matchesDestinationKey(haystackLower: string, patternLower: string, rawHaystack?: string): boolean {
  if (patternLower === 'us' && rawHaystack !== undefined) {
    return /(?:^|[^A-Za-z])US(?:$|[^A-Za-z])/.test(rawHaystack)
  }
  if (/^[a-z\s]+$/.test(patternLower)) {
    const escaped = patternLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`, 'i').test(haystackLower)
  }
  return haystackLower.includes(patternLower)
}

function lookupSortedMap<T>(map: Record<string, T>, destination?: string): T | undefined {
  if (!destination) return undefined
  const lower = destination.trim().toLowerCase()
  if (!lower) return undefined
  if (Object.prototype.hasOwnProperty.call(map, lower)) {
    return map[lower]
  }
  const entries = Object.entries(map).sort((a, b) => b[0].length - a[0].length)
  for (const [key, val] of entries) {
    if (matchesDestinationKey(lower, key)) {
      return val
    }
  }
  return undefined
}

export function resolveTripComCityId(destination?: string): number | undefined {
  return lookupSortedMap(TRIP_VERIFIED_CITY_IDS, destination)
}

export function resolveAiraloSlug(countryCode?: string): string | undefined {
  if (!countryCode) return undefined
  return AIRALO_COUNTRY_SLUG_MAP[countryCode.trim().toUpperCase()]
}

export function resolveYesimSlug(countryCode?: string): string | undefined {
  if (!countryCode) return undefined
  return YESIM_COUNTRY_SLUG_MAP[countryCode.trim().toUpperCase()]
}

export function resolveWelcomePickupsSlug(destination?: string): string | undefined {
  return lookupSortedMap(WELCOME_PICKUPS_CITY_MAP, destination)
}

export function resolveRadicalStorageSlug(destination?: string): string | undefined {
  return lookupSortedMap(RADICAL_STORAGE_CITY_MAP, destination)
}

export function resolveTripFlightCityCode(airportOrCode?: string): string | undefined {
  if (!airportOrCode) return undefined
  const cleaned = airportOrCode.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(cleaned)) return undefined
  return AIRPORT_TO_TRIP_CITY_CODE[cleaned] || cleaned.toLowerCase()
}

export function isEuropeanDestination(destination?: string, countryCode?: string): boolean {
  if (countryCode && EUROPE_COUNTRY_CODES.has(countryCode.trim().toUpperCase())) {
    return true
  }
  return !!(destination && EUROPE_TEXT_RE.test(destination))
}

interface CoordBox {
  minLat: number
  maxLat: number
  minLng: number
  maxLng: number
  zh: string
  en: string
  countryCode: string
}

const COORD_DESTINATION_BOXES: CoordBox[] = [
  // Japan major regions
  { minLat: 35.4, maxLat: 36.0, minLng: 139.3, maxLng: 140.2, zh: '東京', en: 'Tokyo', countryCode: 'JP' },
  { minLat: 34.4, maxLat: 34.9, minLng: 135.2, maxLng: 135.7, zh: '大阪', en: 'Osaka', countryCode: 'JP' },
  { minLat: 34.9, maxLat: 35.2, minLng: 135.6, maxLng: 135.9, zh: '京都', en: 'Kyoto', countryCode: 'JP' },
  { minLat: 26.0, maxLat: 26.9, minLng: 127.5, maxLng: 128.4, zh: '沖繩', en: 'Okinawa', countryCode: 'JP' },
  { minLat: 42.9, maxLat: 43.3, minLng: 141.1, maxLng: 141.6, zh: '札幌', en: 'Sapporo', countryCode: 'JP' },
  { minLat: 33.4, maxLat: 33.8, minLng: 130.2, maxLng: 130.6, zh: '福岡', en: 'Fukuoka', countryCode: 'JP' },
  // Korea
  { minLat: 37.3, maxLat: 37.8, minLng: 126.7, maxLng: 127.3, zh: '首爾', en: 'Seoul', countryCode: 'KR' },
  { minLat: 35.0, maxLat: 35.4, minLng: 128.8, maxLng: 129.3, zh: '釜山', en: 'Busan', countryCode: 'KR' },
  { minLat: 33.1, maxLat: 33.6, minLng: 126.1, maxLng: 127.0, zh: '濟州', en: 'Jeju', countryCode: 'KR' },
  // SEA & HK & TW
  { minLat: 13.5, maxLat: 14.0, minLng: 100.3, maxLng: 100.9, zh: '曼谷', en: 'Bangkok', countryCode: 'TH' },
  { minLat: 1.15, maxLat: 1.5, minLng: 103.6, maxLng: 104.1, zh: '新加坡', en: 'Singapore', countryCode: 'SG' },
  { minLat: 22.15, maxLat: 22.58, minLng: 113.8, maxLng: 114.45, zh: '香港', en: 'Hong Kong', countryCode: 'HK' },
  { minLat: 24.9, maxLat: 25.3, minLng: 121.3, maxLng: 121.8, zh: '台北', en: 'Taipei', countryCode: 'TW' },
  // Europe
  { minLat: 41.7, maxLat: 42.1, minLng: 12.3, maxLng: 12.7, zh: '羅馬', en: 'Rome', countryCode: 'IT' },
  { minLat: 45.3, maxLat: 45.6, minLng: 9.0, maxLng: 9.4, zh: '米蘭', en: 'Milan', countryCode: 'IT' },
  { minLat: 45.35, maxLat: 45.55, minLng: 12.2, maxLng: 12.5, zh: '威尼斯', en: 'Venice', countryCode: 'IT' },
  { minLat: 43.7, maxLat: 43.85, minLng: 11.15, maxLng: 11.35, zh: '佛羅倫斯', en: 'Florence', countryCode: 'IT' },
  { minLat: 48.7, maxLat: 49.0, minLng: 2.15, maxLng: 2.55, zh: '巴黎', en: 'Paris', countryCode: 'FR' },
  { minLat: 51.3, maxLat: 51.7, minLng: -0.5, maxLng: 0.3, zh: '倫敦', en: 'London', countryCode: 'GB' },
  { minLat: 47.25, maxLat: 47.5, minLng: 8.4, maxLng: 8.7, zh: '蘇黎世', en: 'Zurich', countryCode: 'CH' },
  // Americas & Oceania
  { minLat: 40.5, maxLat: 41.0, minLng: -74.25, maxLng: -73.7, zh: '紐約', en: 'New York', countryCode: 'US' },
  { minLat: 33.7, maxLat: 34.35, minLng: -118.65, maxLng: -117.9, zh: '洛杉磯', en: 'Los Angeles', countryCode: 'US' },
  { minLat: -34.1, maxLat: -33.6, minLng: 150.8, maxLng: 151.4, zh: '雪梨', en: 'Sydney', countryCode: 'AU' },
]

/**
 * Coarse offline coordinate-to-destination resolver (Layer 4 fallback when title/daily_locations/flights lack city info).
 */
export function resolveDestinationFromCoords(
  lat?: number | null,
  lng?: number | null,
  lang: 'zh' | 'en' = 'zh'
): { destination: string; countryCode: string } | undefined {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return undefined
  }
  if (lat === 0 && lng === 0) return undefined
  for (const box of COORD_DESTINATION_BOXES) {
    if (lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng) {
      return { destination: lang === 'en' ? box.en : box.zh, countryCode: box.countryCode }
    }
  }
  return undefined
}
