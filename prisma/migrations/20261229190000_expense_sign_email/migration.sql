-- 費用申請:有新的「待我簽核」項目時要不要寄 Email(簽核設定的開關;預設開,維持原本的行為)。
ALTER TABLE "ExpenseSetting" ADD COLUMN "signEmail" BOOLEAN NOT NULL DEFAULT true;
