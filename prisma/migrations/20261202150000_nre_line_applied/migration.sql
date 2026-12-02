-- AlterTable
ALTER TABLE "NreLine" ADD COLUMN     "appliedAmount" INTEGER;

-- 以前是整類一起「帶入」(核准預算備註寫「由 NRE 報價單帶入」):那一類在這個階段的每一筆都當成已帶入。
UPDATE "NreLine" AS l
SET "appliedAmount" = l."amount"
FROM "Budget" AS b
WHERE b."phaseId" = l."phaseId"
  AND b."note" = '由 NRE 報價單帶入'
  AND b."category"::text = CASE l."category"::text
    WHEN 'COMMISSIONED' THEN 'OUTSOURCING'
    WHEN 'PROTOTYPE' THEN 'MATERIAL'
    ELSE l."category"::text
  END;
