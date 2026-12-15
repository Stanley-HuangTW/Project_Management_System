-- NRE 報價單對齊費用申請的 A–E:新增「物料設備-測試」與「出差費用」兩個類別(列舉值要獨立一份 migration)。
ALTER TYPE "NreCategory" ADD VALUE 'EQUIPMENT';
ALTER TYPE "NreCategory" ADD VALUE 'TRAVEL';
