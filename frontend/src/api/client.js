export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const WAKE_STATUSES = new Set([0, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Quản trị hệ thống chọn đơn vị đang hỗ trợ: gửi kèm mọi yêu cầu (tài khoản thường máy chủ bỏ qua).
export const UNIT_KEY = 'qlcv.unit';
export const selectedUnit = () => {
  try {
    return localStorage.getItem(UNIT_KEY) || '';
  } catch {
    return '';
  }
};

async function once(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (selectedUnit()) opts.headers['x-unit'] = selectedUnit();
  if (body !== undefined) {
    if (body instanceof FormData) {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  let res;
  try {
    res = await fetch(`/api${url}`, opts);
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    if (res.status === 413 && !data?.error) {
      throw new ApiError(413, 'File đính kèm quá lớn. Bản chạy trên mạng nhận tổng cộng tối đa 4MB mỗi lần gửi; hãy nén hoặc chia nhỏ file.');
    }
    throw new ApiError(res.status, data?.error || `Máy chủ báo lỗi ${res.status}.`, data?.details);
  }
  return data;
}

/**
 * Gọi API. Với GET: nếu máy chủ Render đang ngủ (502/503/504 hoặc mất kết nối) thì tự thử lại
 * trong khoảng 90 giây; `onWaking` được gọi để giao diện báo "máy chủ đang khởi động".
 */
async function request(method, url, body, { onWaking } = {}) {
  const retry = method === 'GET';
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      const data = await once(method, url, body);
      // Thao tác ghi (giao, tiếp nhận, phê duyệt…) xong thì cập nhật ngay số đếm trên thanh bên.
      if (!retry && !url.startsWith('/auth/')) window.dispatchEvent(new Event('counts:refresh'));
      return data;
    } catch (err) {
      if (err.status === 401 && !url.startsWith('/auth/')) window.dispatchEvent(new Event('auth:expired'));
      if (err.status === 428) window.dispatchEvent(new Event('auth:must-change-password'));
      if (!retry || !WAKE_STATUSES.has(err.status) || Date.now() > deadline) {
        if (WAKE_STATUSES.has(err.status) && err.status !== 0) {
          err.message = 'Máy chủ đang khởi động hoặc quá tải, vui lòng thử lại sau ít phút.';
        }
        throw err;
      }
      onWaking?.();
      await sleep(5000);
    }
  }
}

export const api = {
  get: (url, opts) => request('GET', url, undefined, opts),
  post: (url, body) => request('POST', url, body ?? {}),
  patch: (url, body) => request('PATCH', url, body),
  put: (url, body) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
};

export const fileUrl = (id, download = false) => `/api/files/${id}${download ? '?download=1' : ''}`;

/** Ghép query string, bỏ các giá trị rỗng. */
export function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  const str = s.toString();
  return str ? `?${str}` : '';
}
