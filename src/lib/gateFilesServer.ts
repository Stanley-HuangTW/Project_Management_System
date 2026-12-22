import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { safeFileName } from "@/shared/lib/bomFiles";

/**
 * 閘門出口條件的附件在磁碟上的存取。寫在 public/uploads/gate/<看板>/ 底下(跟其他附件同一個磁碟區,備份已涵蓋),
 * 不能直接從網址取用:要走 /api/gate-attachments/<id>,先查看板權限。不在 "use server" 檔案裡(匯出會變成對外的 Server Action)。
 */

const PUBLIC_DIR = () => path.join(process.cwd(), "public");

/** 只認自己寫出去的路徑:/uploads/gate/<看板>/<檔名>,不能有 ".."。 */
export function isGateFileUrl(url: string): boolean {
  return /^\/uploads\/gate\/[A-Za-z0-9_-]+\/[^/\\]+$/.test(url) && !url.includes("..");
}

export async function writeGateFile(boardId: string, file: File): Promise<{ url: string; fileName: string; size: number }> {
  if (!/^[A-Za-z0-9_-]+$/.test(boardId)) throw new Error("看板代號不正確");
  const fileName = safeFileName(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());
  const stored = `${Date.now()}-${randomBytes(4).toString("hex")}-${fileName}`;
  const dir = path.join(PUBLIC_DIR(), "uploads", "gate", boardId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, stored), bytes);
  return { url: `/uploads/gate/${boardId}/${stored}`, fileName, size: bytes.length };
}

export async function readGateFile(url: string): Promise<Buffer | null> {
  if (!isGateFileUrl(url)) return null;
  try {
    return await readFile(path.join(PUBLIC_DIR(), url));
  } catch {
    return null;
  }
}

/** 刪磁碟上的檔案(資料庫的列由呼叫端處理)。檔案早就不在不算錯。 */
export async function removeGateFiles(urls: string[]): Promise<void> {
  for (const url of urls) {
    if (!isGateFileUrl(url)) continue;
    try {
      await unlink(path.join(PUBLIC_DIR(), url));
    } catch {
      /* 檔案已經不在了,資料庫那邊的列才是重點 */
    }
  }
}
