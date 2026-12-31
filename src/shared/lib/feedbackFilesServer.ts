import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { safeFileName } from "./bomFiles";

/**
 * 使用者回報附件在磁碟上的存取。放在 public/uploads/feedback/<回報>/(跟其他附件同一個磁碟區,備份已涵蓋),
 * 直接用網址拿會被 src/proxy.ts 擋掉;只有管理者能經 /api/feedback-attachments/<id> 下載。
 * 不在 "use server" 檔案裡(匯出會變成對外的 Server Action)。
 */

const DIR = () => path.join(process.cwd(), "public", "uploads", "feedback");

const isStoredUrl = (url: string): boolean => /^\/uploads\/feedback\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(url) && !url.includes("..");

export async function writeFeedbackFile(feedbackId: string, file: File): Promise<{ url: string; fileName: string; size: number }> {
  const fileName = safeFileName(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());
  // 磁碟上的檔名只保留副檔名:中文長檔名會超過檔案系統的上限,原名存在資料庫。
  const ext = /\.[A-Za-z0-9]{1,10}$/.exec(fileName)?.[0] ?? "";
  const stored = `${randomBytes(16).toString("hex")}${ext}`;
  const dir = path.join(DIR(), feedbackId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, stored), bytes);
  return { url: `/uploads/feedback/${feedbackId}/${stored}`, fileName, size: bytes.length };
}

export async function readFeedbackFile(url: string): Promise<Buffer | null> {
  if (!isStoredUrl(url)) return null;
  try {
    return await readFile(path.join(process.cwd(), "public", url));
  } catch {
    return null;
  }
}

export async function removeFeedbackFiles(feedbackId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]+$/.test(feedbackId)) return;
  await rm(path.join(DIR(), feedbackId), { recursive: true, force: true });
}
