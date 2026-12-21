-- AlterTable
ALTER TABLE "IssueLog" ADD COLUMN     "viaName" TEXT;

-- AlterTable
ALTER TABLE "IssueApproval" ADD COLUMN     "viaName" TEXT;

-- AlterTable
ALTER TABLE "IssueApprovalStep" ADD COLUMN     "viaName" TEXT;
