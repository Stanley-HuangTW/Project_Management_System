// 子系統邊界檢查:費用申請 / ISSUE TRACKER / 物料採購各自只能引用自己和共用的程式,
// 彼此之間不能互相引用。
//
//   node scripts/check-boundaries.mjs                 檢查,有「新的」違規就失敗(退出碼 1)
//   node scripts/check-boundaries.mjs --list          列出目前所有違規(含基準裡已有的)
//   node scripts/check-boundaries.mjs --update-baseline   把目前的違規記成新的基準
//
// 基準 scripts/boundaries-baseline.json 是「已知、還沒清掉的違規」:只准變少,不准變多。
// 搬檔案之後路徑會變,用 --update-baseline 重新記一次,並確認違規的數量沒有增加。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(repo, "src");
const baselineFile = path.join(repo, "scripts", "boundaries-baseline.json");

// 每個系統「自己」的程式放哪裡(新位置在前,搬家之前的舊位置在後,搬完之後可以刪掉舊的)。
// 沒列在這裡的,一律算 core(專案管理 + 共用,還沒拆開)。
const SYSTEMS = {
  expense: [
    /^systems\/expense\//,
    /^app\/\(expense\)\//,
    /^components\/expense\//,
    /^lib\/expense[A-Za-z]*\.(test\.)?tsx?$/,
    /^lib\/actions\/expense\.ts$/,
  ],
  issues: [
    /^systems\/issues\//,
    /^app\/\(issues\)\//,
    /^app\/api\/issue-attachments\//,
    /^components\/issues\//,
    /^components\/settings\/Issue[A-Za-z]*\.(test\.)?tsx?$/,
    /^lib\/issue[A-Za-z]*\.(test\.)?tsx?$/,
    /^lib\/actions\/issue[A-Za-z]*\.ts$/,
  ],
  materials: [/^systems\/materials\//, /^app\/\(materials\)\//],
};

// 入口層(選系統、登入、首頁分流、共用的 API 路由,以及管理者的「系統設定」頁——要放每個系統自己的設定卡片):
// 本來就要認得每個系統,所以不受限制。
const SHELL = [
  /^app\/(page|layout)\.tsx$/,
  /^app\/(select-system|no-access|login|forgot-password|reset-password|oauth|\.well-known)\//,
  /^app\/api\/(?!issue-attachments\/)/,
  /^proxy\.(test\.)?ts$/,
  /^app\/\(dashboard\)\/settings\/page\.tsx$/,
];

function systemOf(rel) {
  if (SHELL.some((p) => p.test(rel))) return "shell";
  if (/^shared\//.test(rel)) return "shared";
  for (const [name, patterns] of Object.entries(SYSTEMS)) if (patterns.some((p) => p.test(rel))) return name;
  return "core";
}

// 允許:自己 → 自己、任何系統 → core、core → core。不允許:系統 ↔ 系統、core → 系統。
function allowed(from, to) {
  if (from === "shell") return true;
  if (from === "shared") return to === "shared"; // 共用不能反過來依賴任何系統,也不能依賴還沒拆出來的專案管理
  return from === to || to === "core" || to === "shared";
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const toRel = (abs) => path.relative(src, abs).replace(/\\/g, "/");

function resolveTarget(fromAbs, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(src, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromAbs), spec);
  else return null;
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), path.join(base, "index.tsx"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["']([^"']+)["']/g;

export function findViolations() {
  const found = [];
  for (const file of walk(src)) {
    const from = systemOf(toRel(file));
    const text = fs.readFileSync(file, "utf8");
    let m;
    while ((m = IMPORT_RE.exec(text))) {
      const target = resolveTarget(file, m[1]);
      if (!target) continue;
      const to = systemOf(toRel(target));
      if (!allowed(from, to)) found.push({ from, to, key: `${toRel(file)} > ${toRel(target)}` });
    }
  }
  return found;
}

const args = new Set(process.argv.slice(2));
const violations = findViolations();
const keys = [...new Set(violations.map((v) => v.key))].sort();

const byPair = {};
for (const v of violations) byPair[`${v.from} → ${v.to}`] = (byPair[`${v.from} → ${v.to}`] ?? 0) + 1;
const summary = Object.entries(byPair).map(([k, n]) => `${k}:${n}`).join("  ") || "沒有違規";

if (args.has("--update-baseline")) {
  fs.writeFileSync(baselineFile, JSON.stringify(keys, null, 2) + "\n");
  console.log(`基準已更新:${keys.length} 筆違規(${summary})`);
  process.exit(0);
}

if (args.has("--list")) {
  for (const k of keys) console.log(k);
  console.log(`\n共 ${keys.length} 筆(${summary})`);
  process.exit(0);
}

const baseline = new Set(fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, "utf8")) : []);
const fresh = keys.filter((k) => !baseline.has(k));
const cleared = [...baseline].filter((k) => !keys.includes(k));

if (fresh.length > 0) {
  console.error("子系統邊界:出現新的跨系統引用——各系統只能引用自己和共用的程式:");
  for (const k of fresh) console.error("  " + k);
  console.error("\n要引用的東西如果兩個系統都需要,請移到共用;如果是已知的違規要先記下來,用 --update-baseline。");
  process.exit(1);
}
console.log(`子系統邊界 OK(目前已知違規 ${baseline.size - cleared.length} 筆,${summary})` + (cleared.length ? `;其中 ${cleared.length} 筆已清掉,可以用 --update-baseline 更新基準` : ""));
