## 變更摘要 / Summary

<!-- 請簡述本次修改的內容與原因；大型功能或重構請務必先連結事前討論過的 Issue。 -->
<!-- Briefly describe what changed and why. For large features or refactors, link the pre-discussed Issue first. -->

- Related Issue: #

## 變更類型 / Type of Change

- [ ] 🐛 Bug fix / 問題修復
- [ ] ✨ Feature / 新功能（已於 Issue 討論達成共識）
- [ ] 📝 Documentation / 文件更新
- [ ] ♻️ Refactor / 重構
- [ ] 🔧 Chore / 維護與設定

## 本地驗證清單 / Local Verification Checklist

<!-- 提交前請於本地執行對應檢查，不適用的項目請說明原因。 -->

- [ ] Frontend type check passes / 前端型別檢查通過：`cd frontend && npx tsc --noEmit`
- [ ] Frontend lint passes with 0 errors/warnings / 前端 Lint 零錯誤與零警告：`cd frontend && npm run lint`
- [ ] Frontend unit tests pass / 前端單元測試全數通過：`cd frontend && npm run test:run`
- [ ] Backend tests pass / 後端 Pytest 測試全數通過：`cd backend && pytest`
- [ ] Bilingual i18n (`zh-TW` & `en`) updated for any UI copy changes (if applicable) / 若涉及介面文案異動，已同步更新繁中與英文 i18n 翻譯

## 資安與隱私確認 / Security & Privacy Hygiene

- [ ] Zero secrets, API keys, `.env` files, recovery keys (`tbj_rec_*`), real user UUIDs, or PII are included / 未包含任何密鑰、API 金鑰、引繼碼、真實 UUID 或個人資料
- [ ] Zero unauthorized temporary files or scratch artifacts added to the repository root / 專案根目錄無新增未授權暫存檔

## 法務與貢獻授權同意 / Legal & Contributor Agreement

- [ ] I have read and agree to [CONTRIBUTING.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/CONTRIBUTING.md), including the **Contributor License Grant** permitting the maintainer (and his successors and assigns) to use, sublicense, relicense (including commercially or under proprietary terms), and distribute my contribution. / 我已詳閱並同意 [CONTRIBUTING.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/CONTRIBUTING.md) 之貢獻者授權條款（包含允許維護者及其繼受人與受讓人進行商業利用與再授權）。
- [ ] This contribution respects [TRADEMARK.md](https://github.com/tyrantpiper/tabiji/blob/main/TRADEMARK.md), [frontend/public/LICENSE-ASSETS.md](https://github.com/tyrantpiper/tabiji/blob/main/frontend/public/LICENSE-ASSETS.md), and [CODE_OF_CONDUCT.md](https://github.com/tyrantpiper/tabiji/blob/main/.github/CODE_OF_CONDUCT.md). / 本次貢獻遵守商標、專有視覺資產規範與行為準則。
