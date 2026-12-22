import { withWeekday } from "@/shared/lib/weekdayLabel";
import type { DeadlineStage } from "@/lib/todoDeadline";

/** 出口條件期限提醒的內文(階段跟待辦事項一樣:前一天 / 當天 / 逾期)。 */
export function criterionReminderMessage(stage: Exclude<DeadlineStage, 0>, args: { gateName: string; text: string; dueDate: string }): string {
  const what = `閘門「${args.gateName}」的出口條件「${args.text}」`;
  if (stage === 1) return `${what}明天 ${withWeekday(args.dueDate)} 到期`;
  if (stage === 2) return `${what}今天 ${withWeekday(args.dueDate)} 到期`;
  return `${what}已經逾期(期限 ${withWeekday(args.dueDate)}),還沒達成`;
}
