-- AlterTable
ALTER TABLE "ExpenseSetting" ADD COLUMN     "spendViewOrgIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "spendViewRoles" "GroupRole"[] DEFAULT ARRAY['PMD', 'TEAM_LEADER']::"GroupRole"[],
ADD COLUMN     "spendViewUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
