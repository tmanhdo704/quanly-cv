/**
 * Ghi nhớ dữ liệu GET vừa tải (trong bộ nhớ của trang, không lưu xuống máy) để mở lại mục đã xem thì hiện ngay,
 * trong lúc bản mới được tải ngầm (xem useApi).
 *
 * Thao tác ghi, đăng nhập, đăng xuất, hết phiên đều xoá sạch: không hiện lại số liệu cũ sau khi vừa sửa,
 * không để người đăng nhập sau thấy dữ liệu của người trước.
 */
const MAX_AGE_MS = 10 * 60_000;
const MAX_ITEMS = 60;

const items = new Map(); // url → { at, data }
let generation = 0;

/** Lấy trước khi gọi API, đưa lại cho `remember`: dữ liệu hỏi từ trước lần xoá gần nhất thì không được ghi nhớ. */
export const cacheGeneration = () => generation;

export function recall(url) {
  const hit = items.get(url);
  return hit && Date.now() - hit.at < MAX_AGE_MS ? hit.data : null;
}

export function remember(url, data, gen) {
  if (gen !== generation) return;
  items.delete(url);
  items.set(url, { at: Date.now(), data });
  if (items.size > MAX_ITEMS) items.delete(items.keys().next().value);
}

export const forgetOne = (url) => items.delete(url);

export function forgetAll() {
  generation += 1;
  items.clear();
}
