/**
 * Đọc bảng "Văn bản đến" dán từ DNIS (VNPT iOffice của tỉnh Đồng Nai).
 * Cột trên DNIS: STT | Trích yếu | Số đến | Số ký hiệu | Ngày văn bản | Ngày đến | Đơn vị ban hành | XLC | Files.
 * Người dùng bôi đen vài dòng (hoặc Ctrl+A cả trang) rồi dán; dòng nào có "Ngày văn bản" dạng dd/mm/yyyy là một văn bản.
 * Lấy cột "Ngày văn bản" làm mốc nên dán thiếu cột STT ở đầu vẫn đọc đúng.
 */

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

/** "25/11/2026" → "2026-11-25"; không phải ngày → ''. */
export function toIsoDate(s) {
  const m = DATE_RE.exec(clean(s));
  if (!m) return '';
  const [, d, mo, y] = m;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/** Một dòng (mảng chữ của các ô) → văn bản, hoặc null nếu không phải dòng văn bản. */
export function rowFromCells(cells) {
  const c = cells.map(clean);
  const i = c.findIndex((x) => DATE_RE.test(x));
  if (i < 1) return null;
  const summary = c[i - 3] ?? '';
  if (!summary) return null;
  return {
    summary,
    arrivalNumber: c[i - 2] ?? '',
    number: (c[i - 1] ?? '').replace(/\s*([-/.])\s*/g, '$1'), // "21/KH- TTDVTH" (ngắt dòng) → "21/KH-TTDVTH"
    issuedDate: toIsoDate(c[i]),
    receivedDate: toIsoDate(c[i + 1]),
    issuer: c[i + 2] ?? '',
    handler: c[i + 3] ?? '',
  };
}

/** Bản ghi đọc từ thuộc tính dòng DNIS ({ summary, number, issuedDate: "dd/mm/yyyy", ... }) → văn bản. */
export function rowFromRecord(r) {
  const summary = clean(r?.summary);
  if (!summary) return null;
  return {
    summary,
    arrivalNumber: clean(r.arrivalNumber),
    number: clean(r.number).replace(/\s*([-/.])\s*/g, '$1'),
    issuedDate: toIsoDate(r.issuedDate),
    receivedDate: toIsoDate(r.receivedDate),
    issuer: clean(r.issuer),
    handler: clean(r.handler),
    ...(/^\d{1,20}$/.test(clean(r.dnisId)) ? { dnisId: clean(r.dnisId) } : {}),
  };
}

function rowsFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('td,th')].map((td) => td.textContent));
}

function rowsFromText(text) {
  return text.split(/\r?\n/).map((line) => line.split('\t'));
}

/** Trả về danh sách văn bản đọc được (đã bỏ dòng trùng trong cùng lần dán). */
export function parseDnis({ html, text }) {
  let cells = html && /<tr[\s>]/i.test(html) ? rowsFromHtml(html) : [];
  if (!cells.some((r) => rowFromCells(r))) cells = rowsFromText(text || '');
  return parseCells(cells);
}

/** Các dòng (mảng chữ của từng ô, hoặc bản ghi từ DNIS) → danh sách văn bản, bỏ dòng trùng. Dùng cho cả dán lẫn nút "Gửi sang Rõ Việc". */
export function parseCells(cells, extras = []) {
  const seen = new Set();
  const out = [];
  for (const [i, r] of cells.entries()) {
    const parsed = Array.isArray(r) ? rowFromCells(r) : rowFromRecord(r);
    const row = parsed && extras[i] ? { ...parsed, ...extras[i] } : parsed;
    if (!row) continue;
    const key = `${row.number}|${row.issuedDate}|${row.summary}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

const fold = (s) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Tên trong cột XLC ("Phạm Ngọc Ly,Nguyễn Thị Thu Hà") → các tài khoản cùng tên trong đơn vị. */
export function matchHandlers(handler, users) {
  const names = (handler || '').split(/[,;]/).map(fold).filter(Boolean);
  return names.map((n) => users.find((u) => fold(u.name) === n)).filter(Boolean);
}
