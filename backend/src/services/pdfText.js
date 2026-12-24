/**
 * Đọc chữ trong file PDF ngay trên máy chủ (dùng cho file tiện ích DNIS gửi lên). Bản scan (ảnh) không có chữ → ''.
 * Lỗi đọc thì trả '' (không chặn việc gắn file).
 */
const MAX_PAGES = 30;
const MAX_CHARS = 100000;

let loading;
/**
 * pdfjs trên Vercel: chỉ các file được import rõ ràng mới có trong gói, nên import luôn worker (chạy trong cùng tiến trình).
 * DOMMatrix/ImageData/Path2D chỉ cần khi vẽ trang; đọc chữ thì lớp rỗng là đủ, không phải đóng gói thư viện canvas.
 */
function loadPdfjs() {
  loading ??= (async () => {
    for (const name of ['DOMMatrix', 'ImageData', 'Path2D']) globalThis[name] ??= class {};
    globalThis.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    return import('pdfjs-dist/legacy/build/pdf.mjs');
  })();
  return loading;
}

export async function pdfToText(buffer) {
  try {
    const pdfjs = await loadPdfjs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
    const parts = [];
    for (let i = 1; i <= Math.min(pdf.numPages, MAX_PAGES); i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      parts.push(content.items.map((it) => it.str).join(' '));
    }
    await pdf.loadingTask.destroy();
    return parts.join('\n').replace(/[ \t]+/g, ' ').trim().slice(0, MAX_CHARS);
  } catch (err) {
    console.error('Không đọc được chữ trong PDF:', err.message);
    return '';
  }
}

export const looksLikePdf = (buf) => buf?.length > 4 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
