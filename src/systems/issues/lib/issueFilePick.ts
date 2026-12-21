import { MAX_ISSUE_FILE_SIZE, MAX_ISSUE_FILES } from "./issueTypes";

/** 挑檔案時先擋掉不行的(空檔、太大、太多),回傳要加進去的與被擋的原因。 */
export function acceptPickedFiles(current: File[], picked: Iterable<File> | ArrayLike<File> | null): { files: File[]; problems: string[] } {
  const files = [...current];
  const problems: string[] = [];
  for (const f of Array.from(picked ?? [])) {
    if (f.size === 0) problems.push(`${f.name}:這個檔案是空的`);
    else if (f.size > MAX_ISSUE_FILE_SIZE) problems.push(`${f.name}:檔案太大了(上限 ${MAX_ISSUE_FILE_SIZE / 1024 / 1024} MB)`);
    else if (files.length >= MAX_ISSUE_FILES) problems.push(`${f.name}:附件太多了(最多 ${MAX_ISSUE_FILES} 個)`);
    else files.push(f);
  }
  return { files, problems };
}
