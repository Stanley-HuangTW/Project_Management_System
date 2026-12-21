import { uploadIssueFile } from "@/systems/issues/actions/issueAttachments";
import { actionErrorMessage } from "@/shared/lib/userError";

/**
 * 案件建好之後,把挑好的檔案一個一個傳上去(案件編號要等送出才有)。
 * 回傳沒傳成功的清單(「檔名:原因」),案件已經建立,所以失敗的只提醒、不退回。
 */
export async function uploadFilesToCase(caseId: string, files: File[]): Promise<string[]> {
  const failed: string[] = [];
  for (const f of files) {
    try {
      const fd = new FormData();
      fd.append("file", f);
      const r = await uploadIssueFile(caseId, fd);
      if (r.error) failed.push(`${f.name}:${r.error}`);
    } catch (err) {
      failed.push(`${f.name}:${actionErrorMessage(err, "上傳失敗")}`);
    }
  }
  return failed;
}
