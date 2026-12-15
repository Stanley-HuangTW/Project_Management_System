# 共用(shared)

這裡放**兩個以上系統都要用**的程式:登入與 session、資料庫連線、通知與郵件、組織圖、意見回報、說明與手冊、工時簽核、Mantis 串接、UI 基礎元件,以及專案 / 看板的基礎資料型別(`types/board`、`types/column`)。

```
src/shared/
  lib/         純邏輯與讀資料庫的 helper(session、jwt、prisma、mail、notify、orgTree、timesheet、mantis…)
  actions/     共用的 Server Actions(auth、user、systemSettings、notification、feedback…)
  components/  共用元件(ui/ 基礎元件、help/、notifications/、sidebar/ProfileModal、pages/…)
  types/       共用的資料型別
```

會計科目(代碼 / 名稱 / 備註 / 預算類別)的純邏輯在 `lib/expenseSubjects.ts`、讀設定頁清單的在 `lib/expenseSubjectsServer.ts`:費用申請系統與專案管理系統的 NRE 報價單共用。

NRE 報價單的子項(費用內容說明 → 綁一個會計科目,`NreSubItem` 表)的型別與對照在 `lib/nreSubItems.ts`、讀資料庫的在 `lib/nreSubItemsServer.ts`:專案管理系統的 NRE 報價單與費用申請系統的申請表單共用同一份,管理畫面是專案管理的 `NreSubItemsCard`(兩邊的系統設定頁都放同一張)。

## 邊界規則(`npm run lint` 會檢查)

- **`src/shared` 只能引用 `src/shared`。** 不能引用任何系統(`src/systems/**`),也不能引用還沒拆出來的專案管理(`src/lib`、`src/components`、`src/types`、`src/app`)。
- 系統與專案管理可以引用 shared;shared 不能反過來依賴它們。
- 要放進 shared 的條件:**至少兩個系統真的在用**,而且它自己不依賴任何系統。只有一個系統用的,留在那個系統的資料夾。
- 某個共用模組需要「某個系統才有的東西」時,不要 import 它。改成:把那一小塊拆出來留在該系統,或由頁面把它當屬性 / 插槽傳進來(例子:系統設定表單的 `systemCards`)。

## 慣例

- 檔名帶 `Server` 的、碰資料庫的 helper 不要放在 `"use server"` 檔案裡——那裡的匯出都會變成對外的 Server Action,必須是 async 函式。
- 轉出(re-export)是為了讓舊的引用不用改(例:`issueAccess.ts` 轉出 `ISSUE_ROLE_LABELS`)。新程式請直接從 shared 引用。
- 測試:`npx vitest run src/shared`。
