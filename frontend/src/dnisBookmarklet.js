/**
 * Nút "Gửi sang Quản lý" (bookmarklet) dùng trên DNIS.
 *
 * Người dùng tự đăng nhập DNIS (tự gõ captcha), mở danh sách Văn bản đến rồi bấm nút trên thanh dấu trang.
 * Đoạn mã chạy trong trang DNIS đang mở: đọc chữ trong các dòng bảng (kể cả bảng nằm trong khung/iframe),
 * mở trang "Nhận văn bản đến từ DNIS" của phần mềm và chuyển các dòng sang bằng postMessage.
 * Phần mềm không giữ mật khẩu hay phiên đăng nhập DNIS; trang nhận chỉ điền sẵn bảng xem trước, người dùng vẫn bấm Nhập.
 *
 * Bắt tay: trang nhận mở xong thì gửi { type: READY } cho window.opener; nút nghe thấy mới gửi { type: ROWS, rows }.
 */

export const DNIS_ORIGIN = 'https://dnis.dongnai.gov.vn';
export const MSG_READY = 'qlcv-dnis-ready';
export const MSG_ROWS = 'qlcv-dnis-rows';
export const IMPORT_PATH = '/van-ban/nhap-dnis';

// Mã chạy trên trang DNIS. Viết ES5, không phụ thuộc gì bên ngoài; APP được thay bằng địa chỉ phần mềm.
const SOURCE = `(function(APP){
var DATE=/^\\d{1,2}\\/\\d{1,2}\\/\\d{4}$/,rows=[];
function walk(w){var d;try{d=w.document;if(!d||!d.body)return;}catch(e){return;}
var trs=d.querySelectorAll('tr');for(var i=0;i<trs.length;i++){var c=[],k=trs[i].children,hit=false;
for(var j=0;j<k.length;j++){var t=(k[j].innerText||k[j].textContent||'').replace(/\\s+/g,' ').trim();if(DATE.test(t))hit=true;c.push(t.slice(0,2000));}
if(hit&&c.length>=5)rows.push(c);}
for(var f=0;f<w.frames.length;f++)walk(w.frames[f]);}
walk(window);
if(!rows.length){alert('Không thấy bảng văn bản trên trang này.\\nHãy mở danh sách "Văn bản đến" trên DNIS rồi bấm lại nút "Gửi sang Quản lý".');return;}
window.__qlcvDnis={type:'${MSG_ROWS}',v:1,rows:rows.slice(0,500)};
if(!window.__qlcvDnisOn){window.__qlcvDnisOn=1;window.addEventListener('message',function(e){
if(e.origin!==APP||!e.data||e.data.type!=='${MSG_READY}'||!window.__qlcvDnis)return;
e.source.postMessage(window.__qlcvDnis,APP);window.__qlcvDnis=null;});}
var w=window.open(APP+'${IMPORT_PATH}','qlcv-dnis');
if(!w)alert('Trình duyệt đã chặn cửa sổ mới. Hãy cho phép cửa sổ bật lên (popup) với trang DNIS rồi bấm lại.');
})`;

const minify = (s) => s.replace(/\n/g, '');

/** Địa chỉ javascript: để kéo lên thanh dấu trang. appOrigin = địa chỉ phần mềm đang mở (vd https://quanly.xalocquang.site). */
export function bookmarkletHref(appOrigin) {
  return `javascript:${encodeURIComponent(`${minify(SOURCE)}(${JSON.stringify(appOrigin)});void 0`)}`;
}

/** Kiểm tra gói dữ liệu nhận được: chỉ nhận mảng các dòng, mỗi dòng là mảng chữ, có giới hạn kích thước. */
export function cellsFromMessage(data) {
  if (!data || data.type !== MSG_ROWS || !Array.isArray(data.rows)) return null;
  return data.rows
    .slice(0, 500)
    .filter((r) => Array.isArray(r))
    .map((r) => r.slice(0, 40).map((c) => (typeof c === 'string' ? c.slice(0, 2000) : '')));
}

/** Nguồn được phép gửi dữ liệu: DNIS; khi chạy thử trên máy (npm run dev) nhận thêm trang thử ở localhost. */
export function isTrustedSender(origin) {
  if (origin === DNIS_ORIGIN) return true;
  return import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
