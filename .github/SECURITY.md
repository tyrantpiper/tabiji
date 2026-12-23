# 安全政策 / Security Policy

[繁體中文](#繁體中文) · [English](#english)

---

## 繁體中文

感謝您協助維護 **Tabiji（旅路）** 的系統與使用者安全。本專案高度重視負責任的漏洞揭露流程，請依循以下規範進行私密通報。

### 支援版本 (Supported Versions)

本專案由個人獨立維護，僅針對最新主分支提供安全修補：

| 版本 / 分支 | 安全更新支援 |
| :--- | :---: |
| `main`（最新版本／`tabijiapp.com` 線上服務） | ✅ 支援 |
| 歷史標籤與快照（含 `v1.0.0-mit-final` 及更早版本） | ❌ 不支援 |

### 漏洞通報方式 (Reporting a Vulnerability)

> [!CAUTION]
> **嚴禁在公開的 GitHub Issues、Pull Requests、社群媒體或任何公開論壇中揭露尚未修補的資安漏洞。**

請一律透過本儲存庫已啟用之 **GitHub Private Vulnerability Reporting（私密漏洞通報）** 提交報告：

- 👉 **[提交私密資安通報 (GitHub Security Advisories)](https://github.com/tyrantpiper/tabiji/security/advisories/new)**

為了協助快速重現與修復，請在通報中盡可能提供：

1. **受影響範圍**：相關檔案路徑、API 端點、元件名稱或 Commit Hash。
2. **重現步驟**：清楚的操作流程、最小可重現概念驗證（PoC）或環境條件。
3. **影響評估**：漏洞可能造成的實際安全風險（如權限繞過、資料外洩、XSS、SSRF 等）。
4. **修復建議**（選填）：您建議的修補方向。

> [!IMPORTANT]
> 提交報告前請務必遮蔽或移除任何真實密鑰與個人資料，**切勿**附上真實的 Gemini API Key、帳號引繼碼（`tbj_rec_*`）、JWT Session Token 或他人行程資料。

#### 回應與處理時程

本專案為個人獨立維護，維護者將在盡力原則下：

- **約 7 天內**：於私密通報串中確認收到並初步分類。
- **修復與驗證**：依嚴重程度排程修補、撰寫回歸測試並部署上線。
- **協調揭露**：待修補完成並部署後，經雙方同意再行公開說明；若您希望署名致謝，請於通報中告知。

### 非受理範圍與測試紅線 (Out of Scope & Rules of Engagement)

請在進行任何安全研究前詳閱並遵守以下規範：

1. **不提供付費漏洞獎金（No Bug Bounty）**：Tabiji 為個人維護之 Source-Available 非商業專案（[PolyForm Noncommercial License 1.0.0](https://github.com/tyrantpiper/tabiji/blob/main/LICENSE)），**目前未設立任何付費 Bug Bounty 計畫或金錢獎勵機制**。
2. **嚴禁對線上站與雲端基礎設施進行主動攻擊或自動化掃描**：
   - 嚴格禁止對 `tabijiapp.com`、`www.tabijiapp.com`、`travel-pwa-five.vercel.app` 及相關 Cloudflare Workers / D1、Google Cloud Run、Supabase 正式環境執行任何自動化漏洞掃描器、Fuzzing、暴力破解、撞庫、壓力測試、負載測試或阻斷服務攻擊（DoS / DDoS）。
   - 所有主動測試與 PoC 驗證**必須於您自行本地架設之開發環境**中進行。
3. **以下類型通常不列入有效安全漏洞**：
   - 僅由自動化掃描器產出、缺乏人工驗證與實際可利用安全影響之報告。
   - Self-XSS、社交工程、釣魚攻擊或實體接觸攻擊。
   - 未展示實質攻擊路徑之通用 HTTP 標頭建議或理論性風險。
   - 源自第三方上游平台或服務本身之問題（如 Google Gemini API、Supabase、Cloudflare、Vercel、Cloudinary、OpenFreeMap、OSRM）。
   - BYOK（自帶金鑰）之既定架構行為：使用者主動將個人 Gemini API Key 儲存於自身瀏覽器本地端；後端僅於記憶體中即時轉發，不落盤亦不寫入日誌。

### 善意安全研究保護 (Safe Harbor)

若您僅於本地環境進行驗證（或於正常使用中非侵入性發現問題）、未存取或破壞他人資料、未影響線上服務可用性，並透過 GitHub Private Vulnerability Reporting 進行負責任的私密揭露，我們歡迎並感謝您的協助。

---

## English

Thank you for helping keep **Tabiji** and its users safe. We value responsible, coordinated disclosure. Please follow the guidelines below when reporting security concerns.

### Supported Versions

Tabiji is solo-maintained and provides security updates exclusively for the latest `main` branch:

| Version / Branch | Supported |
| :--- | :---: |
| `main` (Latest / Live deployment at `tabijiapp.com`) | ✅ Supported |
| Historical tags & snapshots (including `v1.0.0-mit-final` and earlier) | ❌ Unsupported |

### Reporting a Vulnerability

> [!CAUTION]
> **Do NOT report undisclosed security vulnerabilities through public GitHub Issues, Pull Requests, or public forums.**

Please submit all vulnerability reports exclusively via this repository's enabled **GitHub Private Vulnerability Reporting** channel:

- 👉 **[Report a Vulnerability Privately (GitHub Security Advisories)](https://github.com/tyrantpiper/tabiji/security/advisories/new)**

To help us triage and remediate the issue efficiently, please include:

1. **Affected Scope**: Relevant file paths, API endpoints, components, or commit hash.
2. **Steps to Reproduce**: Clear reproduction instructions, minimal Proof of Concept (PoC), and environment details.
3. **Impact Assessment**: Concrete security impact (e.g., auth bypass, data exposure, XSS, SSRF).
4. **Suggested Remediation** (optional): Any ideas for fixing the root cause.

> [!IMPORTANT]
> Never include real Gemini API keys, recovery keys (`tbj_rec_*`), session JWTs, or third-party personal data in your report.

#### Response Expectations

Because this project is maintained by a single developer, reports are handled on a best-effort basis:

- **Acknowledgment**: Target initial response within ~7 days in the private advisory thread.
- **Remediation**: Confirmed issues are prioritized by severity, patched with regression tests, and deployed.
- **Coordinated Disclosure**: Please keep details confidential until a fix has been deployed and disclosure timing is coordinated. Credit can be given upon request.

### Out of Scope & Rules of Engagement

Please adhere strictly to the following boundaries:

1. **No Paid Bug Bounty Program**: Tabiji is a solo-maintained, Source-Available noncommercial project ([PolyForm Noncommercial License 1.0.0](https://github.com/tyrantpiper/tabiji/blob/main/LICENSE)). **No monetary rewards or paid bug bounties are offered.**
2. **Strict Prohibition on Live-Site Scanning, Load Testing, or DoS**:
   - Do **not** run automated vulnerability scanners, fuzzers, brute-force or credential-stuffing tools, load/stress tests, or Denial-of-Service (DoS/DDoS) attacks against `tabijiapp.com`, `www.tabijiapp.com`, `travel-pwa-five.vercel.app`, or any production Cloudflare Workers / D1, Google Cloud Run, or Supabase infrastructure.
   - Conduct all active security testing and PoC reproduction **exclusively against your own self-hosted local instance**.
3. **Excluded Reports**:
   - Raw automated scanner output lacking manual verification and demonstrable exploitability.
   - Self-XSS, social engineering, phishing, or physical attacks.
   - Missing generic best-practice headers or theoretical findings without practical security impact.
   - Issues residing solely in upstream third-party platforms (e.g., Google Gemini API, Supabase, Cloudflare, Vercel, Cloudinary, OpenFreeMap, OSRM).
   - Expected BYOK (Bring Your Own Key) architecture behavior: users intentionally store their own Gemini API key locally in their browser; the backend relays requests in memory without persisting keys to databases or logs.

### Safe Harbor

We appreciate good-faith security researchers who avoid disrupting production services, do not access or modify other users' data, conduct active testing locally, and report findings privately through GitHub Private Vulnerability Reporting.
