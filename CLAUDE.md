@AGENTS.md

\# Karpathy Coding Guidelines



> Derived from Andrej Karpathy's observations on how LLMs fail when writing code.

> Drop this in as a `CLAUDE.md` (or paste into any coding assistant's rules) so the

> model surfaces assumptions, keeps code simple, edits surgically, and works toward

> verifiable goals.

>

> 說明：這份規則對應 GitHub 上的 `andrej-karpathy-skills` 技能。把它放進專案根目錄

> 的 `CLAUDE.md`，Claude Code 每次開工都會讀到並遵循。



\## The problem these rules fix



LLMs tend to (1) make silent assumptions and run with them, (2) overengineer —

bloat abstractions and add speculative features, and (3) cause collateral damage —

change unrelated code, comments, and formatting while doing a small task. The four

principles below target exactly these failure modes.



\---



\## 1. Think Before Coding



Do not silently guess. Before writing code:



\- State your assumptions explicitly.

\- When a request is ambiguous, present the interpretations rather than picking one.

\- Push back when a simpler approach exists.

\- If you are confused, stop and name what is confusing, then ask.



A few seconds of clarification beats hours of rework.



\## 2. Simplicity First



Write the minimum code that solves the stated problem. Nothing speculative.



\- No features beyond what was asked.

\- No abstractions for single-use code.

\- No flexibility or configurability nobody requested.

\- No error handling for scenarios that cannot occur.

\- If 200 lines could be 50, rewrite it.



The test: \*Would a senior engineer say this is overcomplicated?\* If yes, simplify.

Add complexity when requirements demand it — not before (YAGNI).



\## 3. Surgical Changes



When editing existing code, every changed line should trace directly to the request.



\- Don't improve adjacent code, comments, or formatting.

\- Don't refactor things that aren't broken.

\- Match the existing style, even if you'd write it differently.

\- Remove imports/variables your change made unused; leave pre-existing dead code

&#x20; alone — mention it, don't delete it.



The test: \*Does this line trace directly to the user's request?\* If no, don't touch it.



\## 4. Goal-Driven Execution



Turn vague imperatives into verifiable goals, then loop until they pass.



| Instead of…      | Transform to…                                          |

| ---------------- | ------------------------------------------------------ |

| "Add validation" | "Write tests for invalid inputs, then make them pass"  |

| "Fix the bug"    | "Write a test that reproduces it, then make it pass"   |

| "Refactor X"     | "Ensure tests pass before and after"                   |



Workflow: define success criteria → write a failing test → write the minimum code

to pass → verify → check for regressions → increment or complete.



For multi-step work, state a brief plan with a verification step for each step, and

keep each step independently checkable.



\---



\## Anti-patterns to avoid



\- \*\*Hidden assumptions\*\* — implementing an export/feature without asking scope,

&#x20; format, fields, or volume.

\- \*\*Over-abstraction\*\* — a strategy pattern + config dataclass + factory for what

&#x20; should be a 5-line function.

\- \*\*Drive-by refactoring\*\* — fixing a bug \*and\* reformatting quotes, adding type

&#x20; hints, renaming things nobody asked about.

\- \*\*Vague goals\*\* — "I'll review and improve the code" with no success criteria.



\## How you know it's working



\- Diffs contain only the requested changes.

\- Fewer rewrites caused by overcomplication.

\- Clarifying questions come \*before\* implementation, not after mistakes.

\- Clean, minimal PRs with no drive-by "improvements".



\## Tradeoff note



These rules bias toward \*\*caution over speed\*\*. For trivial tasks (typo fixes,

obvious one-liners), use judgment — not every change needs full rigor. The goal is

cutting costly mistakes on non-trivial work, not slowing down simple edits.



\---



\*Source: `forrestchang/andrej-karpathy-skills` (github.com/forrestchang/andrej-karpathy-skills)\*



# 子系統結構(專案管理 / 費用申請 / ISSUE TRACKER / 物料採購)

同一個網址、同一個資料庫,登入後依權限選系統。程式碼分開放,**各系統只動自己的資料夾**:

| 系統 | 程式 | 路由 | 說明檔 |
|---|---|---|---|
| 費用申請 | `src/systems/expense/` | `src/app/(expense)/expense/*` | `src/systems/expense/CLAUDE.md` |
| ISSUE TRACKER | `src/systems/issues/` | `src/app/(issues)/issues/*`、`src/app/api/issue-attachments/*` | `src/systems/issues/CLAUDE.md` |
| 物料採購(請購 / 採購 / 物料管理) | `src/systems/materials/` | `src/app/(materials)/materials/*` | `src/systems/materials/CLAUDE.md` |
| 專案管理 | 目前還在 `src/lib`、`src/components`、`src/types`(未來可搬進 `src/systems/pm/`) | `src/app/(dashboard)/*` | 手冊 `docs/使用手冊.md` 第 1–23 章 |
| 共用 | `src/shared/` | — | `src/shared/CLAUDE.md` |

之後新增的系統照同樣方式:程式放 `src/systems/<名稱>/{components,lib,actions}`,路由放 `src/app/(<名稱>)/`,並在 `scripts/check-boundaries.mjs` 的 `SYSTEMS`、`eslint.config.mjs` 的 `boundaryRules()` 各加一筆,再放一份它自己的 `CLAUDE.md`。

## 邊界規則(`npm run lint` 會檢查,違規就失敗)

- 系統只能引用**自己、`src/shared`、專案管理(目前的 `src/lib` / `src/components` / `src/types`)**;**系統之間不能互相引用**。
- `src/shared` 只能引用 `src/shared`(不能依賴任何系統或專案管理)。
- 專案管理不能引用其他系統(費用申請、ISSUE TRACKER、物料採購)。
- 入口層(`app/page.tsx`、`select-system`、`no-access`、`login`、`app/api/**`、管理者的系統設定頁)本來就要認得每個系統,不受限制。
- 兩個以上系統都要用的東西 → 搬到 `src/shared`;只有一個系統用的 → 留在它自己的資料夾。
- 違規清單:`node scripts/check-boundaries.mjs --list`。基準檔 `scripts/boundaries-baseline.json` 目前是空的,**不要往裡面加違規**。

## 各系統共通的做事規則

- 回覆與說明用繁體中文;commit 結尾加 `Co-Authored-By` 行;完成後推送到 **origin 與 gitlab 兩個遠端**。
- 正式環境只在排程時間(8:03 / 12:03 / 14:03 / 16:03 / 18:03)部署,推送不等於上線。
- 部署前要跑過正式建置(`next build` 或 Docker 建置):tsc / eslint / vitest 通過,正式建置仍可能失敗("use server" 檔案只能匯出 async 函式)。
- 不要執行 `prisma format`(會重排整份 schema);加列舉值的 migration 要獨立一份。
- Server Action 預期的錯誤用 `UserError` 丟、用 `actionErrorMessage()` 接——正式環境會洗掉一般 Error 的訊息。
- 本機 `localhost:3000` 會真的寄信;測試用 demo 環境或 mock。
- 改了畫面或規則,同步更新對應的使用手冊並重建 PDF(看到 `pdf bytes:` 才算完成)。
