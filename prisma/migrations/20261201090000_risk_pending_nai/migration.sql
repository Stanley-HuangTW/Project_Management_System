-- AlterEnum
ALTER TYPE "RiskStatus" ADD VALUE 'PENDING';
ALTER TYPE "RiskStatus" ADD VALUE 'NAI';

-- AlterTable
ALTER TABLE "RiskEntry" ADD COLUMN     "requestedStatus" "RiskStatus";
