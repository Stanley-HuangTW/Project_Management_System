import { redirect } from "next/navigation";

/** 物料採購系統首頁:目前先放料號清單(備料申請做好之後換成「我的備料」)。 */
export default function MaterialsHomePage() {
  redirect("/materials/parts");
}
