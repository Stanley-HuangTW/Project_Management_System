"use client";

import { usePathname } from "next/navigation";
import { systemBaseOf, type SystemBase } from "@/shared/lib/helpTopics";

/** 目前畫面所在系統的網址前綴("" 專案管理系統 / "/issues" ISSUE TRACKER / "/materials" 物料採購系統),手冊連結用。 */
export function useSystemBase(): SystemBase {
  return systemBaseOf(usePathname());
}
