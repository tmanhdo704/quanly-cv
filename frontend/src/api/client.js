import { forgetAll, forgetOne } from './cache.js';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// File đính kèm: mỗi file tối đa 10MB. Vercel chỉ nhận ~4,5MB mỗi lần gọi nên file lớn được chia mảnh ≤ 3MB (xem attachFiles).
export const MAX_FILE_MB = 10;
export const MAX_FILES = 10;
export const UPLOAD_HINT = `PDF, Word, Excel, ảnh… tối đa ${MAX_FILES} file, mỗi file không quá ${MAX_FILE_MB}MB.`;
const CHUNK_BYTES = 3 * 1024 * 1024;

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
    } else if (body instanceof Blob) {
      opts.headers['Content-Type'] = 'application/octet-stream';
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
      throw new ApiError(413, `File đính kèm quá lớn. Mỗi file tối đa ${MAX_FILE_MB}MB; hãy nén hoặc chia nhỏ file.`);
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
  // Ghi xong thì xoá dữ liệu ghi nhớ; tải mảnh file không đổi gì, đọc thông báo chỉ đổi danh sách thông báo.
  const forget = () => {
    if (retry || url.startsWith('/uploads')) return;
    if (url.startsWith('/notifications')) forgetOne('/notifications'); // số trên chuông: nơi gọi tự phát notifications:changed
    else forgetAll();
  };
  for (;;) {
    try {
      const data = await once(method, url, body);
      forget();
      // Thao tác ghi (giao, tiếp nhận, phê duyệt…) xong thì cập nhật ngay số đếm trên thanh bên.
      if (!retry && !url.startsWith('/auth/') && !url.startsWith('/uploads') && !url.startsWith('/notifications')) window.dispatchEvent(new Event('counts:refresh'));
      return data;
    } catch (err) {
      // Lỗi giữa chừng vẫn có thể đã ghi được một phần.
      forget();
      if (err.status === 401) forgetAll();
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

/** Kiểm tra file chọn từ máy trước khi gửi: báo ngay nếu quá nhiều file hoặc có file quá cỡ. Ném ApiError, không trả giá trị. */
export function checkFiles(files) {
  if (files.length > MAX_FILES) throw new ApiError(0, `Chọn tối đa ${MAX_FILES} file mỗi lần gửi (đang chọn ${files.length}).`);
  const mb = (n) => (n / 1024 / 1024).toFixed(1).replace('.', ',');
  const big = files.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
  if (big) throw new ApiError(0, `File "${big.name}" nặng ${mb(big.size)}MB, vượt quá ${MAX_FILE_MB}MB. Hãy nén hoặc chia nhỏ file.`);
}

async function uploadInChunks(file) {
  const start = await api.post('/uploads', { name: file.name, size: file.size, mime: file.type || undefined });
  for (let i = 0, off = 0; off < file.size; i += 1, off += start.partSize) {
    const part = file.slice(off, off + start.partSize);
    for (let attempt = 1; ; attempt += 1) {
      try {
        await request('PUT', `/uploads/${start.uploadId}/${i}`, part);
        break;
      } catch (err) {
        // Chỉ thử lại khi lỗi mạng hoặc máy chủ báo tạm thời; lỗi khác báo ngay.
        if (attempt >= 3 || !(err.status === 0 || WAKE_STATUSES.has(err.status))) {
          throw new ApiError(err.status, `Tải file "${file.name}" lên bị lỗi: ${err.message}`);
        }
        await sleep(1500 * attempt);
      }
    }
  }
  return start.uploadId;
}

/**
 * Thêm các file vào FormData để gửi lên API. File nhỏ (tổng ≤ 3MB) đi thẳng trong form;
 * file còn lại được tải lên theo từng mảnh trước rồi gắn mã vào trường `uploadIds`.
 * Gọi bên trong hàm async (có thể mất vài giây với file lớn).
 */
export async function attachFiles(fd, files, field = 'files') {
  checkFiles(files);
  let direct = CHUNK_BYTES;
  for (const f of files) {
    if (f.size <= direct) {
      fd.append(field, f);
      direct -= f.size;
    } else {
      fd.append('uploadIds', await uploadInChunks(f));
    }
  }
  return fd;
}

export const fileUrl = (id, download = false) => `/api/files/${id}${download ? '?download=1' : ''}`;

/** Ghép query string, bỏ các giá trị rỗng. */
export function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, v);
  const str = s.toString();
  return str ? `?${str}` : '';
}
