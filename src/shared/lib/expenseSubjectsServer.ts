import { prisma } from "@/shared/lib/prisma";
import { defaultSubjectDefs, normalizeSubjects, type ExpenseSubjectType, type SubjectDef } from "@/shared/lib/expenseSubjects";

const TYPES: ExpenseSubjectType[] = ["PROTO", "EQUIPMENT", "TOOLING", "THIRD_PARTY", "TRAVEL"];

/**
 * 每一類費用(A–E)可以選的會計科目:費用申請系統設定頁存的(ExpenseTypeConfig.subjects,空的也算設定);
 * 沒存過就用預設清單。專案管理系統的 NRE 報價單與費用申請系統共用。
 */
export async function loadAllSubjectDefs(): Promise<Record<ExpenseSubjectType, SubjectDef[]>> {
  const rows = await prisma.expenseTypeConfig.findMany({ select: { type: true, subjects: true } });
  const out = {} as Record<ExpenseSubjectType, SubjectDef[]>;
  for (const type of TYPES) {
    const row = rows.find((r) => r.type === type);
    out[type] = row?.subjects !== null && row?.subjects !== undefined ? normalizeSubjects(row.subjects) : defaultSubjectDefs(type);
  }
  return out;
}

export async function loadSubjectDefs(type: ExpenseSubjectType): Promise<SubjectDef[]> {
  return (await loadAllSubjectDefs())[type];
}
