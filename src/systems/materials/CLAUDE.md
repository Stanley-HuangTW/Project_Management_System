# 物料採購系統(materials)

這個資料夾是**物料採購系統(請購 / 採購 / 物料管理)**自己的程式。改這個系統時,範圍就在這裡和下面列的路由;不要為了它去改其他系統。

## 範圍

| 放什麼 | 在哪裡 |
|---|---|
| 畫面元件 | `src/systems/materials/components/` |
| 純邏輯 + 讀資料庫的 helper | `src/systems/materials/lib/`(`materials.ts`、`materialsFlow.ts`、`partImport.ts` 是純函式:角色權限與欄位檢查、備料狀態規則與 BOM 帶入、Excel 匯入解析;`*Server.ts` 讀資料庫、`materialsNotify.ts` 通知) |
| Server Actions | `src/systems/materials/actions/` |
| 路由(Next 規定要在 `src/app`) | `src/app/(materials)/materials/*`(`/materials` 備料申請清單、`new` 新增、`[id]` 詳細與 `[id]/edit`、`queue` 採購佇列、`parts` 料號與 `parts/import` 匯入、`vendors` 廠商) |
| 資料表 | `prisma/schema.prisma` 裡的 `Mat*`(`MatPart`、`MatVendor`、`MatRequest`、`MatRequestLine`、`MatEvent`)與 `MatRole`、`MatLineStatus` 等列舉 |
| 使用手冊 | `docs/物料採購系統使用手冊.md`(有自己的 PDF,像 ISSUE TRACKER;網頁版在 `/materials/manual`,右下角「?」的對應表在 `src/shared/lib/helpTopics.ts` 的 `MATERIALS_ROUTES`,`helpTopics.test.ts` 會拿真的手冊檢查每個錨點都還在);使用導覽動畫是 `docs/materials-tour.html`(自給自足的 HTML,同一套播放器,頁面 `/materials/manual/tour`,改畫面或流程時一併更新其中的示範畫面與步驟) |

## 邊界規則(`npm run lint` 會檢查)

- 可以引用:自己這個資料夾、`src/shared/**`、還沒拆出來的專案管理(`src/lib`、`src/components`、`src/types`,含 BOM helper)。
- **不可以引用** `src/systems/expense/**`、`src/systems/issues/**`。兩邊都要用的東西,搬到 `src/shared/`。
- 專案管理與其他系統**也不能引用這裡**。例如要在專案管理的 BOM 頁顯示備料狀態,讀取的 helper 要放 `src/shared/lib/`。
- 只有「入口層」可以同時認得多個系統:`src/app/page.tsx`、`select-system`、`no-access`、`login`、`app/api/**`(除了 issue-attachments)。
- 違規時:eslint 會報錯,`node scripts/check-boundaries.mjs --list` 列出全部。

## 這個系統的重點

- **誰能進**:`User.materialsRole`(請購人 `REQUESTER` / 採購 `BUYER` / 物料管理 `MANAGER`;空值 = 不能進,預設每個人都是請購人)。管理者(ADMIN)一律等同物料管理。角色型別與標籤在 `src/shared/lib/userSystemRoles.ts`(使用者管理頁也要用),「誰能進哪個系統」在 `src/shared/lib/systemAccess.ts`。
- **權限**:請購人只能查料號與廠商、建立備料申請;採購與物料管理可建立 / 修改 / 停用料號與廠商、做 Excel 匯入;只有物料管理能指派採購、進設定頁。規則集中在 `lib/materials.ts`(`canEditMasterData` 等),不要在畫面各自判斷。
- **料號**:`partNo` 保留使用者的寫法,`partKey`(去空白、轉大寫)是唯一鍵,所以「ab-01」與「AB-01」算同一個。用過的料號只能停用,不能刪除。手動新增與 Excel 匯入走同一個 `validatePart`,規則一定一樣。
- **廠商**:`name` 不能重複,`code` 可自訂(沒填就顯示流水號 `V0001`)。
- **備料申請 → 採購 → 追蹤**:備料申請明細狀態 待處理 → 採購處理中 → 已下單 → 部分到貨 → 已到貨(旁支:暫緩、退回、取消),申請單狀態由明細推算;採購單在 ERP 開,這裡只記 ERP 採購單號、廠商、預計到貨日。可從專案的 BOM 帶入(數量 = BOM 單台用量 × 樣機計畫台數,**不帶單價**)。通知用新的 `MATERIAL_FLOW` 類型。
- 這個系統**不記預算**;錢仍走費用申請。

## 做完要做的事

- 專案共通規則見根目錄 `CLAUDE.md`(推送、部署、建置檢查)。
- 改畫面或規則,同步更新 `docs/物料採購系統使用手冊.md` 並重建它的 PDF(Chrome 列印;看到 `pdf bytes:` 才算完成,並確認 `docs/_manual_build.html` 已被清掉)。
- 改 `schema.prisma`:新欄位的 migration 獨立一份;列舉值的 `ALTER TYPE ... ADD VALUE` 放在**獨立的 migration**;不要執行 `prisma format`。
- 測試:`npx vitest run src/systems/materials`。
- 本機的 `localhost:3000` 會真的寄信;之後備料通知的測試請用 demo 環境或 mock。
