-- 人力、材料預算改成「要經過預算申請單核准才算」:把「由人力表計算」「由 BOM 表計算」的核准預算清成未核准,
-- 估算(BudgetEstimate)保留,之後由預算申請單把估算全額列出、簽核通過才寫回核准預算。
--
-- 只動這兩種備註的列:NRE 帶入的、手填的核准預算與 NRE 報價的「已帶入」標記都不動。
-- 已經有簽核通過的預算申請單的看板不清(那張單核准時寫進去的預算要留著)。
DELETE FROM "Budget" b
USING "BudgetPhase" p
WHERE b."phaseId" = p."id"
  AND (
    (b."category" = 'LABOUR' AND b."note" = '由人力表計算')
    OR (b."category" = 'MATERIAL' AND b."note" = '由 BOM 表計算')
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ExpenseBudgetRequest" r
    WHERE r."boardId" = p."boardId" AND r."status" = 'APPROVED'
  );
