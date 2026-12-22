import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/** 某一區的檔案不准引用哪些路徑。patterns 同時擋別名(@/…)與相對路徑寫法。 */
function restrict(files, groups, message, ignores = []) {
  return {
    files,
    ignores,
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: groups, message }] }],
    },
  };
}

function boundaryRules() {
  const other = "各系統只能引用自己和共用(src/shared)的程式,不能互相引用。要用的東西兩邊都需要,請搬到 src/shared。";
  return [
    restrict(["src/systems/expense/**"], ["**/systems/issues/**", "**/systems/materials/**"], other),
    restrict(["src/systems/issues/**"], ["**/systems/expense/**", "**/systems/materials/**"], other),
    restrict(["src/systems/materials/**"], ["**/systems/expense/**", "**/systems/issues/**"], other),
    // 共用不能反過來依賴任何系統,也不能依賴還沒拆出來的專案管理(src/lib、src/components、src/types)。
    restrict(
      ["src/shared/**"],
      ["**/systems/**", "@/lib/**", "@/components/**", "@/types/**", "@/app/**"],
      "src/shared 只能引用 src/shared:被它引用的東西得是兩個以上系統共用的。"
    ),
    // 專案管理(目前還在 src/lib、src/components、src/types 與 (dashboard) 路由)不能引用其他系統。
    // 系統設定頁是入口層,要放各系統自己的設定卡片,所以例外。
    restrict(
      ["src/lib/**", "src/components/**", "src/types/**", "src/app/(dashboard)/**"],
      ["**/systems/**"],
      "專案管理的程式不能引用其他系統(費用申請、ISSUE TRACKER、物料採購)。要共用的東西請搬到 src/shared。",
      ["src/app/(dashboard)/settings/page.tsx"]
    ),
  ];
}

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // 子系統邊界(完整規則與說明見 scripts/check-boundaries.mjs,npm run lint 會一併跑它):
  // 這裡讓編輯器與 eslint 當場就看得到違規。relative import 與動態 import 由那支腳本補抓。
  ...boundaryRules(),
  {
    // Runs directly via `node server.js`, outside the TS/bundler pipeline —
    // require() is the correct syntax here, not an import to migrate away from.
    files: ["server.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
