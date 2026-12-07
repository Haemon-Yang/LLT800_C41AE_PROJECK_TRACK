---
name: engineer_dev_skill
description: Project Board 專案的開發流程。要在本專案寫程式、改前端、跑檢查或在瀏覽器驗證時使用。規則本身在 docs/，這裡只放做事的順序與命令。
---

# Project Board 開發流程

規則與決策以 `docs/` 為準，**不要在這裡複製規格**（會過期）。這個 skill 只負責「怎麼做」。

## 開工

1. 讀 `CLAUDE.md`，再讀 `docs/requirements.md`、`docs/project_rules.md`，依任務讀其他 docs。
2. 目前階段的任務說明在 `docs/dev/in_progress/`（已完成的在 `done/`，未做的在 `todo/`）；進度入口是 `docs/dev/PROGRESS.md`。
3. `requirements.md` 的「待定」項目不自行決定：先提建議，等使用者確認。
4. 一次只做一種作業：新功能、修 bug、調整既有行為（見 `docs/dev_guidelines/04_change_workflow.md`）。

## 命令（在 `frontend/` 下）

只列已實際跑過的；新增前先跑過再寫進 `docs/project_rules.md`。

```powershell
npm install
npx tsc --noEmit
npx vitest run
npm run dev
```

預覽伺服器設定在 `.claude/launch.json`（名稱 `frontend`，port 5173）。

## 寫程式

- 純邏輯（日期、合併、驗證、彙整）做成 `src/lib/` 的純函式，旁邊放 `*.test.ts`。
- 假資料只放 `src/dev_*` 檔，檔頭標「僅開發用」，正式建置不得包含。
- 使用者文字一律當純文字：不用 `dangerouslySetInnerHTML`、`innerHTML`。
- 純日期（`YYYY-MM-DD`）不用 `new Date(str)` 處理。用 `src/lib/dates.ts`。
- 不加套件、lint、格式化工具，除非使用者點名。
- icon 手寫在 `src/components/Icon.tsx`，只放用得到的。

## 驗證（缺一不可宣稱完成）

1. `npx tsc --noEmit` 與 `npx vitest run` 實際跑過，貼出結果。
2. 使用者看得到的改動，在瀏覽器實際操作並記錄「做了什麼、看到什麼」。靜態畫面不算。
3. 權限相關改動用不同身分各驗證一次。
4. 沒跑過的檢查，在回報裡明寫「未驗證」。

## 收尾

- 行為改了，同批更新對應的 docs（見 `docs/project_rules.md` 的「一定要一起改的組合」）。
- **使用者沒有明確要求時，不 `git add`、不 `git commit`、不 push。**
