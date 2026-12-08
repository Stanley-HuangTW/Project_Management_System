import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { isBomFileUrl, safeFileName } from "@/shared/lib/bomFiles";
import { prisma } from "@/shared/lib/prisma";

/**
 * BOM 檔案附件在磁碟上的存取。檔案寫在 public/uploads/bom/<看板>/ 底下——跟其他附件同一個磁碟區(docker 掛載、
 * 資料庫備份的 uploads 壓縮檔都已經涵蓋),但不能直接從 /uploads/... 網址取用:要走 /api/bom-attachments/<id>,
 * 先查看板權限與預算可見範圍。不在 "use server" 檔案裡:那裡的匯出都會變成對外的 Server Action。
 */

const PUBLIC_DIR = () => path.join(process.cwd(), "public");

/** 寫一個上傳的檔案,回傳要存進資料庫的資訊(url 是相對於 public/ 的路徑)。 */
export async function writeBomFile(boardId: string, file: File): Promise<{ url: string; fileName: string; size: number }> {
  return writeBomBytes(boardId, file.name, Buffer.from(await file.arrayBuffer()));
}

/** 寫一段位元組(例如從 Excel 讀出來的圖片)成 BOM 檔案。 */
export async function writeBomBytes(boardId: string, rawName: string, bytes: Buffer): Promise<{ url: string; fileName: string; size: number }> {
  if (!/^[A-Za-z0-9_-]+$/.test(boardId)) throw new Error("看板代號不正確");
  const fileName = safeFileName(rawName);
  // 時間 + 亂數:同一秒傳兩個同名檔案不會互相蓋掉,也猜不到別人檔案的路徑。
  const stored = `${Date.now()}-${randomBytes(4).toString("hex")}-${fileName}`;
  const dir = path.join(PUBLIC_DIR(), "uploads", "bom", boardId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, stored), bytes);
  return { url: `/uploads/bom/${boardId}/${stored}`, fileName, size: bytes.length };
}

export async function readBomFile(url: string): Promise<Buffer | null> {
  if (!isBomFileUrl(url)) return null;
  try {
    return await readFile(path.join(PUBLIC_DIR(), url));
  } catch {
    return null;
  }
}

/** 刪磁碟上的檔案(資料庫的列由呼叫端處理)。檔案早就不在了不算錯;路徑不在 BOM 檔案的資料夾底下的不碰。 */
export async function removeBomFiles(urls: string[]): Promise<void> {
  for (const url of urls) {
    if (!isBomFileUrl(url)) continue;
    try {
      await unlink(path.join(PUBLIC_DIR(), url));
    } catch {
      /* 檔案已經不在了,資料庫那邊的列才是重點 */
    }
  }
}

/**
 * 列被複製之後,把它們的檔案附件也複製過去:每個檔案在磁碟上另存一份(兩邊各管各的,刪掉一邊不會影響另一邊),
 * 再建新列的附件紀錄(欄位、檔名、上傳者照舊)。idMap:舊列編號 → 新列編號。
 * 檔案在資料庫交易外複製——磁碟寫入沒辦法跟著交易一起回復,寫到一半失敗最多是少幾個附件,列本身已經複製好了。
 * 磁碟上找不到的檔案略過並計入 missing。
 */
export async function copyBomAttachments(boardId: string, idMap: Map<string, string>): Promise<{ copied: number; missing: number }> {
  if (idMap.size === 0) return { copied: 0, missing: 0 };
  const attachments = await prisma.bomAttachment.findMany({
    where: { boardId, bomLineId: { in: [...idMap.keys()] } },
    orderBy: { createdAt: "asc" },
  });
  let copied = 0;
  let missing = 0;
  for (const a of attachments) {
    const lineId = idMap.get(a.bomLineId);
    const bytes = await readBomFile(a.url);
    if (!bytes || !lineId) {
      missing++;
      continue;
    }
    const saved = await writeBomBytes(boardId, a.fileName, bytes);
    await prisma.bomAttachment.create({
      data: { boardId, bomLineId: lineId, columnId: a.columnId, fileName: a.fileName, url: saved.url, size: saved.size, uploaderId: a.uploaderId },
    });
    copied++;
  }
  return { copied, missing };
}
