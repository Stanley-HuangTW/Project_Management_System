-- CreateEnum
CREATE TYPE "MatRole" AS ENUM ('REQUESTER', 'BUYER', 'MANAGER');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "materialsRole" "MatRole" DEFAULT 'REQUESTER';
