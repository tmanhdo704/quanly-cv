import { waitUntil } from '@vercel/functions';

const running = new Set();

/**
 * Việc phụ chạy tiếp sau khi đã trả lời người dùng (gửi Zalo, dọn dữ liệu tạm): bên ngoài chậm hay lỗi cũng không bắt người dùng chờ.
 * Trên Vercel phải báo bằng waitUntil, nếu không hàm bị dừng ngay sau khi trả lời; chạy trên máy thì waitUntil không làm gì.
 */
export function later(promise) {
  const p = Promise.resolve(promise).catch((err) => console.error('Lỗi việc chạy nền:', err));
  running.add(p);
  p.finally(() => running.delete(p));
  waitUntil(p);
}

/** Chờ mọi việc nền xong (dùng trong kiểm thử, lệnh chạy một lần). */
export const backgroundDone = async () => {
  while (running.size) await Promise.all(running);
};
