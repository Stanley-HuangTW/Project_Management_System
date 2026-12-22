/** 把一個時間點寫成台北時間 "YYYY-MM-DD HH:mm:ss"(台灣沒有日光節約,固定 UTC+8;不看伺服器或瀏覽器的時區)。 */
export function taipeiDateTime(at: Date | string | number): string {
  return new Date(new Date(at).getTime() + 8 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
}
