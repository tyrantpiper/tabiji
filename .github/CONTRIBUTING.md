# 貢獻指引 / Contributing Guidelines

[繁體中文](#繁體中文) · [English](#english)

---

## 繁體中文

感謝您對 **Tabiji（旅路）** 的關注！在開立 Issue 或提交 Pull Request 前，請務必先詳閱本專案的維護定位、授權邊界與貢獻條款。

### 專案定位與授權說明 (Project Positioning & Licensing)

> [!IMPORTANT]
> **獨立維護 & 原始碼公開（Solo-Maintained / Source-Available）**
> 本專案由 Ryan Su（`@tyrantpiper`）個人獨立設計與維護。依據 Open Source Initiative（OSI）定義，本儲存庫屬於 **Source-Available（原始碼公開）**，而非 OSI 認證之傳統開放原始碼授權。

- **軟體原始碼授權**：自 Git Tag `v1.0.0-mit-final` 之後的版本，原始碼採用 **[PolyForm Noncommercial License 1.0.0](https://github.com/tyrantpiper/tabiji/blob/main/LICENSE)**，僅供個人與非商業教育用途免費使用；任何商業部署、SaaS 營運或衍生商業產品皆須事前取得書面授權。
- **歷史版本分界**：`v1.0.0-mit-final`（含）以前之歷史版本與標籤維持 MIT 授權，詳見 **[NOTICE.md](https://github.com/tyrantpiper/tabiji/blob/main/NOTICE.md)**。
- **商標與原創視覺資產**：`frontend/public/` 下之視覺與品牌資產（「揹包旅人」角色立繪、「tabiji」草寫字標、開屏手繪原畫、3D 紙飛機、App Icon 等）均屬 **All Rights Reserved** 專有著作，受 **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)** 與 **[frontend/public/LICENSE-ASSETS.md](https://github.com/tyrantpiper/tabiji/blob/main/frontend/public/LICENSE-ASSETS.md)** 保護。任何 Fork 或衍生版本必須 **100% 抽換並移除**所有品牌與視覺資產。

### 歡迎的參與方式 (How to Contribute)

1. **回報錯誤（Bug Reports）**：非常歡迎！請先搜尋既有 Issues 確認尚未重複，再使用 [Bug 回報表單](https://github.com/tyrantpiper/tabiji/issues/new/choose) 提供完整重現步驟。
   - ⚠️ **資安漏洞切勿公開回報**，請一律依 **[SECURITY.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/SECURITY.md)** 透過私密漏洞通報提交。
2. **功能建議（Feature Requests）**：歡迎透過 [功能建議表單](https://github.com/tyrantpiper/tabiji/issues/new/choose) 分享使用情境與構想。由於本專案為個人獨立維護，所有提案均會仔細閱讀，但並非每項建議都能納入開發排程。
3. **小型精準修正（Small, Focused PRs）**：歡迎錯字修訂、文件改善與邊界明確的小型 Bug 修復。
4. **未經事前討論的大型 PR（No Unsolicited Large PRs）**：本專案跨 Vercel、Google Cloud Run、Cloudflare Workers/D1 與 Supabase 多雲協同運作，具備嚴格的效能與安全不變量；未經討論的大型 PR 可能因不符合整體架構規劃而無法合併。

> [!WARNING]
> **請勿在未先於 Issue 取得共識前，直接提交大型功能 PR、跨層架構重構、資料庫 Schema 變更或大規模依賴套件升級。**

### 貢獻者授權條款 (Contributor License Grant)

> [!IMPORTANT]
> 本條款旨在確保本專案未來的商業化、雙重授權或條款演進不會因權屬碎片化而受阻。**若您不同意以下條款，請勿向本儲存庫提交 Pull Request 或程式碼貢獻。**

當您向本儲存庫提交任何 Pull Request、Patch、程式碼、文件或其他形式之貢獻（統稱「貢獻內容」）時，即表示您聲明並同意：

1. **原創性與合法授權**：貢獻內容係您本人原創，或您已取得完整合法權利進行提交，且未侵害任何第三方之著作權、專利權、商標權、僱傭契約，亦未夾帶與本專案授權不相容之第三方程式碼或資產。
2. **完整、可讓與且不可撤銷之商業與再授權許可**：您保留對自身貢獻內容之著作權所有權；同時，您授予本專案維護者（Ryan Su / `@tyrantpiper`）及其繼受人與受讓人一項**永久、全球性、非專屬、免費、免版稅且不可撤銷的著作權與專利授權**，允許維護者及其授權對象於 Tabiji 或任何衍生／後繼產品中，以任何形式或媒介對該貢獻內容進行重製、修改、衍生創作、公開展示、公開傳輸、散佈、轉授權、依本專案現行條款（PolyForm Noncommercial License 1.0.0）提供或**重新授權（包括但不限於商業授權、雙重授權或閉源專有條款）**及商業利用，除保留 Git 提交紀錄外無須另行支付報酬。在適用法律允許之最大範圍內，您並同意不對維護者及其繼受人、受讓人與授權對象行使著作人格權。
3. **無品牌資產權利移轉與無合併義務**：提交貢獻並不賦予您任何使用 Tabiji 商標、名稱或專有視覺資產之權利（詳見 **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)** 與 **[frontend/public/LICENSE-ASSETS.md](https://github.com/tyrantpiper/tabiji/blob/main/frontend/public/LICENSE-ASSETS.md)**），亦不構成維護者必須合併該貢獻之義務，或建立任何僱傭、合夥或代理關係。

### 本地開發與提交前檢查 (Development & Quality Gates)

完整安裝與環境變數設定請參閱 **[README.md](https://github.com/tyrantpiper/tabiji/blob/main/README.md)**。建議環境為 **Node.js 24**（最低 20+）與 **Python 3.14**（最低 3.11+，對齊 CI 與 Cloud Run）。

提交 Pull Request 前，請於本地完整執行並確認全數通過：

```bash
# 1. 前端靜態檢查、Linter 與單元測試
cd frontend
npx tsc --noEmit      # 0 錯誤
npm run lint          # 0 錯誤、0 警告
npm run test:run      # 全數通過

# 2. 後端 Pytest 測試套件
cd ../backend
pytest                # 全數通過
```

#### 編碼與衛生守則

- **雙語國際化（i18n）**：所有面向使用者的 UI 文案必須同步維護繁體中文（`zh-TW`）與英文（`en`）翻譯鍵值。
- **零機密與個資外洩**：嚴禁提交 `.env` 檔案、API Keys、真實引繼碼（`tbj_rec_*`）、真實使用者 UUID、Token 或任何個人敏感資料。
- **最小侵入性與根目錄衛生**：保持 diff 精簡聚焦於單一議題；嚴禁在專案根目錄遺留測試日誌、暫存檔或未授權設定檔。
- **Commit 規範**：建議遵循 [Conventional Commits](https://www.conventionalcommits.org/)（如 `feat:`、`fix:`、`docs:`、`refactor:`、`test:`、`chore:`）。

### 商業授權與行為準則

- **商業授權與品牌合作**：請參閱 **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)**。
- **社群行為準則**：參與本專案的所有互動均須遵守 **[CODE_OF_CONDUCT.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/CODE_OF_CONDUCT.md)**。
- **資安通報**：請參閱 **[SECURITY.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/SECURITY.md)**。

---

## English

Thank you for your interest in **Tabiji**! Before opening an issue or submitting a Pull Request, please review our project positioning, licensing boundaries, and contribution terms below.

### Project Positioning & Licensing

> [!IMPORTANT]
> **Solo-Maintained & Source-Available**
> Tabiji is independently designed and maintained by Ryan Su (`@tyrantpiper`). Per Open Source Initiative (OSI) guidelines, this repository is **Source-Available**, not OSI-approved Open Source.

- **Software Source Code**: Commits and releases after Git Tag `v1.0.0-mit-final` are licensed under the **[PolyForm Noncommercial License 1.0.0](https://github.com/tyrantpiper/tabiji/blob/main/LICENSE)**. Personal and noncommercial educational use is permitted; any commercial deployment, SaaS operation, or revenue-generating derivative requires prior written permission.
- **Historical Versions**: Versions up to and including `v1.0.0-mit-final` remain permanently under the MIT License — see **[NOTICE.md](https://github.com/tyrantpiper/tabiji/blob/main/NOTICE.md)**.
- **Trademarks & Proprietary Visual Assets**: All brand marks and visual media under `frontend/public/` (including the "Backpack Traveler" character illustration, "tabiji" cursive logo, splash screen artwork, 3D paper plane, and App icons) are **All Rights Reserved** under **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)** and **[frontend/public/LICENSE-ASSETS.md](https://github.com/tyrantpiper/tabiji/blob/main/frontend/public/LICENSE-ASSETS.md)**. Any fork or derivative must **100% remove and replace** all proprietary brand and visual assets.

### How to Contribute

1. **Bug Reports**: Very welcome! Please search existing issues first to avoid duplicates, then use the [Bug Report form](https://github.com/tyrantpiper/tabiji/issues/new/choose) with clear reproduction steps.
   - ⚠️ **Never post security vulnerabilities publicly.** Follow **[SECURITY.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/SECURITY.md)** to submit them via Private Vulnerability Reporting.
2. **Feature Requests**: Ideas and use cases are welcome via the [Feature Request form](https://github.com/tyrantpiper/tabiji/issues/new/choose). Because this is a solo-maintained project, every suggestion is read carefully, though not all proposals can be prioritized on the roadmap.
3. **Small, Focused Pull Requests**: Typo corrections, documentation clarifications, and well-scoped isolated bug fixes are welcome.
4. **No Unsolicited Large Pull Requests**: Tabiji spans Vercel, Google Cloud Run, Cloudflare Workers/D1, and Supabase with strict performance and security invariants. Uncoordinated large PRs may be closed without merging to avoid wasted effort and regressions.

> [!WARNING]
> **Do NOT submit unsolicited large PRs, architectural refactors, database schema migrations, or major dependency overhauls without discussing them in an Issue and receiving maintainer agreement first.**

### Contributor License Grant

> [!IMPORTANT]
> This license grant ensures the project's future commercialization, dual-licensing, or relicensing remains legally unencumbered. **If you do not agree to these terms, please do not submit Pull Requests or code contributions to this repository.**

By submitting any Pull Request, patch, commit, documentation, or other contribution ("Contribution") to this repository, you represent, warrant, and agree that:

1. **Originality & Authority**: Your Contribution is your original work (or you have full legal right to submit it), does not infringe any third-party copyright, patent, trademark, or employment agreement, and does not introduce third-party code or assets carrying incompatible license obligations.
2. **Perpetual Commercial & Relicensing Grant**: You retain copyright ownership of your Contribution. At the same time, you grant the project maintainer (Ryan Su / `@tyrantpiper`) and his successors and assigns a **perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright and patent license** to reproduce, prepare derivative works of, publicly display, publicly perform, distribute, sublicense, distribute under the repository's current license (`PolyForm Noncommercial License 1.0.0`), **relicense (including under commercial, dual-license, or proprietary closed-source terms)**, and commercially exploit your Contribution as part of Tabiji or any derivative or successor product, in any medium, with no compensation or obligations beyond standard Git commit attribution. To the maximum extent permitted by applicable law, you waive and agree not to assert any moral rights against the maintainer, his successors, assigns, or sublicensees.
3. **No Brand Rights or Merge Obligation**: Contributing does not grant any license or ownership claim over Tabiji's trademarks, brand identity, or proprietary visual assets governed by **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)** and **[frontend/public/LICENSE-ASSETS.md](https://github.com/tyrantpiper/tabiji/blob/main/frontend/public/LICENSE-ASSETS.md)**, nor does it obligate the maintainer to merge any Contribution or create any employment, partnership, or agency relationship.

### Development & Quality Gates

See **[README.md](https://github.com/tyrantpiper/tabiji/blob/main/README.md)** for full local setup and environment variables. Recommended toolchains match CI and Cloud Run: **Node.js 24** (20+ minimum) and **Python 3.14** (3.11+ minimum).

Before opening a Pull Request, run and pass all local verification gates:

```bash
# 1. Frontend type check, lint, and unit tests
cd frontend
npx tsc --noEmit      # 0 errors
npm run lint          # 0 errors, 0 warnings
npm run test:run      # all passing

# 2. Backend Pytest suite
cd ../backend
pytest                # all passing
```

#### Coding & Hygiene Standards

- **Bilingual i18n**: All user-facing UI strings must update both Traditional Chinese (`zh-TW`) and English (`en`) translation files.
- **Zero Secrets or PII**: Never commit `.env` files, API keys, secrets, recovery keys (`tbj_rec_*`), real user UUIDs, tokens, or personal data.
- **Focused Diffs & Root Hygiene**: Keep PRs tightly scoped to one concern and avoid leaving temporary artifacts, logs, or unauthorized files in the repository root.
- **Conventional Commits**: Please follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).

### Commercial Licensing & Community Policies

- **Commercial Licensing & Brand Partnerships**: See **[TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md)**.
- **Code of Conduct**: All interactions in this repository are governed by **[CODE_OF_CONDUCT.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/CODE_OF_CONDUCT.md)**.
- **Security Policy**: See **[SECURITY.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/SECURITY.md)**.
