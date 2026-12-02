// --- Format: dinh dang tien te dung chung toan bo UI ---
const vndFormatter = new Intl.NumberFormat("vi-VN");

/** 99000 -> "99.000 VND" (kem don vi). Dung cho moi cho hien thi so tien. */
export function formatVND(amount: number): string {
  return `${vndFormatter.format(amount)} VND`;
}