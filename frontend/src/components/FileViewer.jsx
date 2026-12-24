import { useEffect, useRef, useState } from 'react';
import { ApiError, api, fileUrl } from '../api/client.js';
import { fileKind } from '../fileKind.js';
import { loadPdfjs } from '../pdfText.js';
import { SheetView } from './ExportPreview.jsx';
import { IconDownload } from './icons.jsx';
import { ErrorBox, Loading, Modal } from './ui.jsx';

/**
 * Xem file đính kèm ngay trong phần mềm, không phải tải về: PDF, ảnh, Word (.docx), Excel (.xlsx), văn bản thuần.
 * PDF vẽ bằng pdf.js (điện thoại không xem được PDF trong khung nhúng); Excel do máy chủ đọc, dùng chung bảng xem trước báo cáo.
 */
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

async function fetchFile(id) {
  const res = await fetch(fileUrl(id), { credentials: 'same-origin' });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error || `Máy chủ báo lỗi ${res.status}.`);
  }
  return res.blob();
}

export default function FileViewer({ file, onClose }) {
  const kind = fileKind(file.name);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);
  const View = { pdf: PdfView, anh: ImageView, word: WordView, excel: ExcelView, chu: TextView }[kind];
  const step = (d) => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + d))]);
  const fail = (e) => setError(e instanceof ApiError ? e : new ApiError(0, 'Không hiển thị được file này (file có thể bị hỏng hoặc đặt mật khẩu). Hãy tải về để mở.'));
  return (
    <Modal wide title={file.name} onClose={onClose}>
      <div className="fv">
        <div className="fv-bar">
          {kind !== 'chu' && kind !== 'excel' && !error && (
            <div className="fv-zoom" role="group" aria-label="Phóng to, thu nhỏ">
              <button type="button" className="btn btn-small" onClick={() => step(-1)} disabled={zoom === ZOOMS[0]} aria-label="Thu nhỏ">
                −
              </button>
              <span className="small">{Math.round(zoom * 100)}%</span>
              <button type="button" className="btn btn-small" onClick={() => step(1)} disabled={zoom === ZOOMS.at(-1)} aria-label="Phóng to">
                +
              </button>
            </div>
          )}
          <a className="btn btn-small" href={fileUrl(file.id, true)}>
            <IconDownload size={16} />
            Tải về
          </a>
        </div>
        <ErrorBox error={error} />
        {!ready && !error && <Loading text="Đang mở file…" />}
        {!error && <View file={file} zoom={zoom} onReady={() => setReady(true)} onError={fail} />}
      </div>
    </Modal>
  );
}

/** Chạy một việc bất đồng bộ khi mở; đóng cửa sổ giữa chừng thì bỏ kết quả. */
function useOpen(run, onReady, onError) {
  useEffect(() => {
    const live = { on: true, cleanup: null };
    run(live)
      .then(() => live.on && onReady())
      .catch((e) => live.on && (console.error('Xem file:', e), onError(e)));
    return () => {
      live.on = false;
      live.cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function PdfView({ file, zoom, onReady, onError }) {
  const box = useRef(null);
  const [doc, setDoc] = useState(null); // { pdf, sizes: [{ w, h }] }
  const [width, setWidth] = useState(0);
  useOpen(
    async (live) => {
      const [pdfjs, blob] = await Promise.all([loadPdfjs(), fetchFile(file.id)]);
      const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), wasmUrl: '/pdfjs/wasm/', standardFontDataUrl: '/pdfjs/standard_fonts/' });
      live.cleanup = () => task.destroy();
      const pdf = await task.promise;
      const sizes = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const v = (await pdf.getPage(i)).getViewport({ scale: 1 });
        sizes.push({ w: v.width, h: v.height });
      }
      if (live.on) setDoc({ pdf, sizes });
    },
    onReady,
    onError,
  );
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  // Vừa bề ngang khung, tối đa 900px cho dễ đọc; phóng to thì cuộn ngang trong khung.
  const base = Math.min(width, 900) * zoom;
  return (
    <div className="fv-body" ref={box} hidden={!doc}>
      {doc && width > 0 && doc.sizes.map((s, i) => <PdfPage key={i} pdf={doc.pdf} n={i + 1} total={doc.sizes.length} width={base} height={(base * s.h) / s.w} scale={base / s.w} root={box} />)}
    </div>
  );
}

/** Một trang PDF: chỉ vẽ khi cuộn gần tới, để file nhiều trang vẫn mở nhanh. */
function PdfPage({ pdf, n, total, width, height, scale, root }) {
  const holder = useRef(null);
  const canvas = useRef(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: root.current, rootMargin: '800px 0px' });
    io.observe(holder.current);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    if (!near) return undefined;
    let task;
    let on = true;
    (async () => {
      const page = await pdf.getPage(n);
      if (!on) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: scale * dpr });
      const c = canvas.current;
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      task = page.render({ canvas: c, viewport });
      await task.promise;
    })().catch((e) => on && e?.name !== 'RenderingCancelledException' && setFailed(true));
    return () => {
      on = false;
      task?.cancel();
    };
  }, [near, pdf, n, scale]);
  return (
    <div className="fv-page" ref={holder} style={{ width, height }}>
      {near && <canvas ref={canvas} role="img" aria-label={`Trang ${n}/${total}`} />}
      {failed && <p className="fv-page-error">Không vẽ được trang {n}. Hãy tải file về để xem.</p>}
    </div>
  );
}

function ImageView({ file, zoom, onReady, onError }) {
  return (
    <div className="fv-body">
      <img
        className="fv-image"
        src={fileUrl(file.id)}
        alt={file.name}
        style={zoom === 1 ? undefined : { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' }}
        onLoad={onReady}
        onError={() => onError(new Error('Không tải được ảnh'))}
      />
    </div>
  );
}

function WordView({ file, zoom, onReady, onError }) {
  const frame = useRef(null);
  const [pageWidth, setPageWidth] = useState(0);
  useOpen(
    async (live) => {
      const [{ renderAsync }, blob] = await Promise.all([import('docx-preview'), fetchFile(file.id)]);
      if (!live.on) return;
      const d = frame.current.contentDocument;
      // Không dựng phần HTML nhúng (altChunk) trong file Word.
      await renderAsync(blob, d.body, d.head, { renderAltChunks: false, useBase64URL: true, ignoreLastRenderedPageBreak: false });
      if (!live.on) return;
      for (const a of d.querySelectorAll('a[href]')) if (!a.getAttribute('href').startsWith('#')) a.removeAttribute('href');
      const style = d.createElement('style');
      style.textContent = 'body{margin:0;background:#e5e7eb}.docx-wrapper{background:none!important;padding:12px!important}.docx-wrapper>section.docx{margin-bottom:12px!important}';
      d.head.appendChild(style);
      setPageWidth(d.querySelector('section.docx')?.offsetWidth || 800);
    },
    onReady,
    onError,
  );
  useEffect(() => {
    if (!pageWidth) return undefined;
    const f = frame.current;
    const fit = () => {
      f.contentDocument.body.style.zoom = String(Math.min(1, f.clientWidth / (pageWidth + 24)) * zoom);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(f);
    return () => ro.disconnect();
  }, [pageWidth, zoom]);
  // sandbox không có allow-scripts: nội dung file Word không chạy được mã, kiểu chữ của nó không ảnh hưởng phần mềm.
  return <iframe ref={frame} className="fv-body fv-frame" title={file.name} sandbox="allow-same-origin" style={{ visibility: pageWidth ? 'visible' : 'hidden' }} />;
}

function ExcelView({ file, onReady, onError }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState(0);
  useOpen(async (live) => {
    const d = await api.get(`/files/${file.id}?preview=1`);
    if (live.on) setData(d);
  }, onReady, onError);
  if (!data) return null;
  const sheet = data.sheets[tab];
  return (
    <>
      {data.sheets.length > 1 && (
        <div className="xp-tabs" role="tablist">
          {data.sheets.map((s, i) => (
            <button key={s.name} type="button" role="tab" aria-selected={i === tab} className={i === tab ? 'xp-tab active' : 'xp-tab'} onClick={() => setTab(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      {sheet?.cut && <p className="muted small">Bảng dài: chỉ hiện phần đầu. Tải về để xem đủ.</p>}
      {sheet && <SheetView key={tab} sheet={sheet} />}
    </>
  );
}

function TextView({ file, onReady, onError }) {
  const [text, setText] = useState(null);
  useOpen(async (live) => {
    const t = (await (await fetchFile(file.id)).text()).slice(0, 200_000);
    if (live.on) setText(t);
  }, onReady, onError);
  return text == null ? null : <pre className="fv-body fv-text">{text}</pre>;
}
