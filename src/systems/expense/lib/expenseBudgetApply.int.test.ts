import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { applyBudgetRequest, applyManualBudgetLines, loadApprovedCells, loadBudgetLines, loadPhaseBudgetNumbers } from "./expenseBudgetServer";
import { budgetLinesTotal, buildAdditionLines, type BudgetLine } from "./expenseBudget";

/**
 * 整合測試:要有資料庫才跑(設 EXPENSE_INT_DB=postgres 連線字串,而且是拋棄式的資料庫,測試會建立與刪除資料)。
 * 平常的 vitest 會略過。
 */
const url = process.env.EXPENSE_INT_DB;
const line = (over: Partial<BudgetLine>): BudgetLine => ({ source: "MANUAL", nreLineId: null, phaseId: "ip1", phaseName: "EVT1", label: "E 出差費用", description: "x", vendor: null, amount: 0, previous: 0, ...over });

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

    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ amount: 50000 }), line({ label: "B 物料設備-測試", amount: 120000 }), line({ phaseId: "ip2", amount: 9000 })], "EB-9999", "iu1"));
    const rows = () => prisma.budget.findMany({ where: { phase: { boardId: "ib1" } }, orderBy: [{ phaseId: "asc" }, { category: "asc" }] });
    let b = await rows();
    expect(b.map((r) => [r.phaseId, r.category, r.amount])).toEqual([["ip1", "TOOLING", 777], ["ip1", "TRAVEL", 50000], ["ip1", "OTHER", 120000], ["ip2", "TRAVEL", 9000]]);
    expect(b.find((r) => r.category === "TRAVEL" && r.phaseId === "ip1")).toMatchObject({ approvedById: "iu1", note: "由預算申請單 EB-9999 手動設定" });
    expect(b.find((r) => r.category === "TRAVEL" && r.phaseId === "ip1")!.approvedAt).not.toBeNull();

    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ amount: 80000, previous: 50000 }), line({ label: "B 物料設備-測試", amount: 0, previous: 120000 })], "EB-10000", "iu1"));
    b = await rows();
    expect(b.map((r) => [r.phaseId, r.category, r.amount])).toEqual([["ip1", "TOOLING", 777], ["ip1", "TRAVEL", 80000], ["ip2", "TRAVEL", 9000]]);
  });

  it("同一張單上 NRE 報價先帶進同一階段同一類:手動設定不蓋掉它,核准結果 = 簽核單上的合計", async () => {
    // EVT2 的物料設備-測試原本 0;同一張單:NRE 報價 +150,000(applyApprovedBudget 先寫)、手動設定 0 → 60,000。
    await prisma.budget.create({ data: { phaseId: "ip2", category: "OTHER", amount: 150000 } });
    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ phaseId: "ip2", label: "I02 物料設備-測試", amount: 60000, previous: 0 })], "EB-10001", "iu1"));
    const row = () => prisma.budget.findUnique({ where: { phaseId_category: { phaseId: "ip2", category: "OTHER" } } });
    expect((await row())!.amount).toBe(210000);
    // 手動改成 0(只拿掉手動那一份 60,000),NRE 的 150,000 留著。
    await prisma.$transaction((tx) => applyManualBudgetLines(tx, [line({ phaseId: "ip2", label: "I02 物料設備-測試", amount: 0, previous: 60000 })], "EB-10002", "iu1"));
    expect((await row())!.amount).toBe(150000);
    await prisma.budget.deleteMany({ where: { phaseId: "ip2", category: "OTHER" } });
  });

  it("階段預算對照:階段對應的工作項與它底下的帳算進階段;別的工作項、已結清的承諾、人力不算", async () => {
    await prisma.group.create({ data: { id: "ig1", boardId: "ib1", name: "分組" } });
    await prisma.item.createMany({
      data: [
        { id: "iPhase", boardId: "ib1", groupId: "ig1", name: "EVT1 階段列" },
        { id: "iChild", boardId: "ib1", groupId: "ig1", parentId: "iPhase", name: "底下的任務" },
        { id: "iOther", boardId: "ib1", groupId: "ig1", name: "別的工作項" },
      ],
    });
    await prisma.budgetPhase.update({ where: { id: "ip1" }, data: { itemId: "iPhase" } });
    await prisma.budget.createMany({ data: [{ phaseId: "ip1", category: "MATERIAL", amount: 600 }, { phaseId: "ip1", category: "LABOUR", amount: 99999 }] });
    await prisma.commitment.createMany({
      data: [
        { itemId: "iPhase", category: "MATERIAL", amount: 100 },
        { itemId: "iChild", category: "MATERIAL", amount: 50 },
        { itemId: "iChild", category: "MATERIAL", amount: 7, settled: true },
        { itemId: "iOther", category: "MATERIAL", amount: 1000 },
      ],
    });
    await prisma.expense.createMany({
      data: [
        { itemId: "iChild", category: "MATERIAL", amount: 30, date: "2027-01-05" },
        { itemId: "iChild", category: "LABOUR", amount: 5000, date: "2027-01-05" },
        { itemId: "iOther", category: "MATERIAL", amount: 2000, date: "2027-01-05" },
      ],
    });
    const n = await loadPhaseBudgetNumbers("ib1", "ip1", prisma);
    expect(n).toMatchObject({ phaseName: "EVT1", linked: true });
    expect(n!.rows.MATERIAL).toEqual({ budget: 600, committed: 150, spent: 30 });
    expect(n!.rows.LABOUR).toBeUndefined();
    const un = await loadPhaseBudgetNumbers("ib1", "ip2", prisma);
    expect(un).toMatchObject({ linked: false });
    expect(await loadPhaseBudgetNumbers("ib1", "不存在", prisma)).toBeNull();
  });
});

describe.skipIf(!url)("追加預算:重新帶入估算不會蓋掉它(整合)", () => {
  const prisma = url ? new PrismaClient({ datasources: { db: { url } } }) : (null as unknown as PrismaClient);
  afterAll(async () => {
    await prisma.board.deleteMany({ where: { id: "ab1" } });
    await prisma.user.deleteMany({ where: { id: "au1" } });
    await prisma.$disconnect();
  });

  const cell = (phaseId: string, category: "MATERIAL" | "TRAVEL") => prisma.budget.findUnique({ where: { phaseId_category: { phaseId, category } } });
  const amount = async (phaseId: string, category: "MATERIAL" | "TRAVEL" = "MATERIAL") => (await cell(phaseId, category))?.amount ?? null;
  /** 送出並核准一張:自動列 + 追加列。immediate = 不用簽核(建立時就是已核准)。 */
  const approve = async (additions: { phaseId: string; category: string; amount: number }[] = [], immediate = false) => {
    const added = buildAdditionLines(additions.map((a) => ({ ...a, name: "追加項目", reason: "原因" })), await loadApprovedCells("ab1", prisma));
    if ("error" in added) throw new Error(added.error);
    const lines = [...(await loadBudgetLines("ab1", prisma)).lines, ...added.lines];
    await prisma.$transaction(async (tx) => {
      const row = await tx.expenseBudgetRequest.create({ data: { boardId: "ab1", status: immediate ? "APPROVED" : "PENDING", lines: lines as object[], total: budgetLinesTotal(lines) } });
      await applyBudgetRequest(tx, row, "au1");
      await tx.expenseBudgetRequest.update({ where: { id: row.id }, data: { status: "APPROVED" } });
    });
    return lines;
  };

  it("追加加在核准預算上;估算沒變不會再列一次,估算改了、拿掉了追加都還在", async () => {
    await prisma.user.create({ data: { id: "au1", name: "追加測試", email: "add-test@example.com", passwordHash: "x" } });
    await prisma.board.create({ data: { id: "ab1", name: "追加測試看板", ownerId: "au1" } });
    await prisma.budgetPhase.createMany({ data: [{ id: "ap1", boardId: "ab1", name: "EVT1", startDate: "2027-01-01", endDate: "2027-03-31", order: 0 }, { id: "ap2", boardId: "ab1", name: "EVT2", startDate: "2027-04-01", endDate: "2027-06-30", order: 1 }] });
    await prisma.budgetEstimate.create({ data: { phaseId: "ap1", category: "MATERIAL", amount: 100_000 } });
    await approve();
    expect(await amount("ap1")).toBe(100_000);

    await approve([{ phaseId: "ap1", category: "MATERIAL", amount: 30_000 }, { phaseId: "ap1", category: "TRAVEL", amount: 5_000 }], true);
    expect(await amount("ap1")).toBe(130_000);
    expect((await cell("ap1", "MATERIAL"))!.note).toBe("由 BOM 表計算");
    expect(await amount("ap1", "TRAVEL")).toBe(5_000);
    expect((await loadBudgetLines("ab1", prisma)).lines).toEqual([]);

    await prisma.budgetEstimate.updateMany({ where: { phaseId: "ap1" }, data: { amount: 120_000 } });
    const changed = await approve();
    expect(changed.map((l) => [l.source, l.amount, l.previous])).toEqual([["MATERIAL", 120_000, 100_000]]);
    expect(await amount("ap1")).toBe(150_000);

    // EVT1 的估算拿掉、EVT2 有新估算:帶入 EVT2 時 EVT1 算出來的部分拿掉,追加的 30,000 留著。
    await prisma.budgetEstimate.deleteMany({ where: { phaseId: "ap1" } });
    await prisma.budgetEstimate.create({ data: { phaseId: "ap2", category: "MATERIAL", amount: 7_000 } });
    await approve();
    expect(await amount("ap1")).toBe(30_000);
    expect(await amount("ap2")).toBe(7_000);
  });
});
