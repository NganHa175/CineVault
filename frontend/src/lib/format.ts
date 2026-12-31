// --- Format: dinh dang tien te & nhan the loai dung chung toan bo UI ---
const vndFormatter = new Intl.NumberFormat("vi-VN");

/** 99000 -> "99.000 VND" (kem don vi). Dung cho moi cho hien thi so tien. */
export function formatVND(amount: number): string {
  return `${vndFormatter.format(amount)} VND`;
}

const GENRE_DISPLAY_LABELS: Record<string, string> = {
  SciFi: "Sci-Fi",
};

/** Hien thi ten the loai than thien tren UI ("SciFi" -> "Sci-Fi") nhung van giu nguyen gia tri khop backend. */
export function formatGenreLabel(genre: string): string {
  return GENRE_DISPLAY_LABELS[genre] ?? genre;
}