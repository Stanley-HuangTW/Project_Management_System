import type { ChatBoardRefs } from "@/lib/chatTypes";

/** 備註輸入框「#」選單裡的一筆(形狀同 RefTextarea 的 RefCandidate)。 */
export type NoteRefCandidate = { kind: "item" | "risk"; id: string; label: string; sub: string };

/**
 * 備註裡 # 可以引用的:這個看板的工作項(同名的前面加 WBS 代號分得開)與風險 / 議題 / 問題(同名或跟工作項同名的加類別)。
 * 清單來自對話的 # 引用(伺服器已經擋掉看不到的工作項),這裡只轉成輸入框要的形狀。
 */
export function noteRefCandidates(refs: ChatBoardRefs): NoteRefCandidate[] {
  const itemNames = new Map<string, number>();
  for (const i of refs.items) itemNames.set(i.name, (itemNames.get(i.name) ?? 0) + 1);
  const riskTitles = new Map<string, number>();
  for (const r of refs.risks) riskTitles.set(r.title, (riskTitles.get(r.title) ?? 0) + 1);
  const kindLabel = (r: ChatBoardRefs["risks"][number]) => (r.mantisId != null ? "問題" : r.kind === "ISSUE" ? "議題" : "風險");
  const risks = refs.risks.map((r): NoteRefCandidate => ({
    kind: "risk",
    id: r.id,
    label: (riskTitles.get(r.title) ?? 0) > 1 || itemNames.has(r.title) ? `${r.title}(${kindLabel(r)})` : r.title,
    sub: kindLabel(r),
  }));
  const items = refs.items.map((i): NoteRefCandidate => ({
    kind: "item",
    id: i.id,
    label: (itemNames.get(i.name) ?? 0) > 1 ? `${i.wbsCode} ${i.name}`.trim() : i.name,
    sub: i.wbsCode ? `工作項 ${i.wbsCode}` : "工作項",
  }));
  return [...risks, ...items];
}
