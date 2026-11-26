/**
 * Nút "Gửi sang Quản lý" (bookmarklet) dùng trên DNIS.
 *
 * Người dùng tự đăng nhập DNIS (tự gõ captcha), mở danh sách Văn bản đến rồi bấm nút trên thanh dấu trang.
 * Đoạn mã chạy trong trang DNIS đang mở: đọc chữ trong các dòng bảng (kể cả bảng nằm trong khung/iframe)
 * và các link file đính kèm của từng dòng, mở trang "Nhận văn bản đến từ DNIS" của phần mềm rồi chuyển sang bằng postMessage.
 * Phần mềm không giữ mật khẩu hay phiên đăng nhập DNIS; trang nhận chỉ điền sẵn bảng xem trước, người dùng vẫn bấm Nhập.
 *
 * Trao đổi tin nhắn:
 *   phần mềm → DNIS  { type: READY }                      trang nhận đã mở xong
 *   DNIS → phần mềm  { type: ROWS, rows, files }          rows: chữ từng ô; files[i]: [{ id, name }] link file của dòng i
 *   phần mềm → DNIS  { type: FILES, ids }                 xin tải các file (chỉ của văn bản vừa nhập)
 *   DNIS → phần mềm  { type: FILE, id, name, mime, buf }  hoặc { type: FILE, id, error }, mỗi file một tin
 * DNIS chỉ tải các link chính nó đã tìm thấy (theo số thứ tự id), không tải địa chỉ do phần mềm gửi sang.
 */

export const DNIS_ORIGIN = 'https://dnis.dongnai.gov.vn';
export const MSG = { READY: 'qlcv-dnis-ready', ROWS: 'qlcv-dnis-rows', FILES: 'qlcv-dnis-files', FILE: 'qlcv-dnis-file' };
export const IMPORT_PATH = '/van-ban/nhap-dnis';

/**
 * Mã chạy trên trang DNIS (chuyển thành chuỗi bằng toString). Không được dùng biến bên ngoài hàm,
 * không async/await (để bản build không chèn hàm phụ trợ).
 */
/* eslint-disable no-var */
function dnisSend(APP, PATH, M) {
  var DATE = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
  var FILE_RE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|rtf|zip|rar|7z|jpe?g|png)(\?|#|$)/i;
  var DL_RE = /download|getfile|dinhkem|dinh_kem|attach|taifile|tai_file|viewfile|file\?|fileid/i;
  var rows = [];
  var files = [];
  var links = (window.__qlcvLinks = []);
  var text = function (el) {
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  };
  var walk = function (w) {
    var d;
    try {
      d = w.document;
      if (!d || !d.body) return;
    } catch (e) {
      return;
    }
    var trs = d.querySelectorAll('tr');
    for (var i = 0; i < trs.length; i++) {
      var k = trs[i].children;
      var c = [];
      var at = -1;
      for (var j = 0; j < k.length; j++) {
        var t = text(k[j]);
        if (at < 0 && DATE.test(t)) at = j;
        c.push(t.slice(0, 2000));
      }
      if (at < 0 || c.length < 5) continue;
      // Link file: ở cột Files (sau cột XLC), hoặc bất kỳ link nào có đuôi file. Không mở link trang chi tiết.
      var own = [];
      for (var j2 = 0; j2 < k.length; j2++) {
        var as = k[j2].querySelectorAll('a[href]');
        for (var a = 0; a < as.length; a++) {
          var el = as[a];
          var href = el.href;
          if (!/^https?:/i.test(href) || href.indexOf(w.location.origin) !== 0) continue;
          var label = (text(el) || el.title || el.getAttribute('download') || '').slice(0, 200);
          if (!(FILE_RE.test(href) || FILE_RE.test(label) || (j2 >= at + 4 && DL_RE.test(href)))) continue;
          var dup = false;
          for (var x = 0; x < own.length; x++) if (links[own[x].id].url === href) dup = true;
          if (dup) continue;
          links.push({ url: href, name: label });
          own.push({ id: links.length - 1, name: label || decodeURIComponent(href.split('?')[0].split('/').pop() || '') });
        }
      }
      rows.push(c);
      files.push(own);
    }
    for (var f = 0; f < w.frames.length; f++) walk(w.frames[f]);
  };
  walk(window);
  if (!rows.length) {
    alert('Không thấy bảng văn bản trên trang này.\nHãy mở danh sách "Văn bản đến" trên DNIS rồi bấm lại nút "Gửi sang Quản lý".');
    return;
  }
  window.__qlcvDnis = { type: M.ROWS, v: 2, rows: rows.slice(0, 500), files: files.slice(0, 500) };
  var fileName = function (res, fallback) {
    var cd = res.headers.get('content-disposition') || '';
    var m = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
    var n = '';
    if (m) {
      try {
        n = decodeURIComponent(m[1].trim());
      } catch (e) {
        n = m[1].trim();
      }
    }
    return n || fallback || 'tai-lieu';
  };
  var fetchOne = function (id, reply) {
    var l = links[id];
    if (!l) return Promise.resolve(reply({ type: M.FILE, id: id, error: 'Không có link' }));
    return fetch(l.url, { credentials: 'include' })
      .then(function (res) {
        if (!res.ok) throw new Error('DNIS trả lỗi ' + res.status);
        var mime = (res.headers.get('content-type') || '').split(';')[0];
        if (/text\/html/i.test(mime)) throw new Error('Link mở ra trang web, không phải file');
        var name = fileName(res, l.name);
        return res.arrayBuffer().then(function (buf) {
          if (buf.byteLength > 30 * 1024 * 1024) throw new Error('File lớn hơn 30 MB');
          reply({ type: M.FILE, id: id, name: name, mime: mime, buf: buf }, [buf]);
        });
      })
      .catch(function (e) {
        reply({ type: M.FILE, id: id, error: String((e && e.message) || e) });
      });
  };
  if (!window.__qlcvDnisOn) {
    window.__qlcvDnisOn = 1;
    window.addEventListener('message', function (e) {
      if (e.origin !== APP || !e.data) return;
      var src = e.source;
      var reply = function (msg, transfer) {
        src.postMessage(msg, APP, transfer || []);
      };
      if (e.data.type === M.READY && window.__qlcvDnis) {
        reply(window.__qlcvDnis);
        window.__qlcvDnis = null;
      } else if (e.data.type === M.FILES && e.data.ids && e.data.ids.length) {
        var ids = e.data.ids.slice(0, 200);
        // Tải lần lượt từng file để không làm nặng máy chủ DNIS.
        ids.reduce(function (p, id) {
          return p.then(function () {
            return fetchOne(Number(id), reply);
          });
        }, Promise.resolve());
      }
    });
  }
  var w = window.open(APP + PATH, 'qlcv-dnis');
  if (!w) alert('Trình duyệt đã chặn cửa sổ mới. Hãy cho phép cửa sổ bật lên (popup) với trang DNIS rồi bấm lại.');
}
/* eslint-enable no-var */

/** Địa chỉ javascript: để kéo lên thanh dấu trang. appOrigin = địa chỉ phần mềm đang mở (vd https://quanly.xalocquang.site). */
export function bookmarkletHref(appOrigin) {
  const code = `(${dnisSend.toString()})(${JSON.stringify(appOrigin)},${JSON.stringify(IMPORT_PATH)},${JSON.stringify(MSG)});void 0`;
  return `javascript:${encodeURIComponent(code.replace(/\n\s*/g, '\n'))}`;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Kiểm tra gói dữ liệu nhận được: các dòng (mảng chữ) và link file từng dòng, có giới hạn kích thước. */
export function rowsFromMessage(data) {
  if (!data || data.type !== MSG.ROWS || !Array.isArray(data.rows)) return null;
  const files = Array.isArray(data.files) ? data.files : [];
  return data.rows.slice(0, 500).map((r, i) => ({
    cells: Array.isArray(r) ? r.slice(0, 40).map((c) => str(c, 2000)) : [],
    files: (Array.isArray(files[i]) ? files[i] : [])
      .filter((f) => f && Number.isInteger(f.id))
      .slice(0, 20)
      .map((f) => ({ id: f.id, name: str(f.name, 200) })),
  }));
}

/** Nguồn được phép gửi dữ liệu: DNIS; khi chạy thử trên máy (npm run dev) nhận thêm trang thử ở localhost. */
export function isTrustedSender(origin) {
  if (origin === DNIS_ORIGIN) return true;
  return import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

const EXT_BY_MIME = { 'application/pdf': '.pdf', 'application/msword': '.doc', 'image/jpeg': '.jpg', 'image/png': '.png' };

/**
 * Xin trang DNIS (cửa sổ đã mở trang này) tải các file theo id. Gọi onFile(id, File | null, lỗi) cho từng file.
 * Trả về khi đã nhận đủ hoặc quá thời gian chờ.
 */
export function fetchDnisFiles(opener, ids, onFile, { perFileMs = 90000 } = {}) {
  return new Promise((resolve) => {
    const waiting = new Set(ids);
    let timer;
    const finish = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      for (const id of waiting) onFile(id, null, 'Không nhận được file (trang DNIS đã đóng hoặc mất kết nối)');
      resolve();
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(finish, perFileMs);
    };
    function onMessage(e) {
      if (e.source !== opener || !isTrustedSender(e.origin) || e.data?.type !== MSG.FILE || !waiting.has(e.data.id)) return;
      const { id, error, buf } = e.data;
      waiting.delete(id);
      if (error || !(buf instanceof ArrayBuffer)) {
        onFile(id, null, str(error, 300) || 'Không tải được');
      } else {
        let name = str(e.data.name, 200).replace(/[\\/]/g, '-') || 'tai-lieu';
        const mime = str(e.data.mime, 100);
        const head = new Uint8Array(buf.slice(0, 5));
        const isPdf = String.fromCharCode(...head) === '%PDF-';
        if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += isPdf ? '.pdf' : EXT_BY_MIME[mime] || '';
        onFile(id, new File([buf], name, { type: isPdf ? 'application/pdf' : mime || 'application/octet-stream' }));
      }
      if (waiting.size) arm();
      else finish();
    }
    window.addEventListener('message', onMessage);
    arm();
    opener.postMessage({ type: MSG.FILES, ids }, import.meta.env.DEV ? '*' : DNIS_ORIGIN);
  });
}
