import Link from "next/link";
import { qrPath } from "@/systems/issues/lib/qr";

/**
 * 回報新案件頁上方:電腦上顯示 QR Code,讓登記人用手機掃了直接開「手機快速回報」;
 * 手機(窄畫面)上掃不到自己的螢幕,改顯示連結。
 */
export function QuickReportQr({ url }: { url: string }) {
  const { size, path } = qrPath(url);
  return (
    <div className="mb-4">
      <div className="hidden items-center gap-4 rounded-md border border-neutral-200 bg-white p-3 md:flex dark:border-neutral-700 dark:bg-neutral-900" data-testid="quick-qr-card">
        {/* QR 一定要黑格白底,深色模式也不換色,不然相機讀不到。 */}
        <svg viewBox={`0 0 ${size} ${size}`} width={132} height={132} shapeRendering="crispEdges" role="img" aria-label="手機快速回報的 QR Code" className="shrink-0 rounded" data-testid="quick-qr" data-url={url}>
          <rect width={size} height={size} fill="#ffffff" />
          <path d={path} fill="#000000" />
        </svg>
        <div>
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">用手機掃描,直接開「手機快速回報」</p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">大按鈕、可以直接拍照。手機還沒登入的話,登入後會直接到快速回報頁。</p>
          <Link href="/issues/new/quick" className="mt-2 inline-block text-xs text-blue-700 hover:underline dark:text-blue-400" data-testid="to-quick-form-desktop">
            或在這台裝置開啟 →
          </Link>
        </div>
      </div>
      <p className="text-sm md:hidden">
        <Link href="/issues/new/quick" className="text-blue-700 hover:underline dark:text-blue-400" data-testid="to-quick-form">
          在現場用手機回報?改用手機快速版(大按鈕、直接拍照) →
        </Link>
      </p>
    </div>
  );
}
