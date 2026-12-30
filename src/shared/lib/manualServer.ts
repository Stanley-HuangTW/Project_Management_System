import { readFile, stat } from "fs/promises";
import path from "path";
import { parseManual, renderManualHtml, type Manual } from "@/shared/lib/manual";

const DOCS_DIR = path.join(process.cwd(), "docs");
/** 各系統自己的手冊:專案管理系統(pm)、費用申請系統(expense)、ISSUE TRACKER(issues)、物料採購系統(materials)。 */
export type ManualKind = "pm" | "expense" | "issues" | "materials";
const MANUAL_FILES: Record<ManualKind, string> = {
  pm: path.join(DOCS_DIR, "使用手冊.md"),
  expense: path.join(DOCS_DIR, "費用申請系統使用手冊.md"),
  issues: path.join(DOCS_DIR, "ISSUE-TRACKER使用手冊.md"),
  materials: path.join(DOCS_DIR, "物料採購系統使用手冊.md"),
};
export const MANUAL_IMAGES_DIR = path.join(DOCS_DIR, "manual-images");
/** 各系統的使用導覽動畫(一頁自給自足的 HTML,同一套播放器),見 api/manual/tour。 */
export const TOUR_FILES: Record<ManualKind, string> = {
  pm: path.join(DOCS_DIR, "manual-tour.html"),
  issues: path.join(DOCS_DIR, "issues-tour.html"),
  expense: path.join(DOCS_DIR, "expense-tour.html"),
  materials: path.join(DOCS_DIR, "materials-tour.html"),
};

/** 這個系統的導覽做好了沒:還沒有檔案,手冊頁就不顯示入口。 */
export async function hasTour(kind: ManualKind): Promise<boolean> {
  try {
    await stat(TOUR_FILES[kind]);
    return true;
  } catch {
    return false;
  }
}

export type LoadedManual = {
  manual: Manual;
  introHtml: string;
  legendHtml: string;
  /** 章節 id → 該章的 HTML。 */
  chapterHtml: Map<string, string>;
};

const cache: Partial<Record<ManualKind, { mtimeMs: number; loaded: LoadedManual }>> = {};

/** 讀 docs 底下的手冊並轉成網頁用的資料;檔案沒改就用記憶體裡的那份。找不到檔案回 null。 */
export async function loadManual(kind: ManualKind = "pm"): Promise<LoadedManual | null> {
  const file = MANUAL_FILES[kind];
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(file)).mtimeMs;
  } catch {
    return null;
  }
  const hit = cache[kind];
  if (hit && hit.mtimeMs === mtimeMs) return hit.loaded;

  const manual = parseManual(await readFile(file, "utf8"));
  const loaded: LoadedManual = {
    manual,
    introHtml: renderManualHtml(manual.intro),
    legendHtml: renderManualHtml(manual.legend),
    chapterHtml: new Map(manual.chapters.map((c) => [c.id, renderManualHtml(c.markdown)])),
  };
  cache[kind] = { mtimeMs, loaded };
  return loaded;
}
