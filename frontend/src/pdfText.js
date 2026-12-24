/**
 * Đọc chữ trong file PDF ngay trên trình duyệt (pdf.js), không gửi file đi đâu để đọc.
 * Bản scan (ảnh chụp) không có lớp chữ → trả về chuỗi rỗng.
 * Thư viện chỉ được tải khi cần (lần đầu đọc PDF), không làm nặng các trang khác.
 */
let pdfjsPromise;
export function loadPdfjs() {
  pdfjsPromise ??= Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  });
  return pdfjsPromise;
}

const MAX_PAGES = 30;
export const MAX_CONTENT = 100000;

export async function pdfToText(file) {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let i = 1; i <= Math.min(pdf.numPages, MAX_PAGES); i++) {
    const page = await pdf.getPage(i);
    const { items } = await page.getTextContent();
    let line = '';
    const lines = [];
    for (const it of items) {
      line += it.str;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      }
    }
    if (line) lines.push(line);
    pages.push(lines.join('\n'));
  }
  await pdf.loadingTask.destroy();
  return pages.join('\n\n').replace(/[ \t]+/g, ' ').trim().slice(0, MAX_CONTENT);
}

export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

// "2477/CV-UBND" và "Số: 2477 /CV-UBND" đều thành "2477/CV-UBND"; bỏ dấu chấm cuối ("5608/CV-SVHTTDL.").
const compact = (s) =>
  (s || '')
    .normalize('NFC')
    .toUpperCase()
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, '')
    .replace(/[.,;]+$/, '');

/** Vị trí đầu tiên của số ký hiệu mà phía trước không dính chữ số ("21/KH" không khớp vào "121/KH"). */
function indexAlone(hay, needle) {
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) if (!/[0-9]/.test(hay[at - 1] ?? '')) return at;
  return -1;
}

/**
 * Văn bản nào ứng với file PDF này: số ký hiệu xuất hiện sớm nhất trong chữ của file (dòng "Số: …" ở đầu trang),
 * hoặc có trong tên file ("2477_CV-UBND.pdf"). Trả về { doc, how } hoặc null.
 */
export function matchPdf({ name, text }, docs) {
  const body = compact(text).slice(0, 6000);
  const fname = compact(name).replace(/[_]/g, '/');
  let best = null;
  for (const d of docs) {
    const num = compact(d.number);
    if (num.length < 4) continue;
    const at = indexAlone(body, num);
    if (at >= 0 && (!best || at < best.at)) best = { doc: d, at, how: 'số ký hiệu trong nội dung' };
    else if (!best && indexAlone(fname, num) >= 0) best = { doc: d, at: Infinity, how: 'số ký hiệu trong tên file' };
  }
  return best;
}
