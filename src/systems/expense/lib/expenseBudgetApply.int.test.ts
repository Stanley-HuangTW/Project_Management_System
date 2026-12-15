import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { applyManualBudgetLines } from "./expenseBudgetServer";
import type { BudgetLine } from "./expenseBudget";

/**
 * 整合測試:要有資料庫才跑(設 EXPENSE_INT_DB=postgres 連線字串,而且是拋棄式的資料庫,測試會建立與刪除資料)。
 * 平常的 vitest 會略過。
 */
const url = process.env.EXPENSE_INT_DB;
const line = (over: Partial<BudgetLine>): BudgetLine => ({ source: "MANUAL", nreLineId: null, phaseId: "ip1", phaseName: "EVT1", label: "E 差旅", description: "x", vendor: null, amount: 0, previous: 0, ...over });

describe.skipIf(!url)("預算申請單手動設定寫進核准預算(整合)", () => {
  const prisma = url ? new PrismaClient({ datasources: { db: { url } } }) : (null as unknown as PrismaClient);
  afterAll(async () => {
    await prisma.board.deleteMany({ where: { id: "ib1" } });
    await prisma.user.deleteMany({ where: { id: "iu1" } });
    await prisma.$disconnect();
  });

  it("新增、修改、設成 0 拿掉;其他類別與其他階段不動;帶核准人與時間", async () => {
    await prisma.user.create({ data: { id: "iu1", name: "整合測試", email: "int-test@example.com", passwordHash: "x" } });
    await prisma.board.create({ data: { id: "ib1", name: "整合測試看板", ownerId: "iu1" } });
    await prisma.budgetPhase.createMany({ data: [{ id: "ip1", boardId: "ib1", name: "EVT1", startDate: "2027-01-01", endDate: "2027-03-31", order: 0 }, { id: "ip2", boardId: "ib1", name: "EVT2", startDate: "2027-04-01", endDate: "2027-06-30", order: 1 }] });
    await prisma.budget.create({ data: { phaseId: "ip1", category: "TOOLING", amount: 777 } });

    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ amount: 50000 }), line({ label: "B 其他(設備、雜費)", amount: 120000 }), line({ phaseId: "ip2", amount: 9000 })], "EB-9999", "iu1"));
    const rows = () => prisma.budget.findMany({ where: { phase: { boardId: "ib1" } }, orderBy: [{ phaseId: "asc" }, { category: "asc" }] });
    let b = await rows();
    expect(b.map((r) => [r.phaseId, r.category, r.amount])).toEqual([["ip1", "TOOLING", 777], ["ip1", "TRAVEL", 50000], ["ip1", "OTHER", 120000], ["ip2", "TRAVEL", 9000]]);
    expect(b.find((r) => r.category === "TRAVEL" && r.phaseId === "ip1")).toMatchObject({ approvedById: "iu1", note: "由預算申請單 EB-9999 手動設定" });
    expect(b.find((r) => r.category === "TRAVEL" && r.phaseId === "ip1")!.approvedAt).not.toBeNull();

    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ amount: 80000, previous: 50000 }), line({ label: "B 其他(設備、雜費)", amount: 0, previous: 120000 })], "EB-10000", "iu1"));
    b = await rows();
    expect(b.map((r) => [r.phaseId, r.category, r.amount])).toEqual([["ip1", "TOOLING", 777], ["ip1", "TRAVEL", 80000], ["ip2", "TRAVEL", 9000]]);
  });
});
