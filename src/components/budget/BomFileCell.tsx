"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Paperclip, X } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { formatFileSize, isPreviewableImage } from "@/shared/lib/bomFiles";

export type BomFileRef = { id: string; fileName: string; size: number };

const fileUrl = (id: string) => `/api/bom-attachments/${id}`;

/**
 * BOM 「檔案附件」欄位的一格:列出這一格的檔案、可以上傳(一次選多個)與刪除。
 * 圖片(png / jpg / gif / webp)顯示縮圖,點縮圖在視窗裡看大圖(同一格的圖片可以用左右鍵 / 箭頭換張);
 * 其他檔案(PDF、Office…)點檔名開啟或下載。
 * 檔案是另外上傳的,不跟整列的「離開這一列才送出」綁在一起——選好檔案就傳,傳完這一格馬上多一個。
 * 這一列還沒存過(空白列)沒有地方掛檔案,先提醒。
 */
export function BomFileCell({
  columnId,
  columnName,
  files,
  canEdit,
  saved,
  flagged,
  onUpload,
  onDelete,
}: {
  columnId: string;
  columnName: string;
  files: BomFileRef[];
  canEdit: boolean;
  /** 這一列已經存在(有 id):空白列沒辦法掛檔案。 */
  saved: boolean;
  /** 必填卻沒有檔案:標成黃色。 */
  flagged: boolean;
  onUpload: (file: File) => Promise<boolean>;
  onDelete: (file: BomFileRef) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /** 正在看大圖的那個檔案(id);null = 沒開。 */
  const [previewId, setPreviewId] = useState<string | null>(null);
  const images = files.filter((f) => isPreviewableImage(f.fileName));
  const previewIndex = previewId ? images.findIndex((f) => f.id === previewId) : -1;
  const preview = previewIndex >= 0 ? images[previewIndex] : null;

  async function pick(list: FileList | null) {
    if (!list || list.length === 0) return;
    setBusy(true);
    try {
      for (const file of Array.from(list)) {
        if (!(await onUpload(file))) break; // 失敗的原因已經顯示給使用者了,後面的不用再傳
      }
    } finally {
      setBusy(false);
    }
  }

  function step(delta: number) {
    if (images.length < 2 || previewIndex < 0) return;
    setPreviewId(images[(previewIndex + delta + images.length) % images.length].id);
  }

  return (
    <div
      data-bom-file-cell={columnId}
      className={`flex flex-wrap items-center gap-1 rounded px-1 py-0.5${flagged ? " ring-1 ring-amber-400 bg-amber-50 dark:bg-amber-950/30" : ""}`}
    >
      {files.map((f) =>
        isPreviewableImage(f.fileName) ? (
          <span key={f.id} data-bom-file={f.id} data-bom-file-image className="group/thumb relative">
            <button
              type="button"
              onClick={() => setPreviewId(f.id)}
              title={`${f.fileName}(${formatFileSize(f.size)})・點一下看大圖`}
              aria-label={`預覽 ${f.fileName}`}
              className="block overflow-hidden rounded border border-neutral-200 hover:ring-2 hover:ring-blue-400 dark:border-neutral-700"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- 附件由 API 路由出(要驗權限),不走 next/image 的最佳化 */}
              <img src={fileUrl(f.id)} alt={f.fileName} loading="lazy" className="h-12 w-12 object-cover" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => void onDelete(f)}
                disabled={busy}
                aria-label={`刪除檔案 ${f.fileName}`}
                data-bom-file-delete
                className="absolute -right-1 -top-1 hidden rounded-full bg-white p-0.5 text-neutral-500 shadow group-hover/thumb:block hover:text-red-600 disabled:opacity-40 dark:bg-neutral-900"
              >
                <X size={11} />
              </button>
            )}
          </span>
        ) : (
          <span
            key={f.id}
            data-bom-file={f.id}
            className="flex max-w-[11rem] items-center gap-0.5 rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer" title={`${f.fileName}(${formatFileSize(f.size)})`} className="min-w-0 truncate hover:text-blue-700 hover:underline dark:hover:text-blue-300">
              {f.fileName}
            </a>
            {canEdit && (
              <button type="button" onClick={() => void onDelete(f)} disabled={busy} aria-label={`刪除檔案 ${f.fileName}`} data-bom-file-delete className="shrink-0 text-neutral-400 hover:text-red-600 disabled:opacity-40">
                <X size={11} />
              </button>
            )}
          </span>
        )
      )}
      {canEdit &&
        (saved ? (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              title={`上傳檔案到「${columnName}」(可以一次選好幾個)`}
              aria-label={`上傳檔案到${columnName}`}
              data-bom-file-add
              className="flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-xs text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 disabled:opacity-40 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
            >
              <Paperclip size={12} /> {busy ? "上傳中..." : files.length === 0 ? "上傳" : ""}
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              data-bom-file-input
              onChange={(e) => {
                const list = e.target.files;
                void pick(list).finally(() => {
                  e.target.value = "";
                });
              }}
            />
          </>
        ) : (
          <span className="text-xs text-neutral-400 dark:text-neutral-500">先存這一列</span>
        ))}
      {!canEdit && files.length === 0 && <span className="text-xs text-neutral-300 dark:text-neutral-600">—</span>}

      {preview && (
        // 視窗是畫在 body 底下,但 React 的事件還是會往上傳給這一列(點擊選取、方向鍵移動儲存格……):在這裡擋住。
        <div
          className="contents"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
        <Modal open onOpenChange={(open) => !open && setPreviewId(null)} title={preview.fileName} size="xl">
          <div
            data-bom-preview
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") step(-1);
              else if (e.key === "ArrowRight") step(1);
            }}
            className="space-y-3 outline-none"
          >
            <div className="relative flex items-center justify-center rounded-md bg-neutral-100 dark:bg-neutral-800">
              {/* eslint-disable-next-line @next/next/no-img-element -- 同上 */}
              <img src={fileUrl(preview.id)} alt={preview.fileName} className="max-h-[65vh] max-w-full object-contain" />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => step(-1)}
                    aria-label="上一張"
                    data-bom-preview-prev
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white hover:bg-black/60"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => step(1)}
                    aria-label="下一張"
                    data-bom-preview-next
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white hover:bg-black/60"
                  >
                    <ChevronRight size={18} />
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <span>
                {formatFileSize(preview.size)}
                {images.length > 1 ? `・${previewIndex + 1} / ${images.length}` : ""}
              </span>
              <a
                href={fileUrl(preview.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
              >
                <ExternalLink size={12} /> 在新分頁開啟 / 下載
              </a>
            </div>
          </div>
        </Modal>
        </div>
      )}
    </div>
  );
}
