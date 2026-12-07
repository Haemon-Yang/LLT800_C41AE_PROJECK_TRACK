# Project Board

專案細部的進度追蹤：讓 Leader review 每個人的進度與做事情的動機。前端 TypeScript 部署在 GitHub Pages，後端是 Supabase，Python 只用於維運腳本。

## 開工前必讀

所有規則與決策都在 `docs/`，**以那裡為準，不要憑印象重建規格**。

1. `docs/requirements.md`：已定案、待定、明確不做。
2. `docs/project_rules.md`：本專案必須遵守的底線。
3. 依任務再讀：`docs/data_model.md`、`docs/permissions_and_audit.md`、`docs/security.md`、`docs/timeline_spec.md`。
4. 開發守則：`docs/dev_guidelines/`（不要改 `Reusable_Dev_Guidelines/`，那是來源）。
5. 分階段的任務說明：`docs/dev/in_progress/`（正在做的階段）、`docs/dev/todo/`（未做）、`docs/dev/done/`（已完成）；入口是 `docs/dev/PROGRESS.md`。

## 絕對底線（細節見 docs）

- 權限在資料庫端（RLS）強制，前端不是安全邊界。
- 管理者只管帳號，不能改別人的事件。事件只能標記刪除。
- 使用者輸入的文字一律當純文字顯示。
- `service_role` key 與任何秘密不進前端、不進 repo、不進 log。
- 註冊畫面不得提示公司網域。
- 沒有實際跑過的檢查，不可寫成已通過。
- 使用者沒有明確要求時，不 `git add`、不 `git commit`、不 push。
- `docs/requirements.md` 的「待定」項目不要自行決定，先提出建議並等使用者確認。
