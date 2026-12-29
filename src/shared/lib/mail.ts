import { prisma } from "@/shared/lib/prisma";
import nodemailer from "nodemailer";

let transporter: ReturnType<typeof nodemailer.createTransport> | null | undefined;

function getTransporter() {
  if (transporter !== undefined) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASSWORD) {
    transporter = null;
    return transporter;
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
  return transporter;
}

/** 寄件信箱(SMTP)有沒有設定好;沒設定的話任何信都寄不出去。 */
export const mailConfigured = (): boolean => getTransporter() !== null;

/** 收件人(可以是逗號分隔的好幾個)裡拿掉停用帳號的 Email;查不到資料庫時照原樣寄。 */
export async function withoutSuspended(to: string): Promise<string> {
  const addresses = to.split(",").map((a) => a.trim()).filter(Boolean);
  if (addresses.length === 0) return to;
  try {
    const suspended = await prisma.user.findMany({
      where: { suspendedAt: { not: null }, email: { in: addresses.map((a) => a.toLowerCase()) } },
      select: { email: true },
    });
    const skip = new Set(suspended.map((u) => u.email.toLowerCase()));
    return addresses.filter((a) => !skip.has(a.toLowerCase())).join(", ");
  } catch (err) {
    console.error("查停用帳號失敗,照原收件人寄:", err);
    return to;
  }
}

/**
 * 寄信,並且說得出結果。
 *
 * 通知那條路刻意吞掉失敗(寄不出去不該讓使用者的操作跟著失敗),但週報
 * 要能回報「到底寄出去了沒」—— 排程跑完只回一句成功、信卻沒寄出,那比
 * 沒有寄更糟。
 */
export async function sendMailChecked(
  to: string,
  subject: string,
  text: string
): Promise<{ ok: boolean; reason?: string }> {
  const t = getTransporter();
  if (!t) return { ok: false, reason: "SMTP 未設定" };

  // 停用帳號不寄信(所有系統的信都經過這裡)。回 ok:不是寄送失敗,不需要重試。
  const recipients = await withoutSuspended(to);
  if (recipients === "") return { ok: true };

  try {
    await t.sendMail({
      from: {
        name: process.env.SMTP_FROM_NAME || "Project Management System",
        address: process.env.SMTP_FROM || process.env.SMTP_USER || "",
      },
      to: recipients,
      subject,
      text,
    });
    return { ok: true };
  } catch (err) {
    console.error("寄送 Email 通知失敗:", err);
    return { ok: false, reason: err instanceof Error ? err.message : "寄送失敗" };
  }
}

/** 寄不出去不會讓呼叫端跟著失敗 —— 通知都走這一支。 */
export async function sendMail(to: string, subject: string, text: string) {
  await sendMailChecked(to, subject, text);
}
