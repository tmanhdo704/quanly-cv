// Biểu đồ vẽ bằng SVG/HTML thuần (không thêm thư viện): đường theo thời gian, thanh ngang, thanh xếp chồng.
// Quy ước chung: nét mảnh, lưới mờ, một trục; màu chỉ để nhận diện, chữ luôn dùng màu chữ;
// mỗi biểu đồ có chú thích (khi ≥ 2 chuỗi), số hiện khi rê chuột/bấm phím, và bảng số liệu để đọc không cần màu.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const fmt = (v, digits = 0) =>
  v == null ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Bội số "đẹp" cho trục: 1, 2, 5 × 10^n. */
function niceMax(max, ticks = 4) {
  if (!(max > 0)) return ticks;
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  // Bước 2,5 chỉ dùng khi ra số nguyên (25, 250…): đếm việc mà chia 2,5 thì trục thành 0, 3, 5, 8, 10.
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && (s !== 2.5 || max < 1));
  return step * ticks;
}

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Khung một biểu đồ: tiêu đề, mô tả, chú thích, nội dung và bảng số liệu thu gọn. */
export function ChartCard({ title, subtitle, legend, table, children, className = '' }) {
  return (
    <section className={`card chart-card ${className}`}>
      <header className="chart-head">
        <h2>{title}</h2>
        {subtitle && <p className="muted small">{subtitle}</p>}
      </header>
      {legend && legend.length > 1 && <Legend items={legend} />}
      {children}
      {table && (
        <details className="chart-table">
          <summary>Xem bảng số liệu</summary>
          <div className="table-wrap">{table}</div>
        </details>
      )}
    </section>
  );
}

/** Chú thích: ô màu (thanh) hoặc vạch ngắn (đường) + tên. */
export function Legend({ items }) {
  return (
    <ul className="chart-legend">
      {items.map((it) => (
        <li key={it.label}>
          <span className={`key ${it.kind === 'line' ? 'key-line' : 'key-box'}`} style={{ background: it.color }} aria-hidden="true" />
          {it.label}
        </li>
      ))}
    </ul>
  );
}

/** Bảng số liệu đi kèm biểu đồ. columns: [{ key, label, num?, format? }] */
export function DataTable({ columns, rows }) {
  return (
    <table className="data-table responsive compact">
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} className={c.num ? 'num' : ''}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {columns.map((c, ci) => (
              <td key={c.key} className={ci === 0 ? 'col-title' : c.num ? 'num' : ''} data-label={ci === 0 ? undefined : c.label}>
                {c.format ? c.format(r[c.key], r) : r[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Biểu đồ đường theo thời gian (một trục y).
 * data: [{ label, ...values }], series: [{ key, label, color }]. Giá trị null = chưa có (đường ngắt).
 */
export function LineChart({ data, series, height = 240, yMax, yFormat = (v) => fmt(v), valueFormat = (v) => fmt(v, 1), ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const m = { top: 16, right: 44, bottom: 28, left: 40 };
  const w = Math.max(0, width - m.left - m.right);
  const h = height - m.top - m.bottom;
  const values = data.flatMap((d) => series.map((s) => d[s.key])).filter((v) => v != null);
  const top = yMax ?? niceMax(Math.max(0, ...values));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);
  const n = data.length;
  const x = (i) => (n <= 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v) => h - (v / top) * h;

  const path = (key) => {
    let d = '';
    let pen = false;
    data.forEach((row, i) => {
      const v = row[key];
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const lastIndex = (key) => data.reduce((last, row, i) => (row[key] != null ? i : last), -1);

  // Nhãn cuối đường: chỉ hiện khi không chồng lên nhau.
  const ends = series
    .map((s) => ({ s, i: lastIndex(s.key) }))
    .filter((e) => e.i >= 0)
    .map((e) => ({ ...e, v: data[e.i][e.s.key], py: y(data[e.i][e.s.key]) }));
  const crowded = ends.some((a, i) => ends.some((b, j) => j > i && Math.abs(a.py - b.py) < 14));

  const pick = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    const px = clientX - rect.left - m.left;
    const i = n <= 1 ? 0 : Math.round((px / w) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') setHover((i) => Math.min(n - 1, (i ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setHover((i) => Math.max(0, (i ?? n) - 1));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };

  const tipLeft = hover == null ? 0 : m.left + x(hover);
  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          <g transform={`translate(${m.left},${m.top})`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={0} x2={w} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis' : 'grid'} />
                <text x={-8} y={y(t)} dy="0.32em" textAnchor="end" className="tick">
                  {yFormat(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) =>
              // Màn hình hẹp: chỉ ghi nhãn cách một, nhãn đang rê chuột luôn hiện.
              n > 1 && w / (n - 1) < 30 && i % 2 === 1 && hover !== i ? null : (
                <text key={d.label} x={x(i)} y={h + 18} textAnchor="middle" className={`tick ${hover === i ? 'tick-active' : ''}`}>
                  {d.label}
                </text>
              ),
            )}
            {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={h} className="crosshair" />}
            {series.map((s) => (
              <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {ends.map((e) => (
              <circle key={e.s.key} cx={x(e.i)} cy={e.py} r={4} fill={e.s.color} className="dot" />
            ))}
            {!crowded &&
              hover == null &&
              ends.map((e) => (
                <text key={e.s.key} x={x(e.i) + 8} y={e.py} dy="0.32em" className="end-label">
                  {valueFormat(e.v)}
                </text>
              ))}
            {hover != null &&
              series.map((s) =>
                data[hover][s.key] == null ? null : (
                  <circle key={s.key} cx={x(hover)} cy={y(data[hover][s.key])} r={4} fill={s.color} className="dot" />
                ),
              )}
            <rect
              x={-m.left / 2}
              y={0}
              width={w + m.left / 2 + m.right / 2}
              height={h + m.bottom}
              fill="transparent"
              tabIndex={0}
              aria-label="Rê chuột hoặc dùng phím mũi tên để xem số liệu từng tháng"
              onPointerMove={(e) => pick(e.clientX)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover((i) => i ?? n - 1)}
              onBlur={() => setHover(null)}
              onKeyDown={onKey}
            />
          </g>
        </svg>
      )}
      {hover != null && (
        <div className={`chart-tip ${tipLeft > width / 2 ? 'left' : ''}`} style={{ left: tipLeft, top: m.top }} role="status">
          <div className="tip-title">{data[hover].label}</div>
          {series.map((s) => (
            <div key={s.key} className="tip-row">
              <span className="key key-line" style={{ background: s.color }} aria-hidden="true" />
              <strong>{valueFormat(data[hover][s.key])}</strong>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Thanh ngang, một chuỗi (xếp hạng): tên bên trái, thanh, số ở đầu thanh.
 * items: [{ key, label, value, href? }]
 */
export function BarList({ items, max, color = 'var(--series-1)', valueFormat = (v) => fmt(v, 2), suffix, renderLabel }) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value ?? 0));
  return (
    <ul className="bar-list">
      {items.map((it) => (
        <li key={it.key} title={`${it.label}: ${valueFormat(it.value)}${it.value != null && suffix ? suffix : ''}`}>
          <span className="bar-name">{renderLabel ? renderLabel(it) : it.label}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `${Math.max(0, ((it.value ?? 0) / top) * 100)}%`, background: it.color ?? color }} />
            <span className="bar-value">
              {valueFormat(it.value)}
              {suffix && it.value != null && <small className="muted">{suffix}</small>}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Thanh ngang xếp chồng: mỗi dòng là một người, mỗi đoạn một trạng thái.
 * rows: [{ key, label, values: { [seriesKey]: number } }], series: [{ key, label, color, ink }]
 */
export function StackedBars({ rows, series, renderLabel }) {
  const totals = rows.map((r) => series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const [tip, setTip] = useState(null);
  const listRef = useRef(null);
  useEffect(() => {
    if (tip == null) return undefined;
    const close = (e) => !listRef.current?.contains(e.target) && setTip(null);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [tip]);
  return (
    <ul className="bar-list stacked" ref={listRef}>
      {rows.map((r, i) => (
        <li key={r.key}>
          <span className="bar-name">{renderLabel ? renderLabel(r) : r.label}</span>
          <span
            className="bar-track"
            tabIndex={0}
            onPointerEnter={() => setTip(i)}
            onPointerLeave={() => setTip(null)}
            onFocus={() => setTip(i)}
            onBlur={() => setTip(null)}
            aria-label={`${r.label}: ${series.map((s) => `${s.label} ${r.values[s.key] ?? 0}`).join(', ')}`}
          >
            <span className="bar-stack" style={{ width: `${(totals[i] / max) * 100}%` }}>
              {series.map((s) => {
                const v = r.values[s.key] ?? 0;
                if (!v) return null;
                const share = v / max;
                return (
                  <span key={s.key} className="seg" style={{ flexGrow: v, background: s.color, color: s.ink ?? 'var(--seg-ink, #fff)' }}>
                    {share > 0.06 ? v : ''}
                  </span>
                );
              })}
            </span>
            <span className="bar-value">{totals[i]}</span>
            {tip === i && (
              <span className="chart-tip inline" role="status">
                <span className="tip-title">{r.label}</span>
                {series.map((s) => (
                  <span key={s.key} className="tip-row">
                    <span className="key key-box" style={{ background: s.color }} aria-hidden="true" />
                    <strong>{r.values[s.key] ?? 0}</strong>
                    <span>{s.label}</span>
                  </span>
                ))}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
