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
 *   DNIS → phần mềm  { type: ACK }                        đã nhận yêu cầu, đang tải (để phần mềm biết trang DNIS còn nghe)
 *   DNIS → phần mềm  { type: FILE, id, name, mime, buf }  hoặc { type: FILE, id, error }, mỗi file một tin
 * DNIS chỉ tải các link chính nó đã tìm thấy (theo số thứ tự id), không tải địa chỉ do phần mềm gửi sang.
 */

export const DNIS_ORIGIN = 'https://dnis.dongnai.gov.vn';
// Tên tin nhắn có số phiên bản: nút cũ còn nghe trên trang DNIS (chưa tải lại trang) sẽ bỏ qua tin của bản mới.
export const MSG = { READY: 'qlcv-dnis3-ready', ROWS: 'qlcv-dnis3-rows', FILES: 'qlcv-dnis3-files', ACK: 'qlcv-dnis3-ack', FILE: 'qlcv-dnis3-file' };
export const IMPORT_PATH = '/van-ban/nhap-dnis';

/**
 * Mã chạy trên trang DNIS (chuyển thành chuỗi bằng toString). Không được dùng biến bên ngoài hàm,
 * không async/await (để bản build không chèn hàm phụ trợ).
 *
 * DNIS (VNPT iOffice): mỗi dòng <tr id="vb_<mã>"> có sẵn thuộc tính so_ky_hieu, trich_yeu, ngay_van_ban, ngay_den,
 * don_vi_ban_hanh; bảng có nhiều cột ẩn nên không đọc theo thứ tự ô. Nút tải ở cột Files là
 * javascript:allFileDownload(<mã>): trang gọi NEORemoting.getRSet('qlvb.van_ban_den.getFileAttachLst(...)') lấy danh sách
 * { hdd_file, name }, rồi mở smartoffice/jbm/download.jsp cho từng file. Nút làm y như vậy nhưng tải về để chuyển sang.
 * Trang khác (không có thuộc tính trên): đọc chữ các ô đang hiện, link file thường trong dòng.
 */
/* eslint-disable no-var */
function dnisSend(APP, PATH, M) {
  var DATE = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
  var FILE_RE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|rtf|zip|rar|7z|jpe?g|png)(\?|#|$)/i;
  var DL_RE = /download|getfile|dinhkem|dinh_kem|attach|taifile|tai_file|viewfile|file\?|fileid/i;
  var rows = [];
  var files = [];
  var bundles = (window.__qlcvBundles = []); // id → { win, docId } hoặc { links: [{ url, name }] }
  var seenDoc = {};
  var text = function (el) {
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  };
  var hidden = function (w, el) {
    try {
      return w.getComputedStyle(el).display === 'none';
    } catch (e) {
      return false;
    }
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
      var tr = trs[i];
      var g = function (n) {
        return (tr.getAttribute(n) || '').replace(/\s+/g, ' ').trim();
      };
      var docId = /^vb_(\d+)$/.exec(tr.id || '');
      if (docId && (g('so_ky_hieu') || g('trich_yeu'))) {
        if (seenDoc[docId[1]] || hidden(w, tr)) continue;
        seenDoc[docId[1]] = 1;
        var sd = tr.querySelector('td.sodendi') || tr.querySelector('td.hide_td_sodendi');
        rows.push({
          summary: g('trich_yeu'),
          number: g('so_ky_hieu'),
          issuedDate: g('ngay_van_ban'),
          receivedDate: g('ngay_den'),
          issuer: g('don_vi_ban_hanh'),
          arrivalNumber: sd ? (sd.textContent || '').replace(/\s+/g, ' ').trim() : '',
          kind: g('hinh_thuc'),
          dnisId: docId[1],
        });
        var hasFiles = !!tr.querySelector('a[href*="allFileDownload"]') && !!(w.NEORemoting && w.NEORemoting.getRSet);
        if (hasFiles) bundles.push({ win: w, docId: docId[1] });
        files.push(hasFiles ? [{ id: bundles.length - 1, name: 'File đính kèm trên DNIS' }] : []);
        continue;
      }
      if (hidden(w, tr)) continue;
      var k = tr.children;
      var c = [];
      var cellEls = [];
      var at = -1;
      for (var j = 0; j < k.length; j++) {
        if (hidden(w, k[j])) continue;
        var t = text(k[j]);
        if (at < 0 && DATE.test(t)) at = c.length;
        c.push(t.slice(0, 2000));
        cellEls.push(k[j]);
      }
      if (at < 0 || c.length < 5) continue;
      // Link file thường: ở cột Files (sau cột XLC), hoặc link nào có đuôi file. Không mở link trang chi tiết.
      var links = [];
      for (var j2 = 0; j2 < cellEls.length; j2++) {
        var as = cellEls[j2].querySelectorAll('a[href]');
        for (var x = 0; x < as.length; x++) {
          var el = as[x];
          var href = el.href;
          if (!/^https?:/i.test(href) || href.indexOf(w.location.origin) !== 0) continue;
          var label = (text(el) || el.title || el.getAttribute('download') || '').slice(0, 200);
          if (!(FILE_RE.test(href) || FILE_RE.test(label) || (j2 >= at + 4 && DL_RE.test(href)))) continue;
          var dup = false;
          for (var y = 0; y < links.length; y++) if (links[y].url === href) dup = true;
          if (!dup) links.push({ url: href, name: label || decodeURIComponent(href.split('?')[0].split('/').pop() || '') });
        }
      }
      rows.push(c);
      if (links.length) bundles.push({ links: links });
      files.push(links.length ? [{ id: bundles.length - 1, name: links.map(function (l) { return l.name; }).join(', ').slice(0, 200) }] : []);
    }
    for (var f = 0; f < w.frames.length; f++) walk(w.frames[f]);
  };
  walk(window);
  if (!rows.length) {
    alert('Không thấy bảng văn bản trên trang này.\nHãy mở danh sách "Văn bản đến" trên DNIS rồi bấm lại nút "Gửi sang Quản lý".');
    return;
  }
  window.__qlcvDnis = { type: M.ROWS, v: 3, rows: rows.slice(0, 500), files: files.slice(0, 500) };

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
  var download = function (url, name) {
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (ctl) ctl.abort();
    }, 90000);
    return fetch(url, { credentials: 'include', signal: ctl ? ctl.signal : undefined })
      .catch(function (e) {
        throw new Error(name + (e && e.name === 'AbortError' ? ': DNIS không trả file sau 90 giây' : ': không tải được (' + ((e && e.message) || e) + ')'));
      })
      .then(function (res) {
      if (!res.ok) throw new Error(name + ': DNIS trả lỗi ' + res.status);
      var mime = (res.headers.get('content-type') || '').split(';')[0];
      if (/text\/html/i.test(mime)) {
        return res.text().then(function (h) {
          var t = /<title[^>]*>([^<]*)/i.exec(h);
          throw new Error(name + ': DNIS trả về trang web' + (t && t[1].trim() ? ' "' + t[1].trim().slice(0, 80) + '"' : '') + ', không phải file');
        });
      }
      return res.arrayBuffer().then(function (buf) {
        clearTimeout(timer);
        if (buf.byteLength > 30 * 1024 * 1024) throw new Error(name + ': file lớn hơn 30 MB');
        return { name: fileName(res, name), mime: mime, buf: buf };
      });
    })
      .catch(function (e) {
        clearTimeout(timer);
        throw e;
      });
  };
  // Danh sách file của một văn bản DNIS: gọi đúng hàm trang DNIS dùng khi bấm biểu tượng tải file.
  var listDnis = function (b) {
    return new Promise(function (resolve, reject) {
      var w = b.win;
      var timer = setTimeout(function () {
        reject(new Error('DNIS không trả danh sách file'));
      }, 30000);
      var q = 'qlvb.van_ban_den.getFileAttachLst("' + b.docId + '","' + (w.config_sort_file || '') + '")';
      w.NEORemoting.getRSet(q, function (data) {
        clearTimeout(timer);
        var a;
        try {
          a = typeof data === 'string' ? JSON.parse(data) : data;
        } catch (e) {
          try {
            a = new w.Function('return (' + data + ')')();
          } catch (e2) {
            return reject(new Error('Không đọc được danh sách file của DNIS'));
          }
        }
        var B = w.Base64_Coder;
        var base = w.document.baseURI;
        resolve(
          (a || []).map(function (f) {
            var path = String(f.hdd_file || '');
            if (path.indexOf('upload/') < 0) path = B.encode(path);
            var url = 'smartoffice/jbm/download.jsp?5E1XCBS.=' + encodeURIComponent(B.encode(f.name)) + '&5FpXTEW.=' + path + '&TFbm5O..=' + B.encode('tailieudientu');
            return { url: new URL(url, base).href, name: String(f.name || 'tai-lieu') };
          }),
        );
      });
    });
  };
  var fetchBundle = function (id, reply) {
    var b = bundles[id];
    var out = { type: M.FILE, id: id, files: [], errors: [] };
    if (!b) {
      out.errors.push('Không có file');
      return Promise.resolve(reply(out));
    }
    var listP = b.links ? Promise.resolve(b.links) : listDnis(b);
    return listP
      .then(function (list) {
        if (!list.length) out.errors.push('Văn bản không có file đính kèm');
        // Tải lần lượt từng file để không làm nặng máy chủ DNIS.
        return list.slice(0, 20).reduce(function (p, l) {
          return p.then(function () {
            return download(l.url, l.name).then(
              function (f) {
                out.files.push(f);
              },
              function (e) {
                out.errors.push(String((e && e.message) || e));
              },
            );
          });
        }, Promise.resolve());
      })
      .catch(function (e) {
        out.errors.push(String((e && e.message) || e));
      })
      .then(function () {
        reply(
          out,
          out.files.map(function (f) {
            return f.buf;
          }),
        );
      });
  };
  // Mỗi lần bấm nút: gỡ bộ nghe của lần bấm trước (có thể là bản cũ hơn) rồi gắn bộ nghe mới.
  if (window.__qlcvDnisH) window.removeEventListener('message', window.__qlcvDnisH);
  window.__qlcvDnisH = function (e) {
    if (e.origin !== APP || !e.data) return;
    var src = e.source;
    var reply = function (msg, transfer) {
      src.postMessage(msg, APP, transfer || []);
    };
    if (e.data.type === M.READY && window.__qlcvDnis) {
      reply(window.__qlcvDnis);
      window.__qlcvDnis = null;
    } else if (e.data.type === M.FILES && e.data.ids && e.data.ids.length) {
      reply({ type: M.ACK });
      e.data.ids.slice(0, 200).reduce(function (p, id) {
        return p.then(function () {
          return fetchBundle(Number(id), reply);
        });
      }, Promise.resolve());
    }
  };
  window.addEventListener('message', window.__qlcvDnisH);
  var win = window.open(APP + PATH, 'qlcv-dnis');
  if (!win) alert('Trình duyệt đã chặn cửa sổ mới. Hãy cho phép cửa sổ bật lên (popup) với trang DNIS rồi bấm lại.');
}
/* eslint-enable no-var */

/** Địa chỉ javascript: để kéo lên thanh dấu trang. appOrigin = địa chỉ phần mềm đang mở (vd https://quanly.xalocquang.site). */
export function bookmarkletHref(appOrigin) {
  const code = `(${dnisSend.toString()})(${JSON.stringify(appOrigin)},${JSON.stringify(IMPORT_PATH)},${JSON.stringify(MSG)});void 0`;
  return `javascript:${encodeURIComponent(code.replace(/\n\s*/g, '\n'))}`;
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

const RECORD_KEYS = ['summary', 'number', 'issuedDate', 'receivedDate', 'issuer', 'arrivalNumber', 'kind', 'dnisId'];

/**
 * Kiểm tra gói dữ liệu nhận được, có giới hạn kích thước. Mỗi dòng là mảng chữ các ô (trang thường)
 * hoặc bản ghi { summary, number, ... } (DNIS, đọc từ thuộc tính của dòng); files[i]: [{ id, name }].
 */
export function rowsFromMessage(data) {
  if (!data || data.type !== MSG.ROWS || !Array.isArray(data.rows)) return null;
  const files = Array.isArray(data.files) ? data.files : [];
  return data.rows.slice(0, 500).map((r, i) => ({
    item: Array.isArray(r)
      ? r.slice(0, 40).map((c) => str(c, 2000))
      : Object.fromEntries(RECORD_KEYS.map((k) => [k, str(r?.[k], k === 'summary' ? 1000 : 300)])),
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
 * Xin trang DNIS (cửa sổ đã mở trang này) tải file theo id (mỗi id = các file của một văn bản).
 * Gọi onResult(id, File[], lỗi[]) cho từng id; trả về khi đã nhận đủ hoặc quá thời gian chờ.
 */
export function fetchDnisFiles(opener, ids, onResult, { ackMs = 15000, perIdMs = 300000 } = {}) {
  return new Promise((resolve) => {
    const waiting = new Set(ids);
    let timer;
    let acked = false;
    const finish = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      const why = acked
        ? 'Không nhận được file (trang DNIS đã đóng hoặc mất kết nối)'
        : 'Trang DNIS không phản hồi. Hãy tải lại trang DNIS (F5), bấm lại nút "Gửi sang Quản lý" rồi bấm Nhập để lấy file';
      for (const id of waiting) onResult(id, [], [why]);
      resolve();
    };
    const arm = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(finish, ms);
    };
    function onMessage(e) {
      if (e.source !== opener || !isTrustedSender(e.origin)) return;
      if (e.data?.type === MSG.ACK) {
        acked = true;
        return arm(perIdMs);
      }
      if (e.data?.type !== MSG.FILE || !waiting.has(e.data.id)) return;
      acked = true;
      const { id } = e.data;
      waiting.delete(id);
      const errors = (Array.isArray(e.data.errors) ? e.data.errors : []).slice(0, 20).map((x) => str(x, 300));
      const got = (Array.isArray(e.data.files) ? e.data.files : []).slice(0, 20).filter((f) => f?.buf instanceof ArrayBuffer).map(toFile);
      onResult(id, got, errors);
      if (waiting.size) arm(perIdMs);
      else finish();
    }
    window.addEventListener('message', onMessage);
    arm(ackMs);
    opener.postMessage({ type: MSG.FILES, ids }, import.meta.env.DEV ? '*' : DNIS_ORIGIN);
  });
}

function toFile({ name, mime, buf }) {
  let n = str(name, 200).replace(/[\\/]/g, '-') || 'tai-lieu';
  const m = str(mime, 100);
  const isPdf = String.fromCharCode(...new Uint8Array(buf.slice(0, 5))) === '%PDF-';
  if (!/\.[a-z0-9]{2,5}$/i.test(n)) n += isPdf ? '.pdf' : EXT_BY_MIME[m] || '';
  return new File([buf], n, { type: isPdf ? 'application/pdf' : m || 'application/octet-stream' });
}
