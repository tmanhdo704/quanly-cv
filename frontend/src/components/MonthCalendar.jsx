import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconBack, IconNext } from './icons.jsx';

/**
 * Lịch tháng: mỗi việc nằm ở ngày HẠN XỬ LÝ (giờ Việt Nam), tô màu theo tình trạng.
 * Màu chỉ hỗ trợ: chú thích và danh sách ngày luôn có chữ.
 */
const VN = 7 * 3600000;
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => new Date(new Date(d).getTime() + VN).toISOString().slice(0, 10);
export const todayKey = () => dayKey(new Date());
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export const TASK_KINDS = {
  review: 'Chờ duyệt',
  doing: 'Đang làm',
  new: 'Dự thảo',
  done: 'Hoàn thành',
};
export function kindOf(t) {
  if (t.status === 'hoan_thanh') return 'done';
  if (t.status === 'nop') return 'review';
  if (t.status === 'tao') return 'new';
  return 'doing';
}

/** Các ngày hiển thị: từ thứ Hai đầu tuần chứa ngày 1 đến Chủ nhật cuối tuần chứa ngày cuối tháng. */
export function monthDays(ym) {
  const [year, month] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const last = new Date(Date.UTC(year, month, 0));
  const end = new Date(last);
  end.setUTCDate(last.getUTCDate() + (6 - ((last.getUTCDay() + 6) % 7)));
  const days = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push({ key: d.toISOString().slice(0, 10), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month - 1, weekend: d.getUTCDay() % 6 === 0 });
  }
  return days;
}

export const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

/** Số việc hiện trong mỗi ô theo chiều cao thực của hàng (mỗi việc cao khoảng 21px). */
function useChipsPerDay(weeks, max) {
  const ref = useRef(null);
  const [n, setN] = useState(max);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const cell = el.querySelector('.cal-day');
      if (!cell) return;
      const free = cell.clientHeight - 12 - 24 - 3; // lề trong, dòng ngày, khoảng cách
      setN(Math.max(1, Math.min(max, Math.floor(free / 21))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [weeks, max]);
  return [ref, n];
}

export default function MonthCalendar({ ym, tasks, selected, onSelect, onMonth, toolbar, maxChips = 3 }) {
  const today = todayKey();
  const [year, month] = ym.split('-').map(Number);
  const days = useMemo(() => monthDays(ym), [ym]);
  const byDay = useMemo(() => {
    const m = new Map();
    for (const t of tasks) {
      const k = dayKey(t.deadline);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(t);
    }
    return m;
  }, [tasks]);
  const inMonth = tasks.filter((t) => dayKey(t.deadline).startsWith(ym));
  const [gridRef, chips] = useChipsPerDay(days.length / 7, maxChips);
  const go = (delta) => {
    const next = shiftMonth(ym, delta);
    onMonth(next, today.startsWith(next) ? today : `${next}-01`);
  };

  return (
    <div className="mcal">
      <div className="mcal-toolbar">
        <div className="cal-nav">
          <button type="button" className="icon-btn small-btn" onClick={() => go(-1)} aria-label="Tháng trước">
            <IconBack size={18} />
          </button>
          <h2 aria-live="polite">
            Tháng {month}/{year}
          </h2>
          <button type="button" className="icon-btn small-btn" onClick={() => go(1)} aria-label="Tháng sau">
            <IconNext size={18} />
          </button>
          {selected !== today && (
            <button type="button" className="btn btn-small" onClick={() => onMonth(today.slice(0, 7), today)}>
              Hôm nay
            </button>
          )}
        </div>
        {toolbar}
      </div>
      <div ref={gridRef} className="cal-grid mcal-grid" role="grid" aria-label={`Lịch tháng ${month}/${year}`} style={{ '--weeks': days.length / 7 }}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="cal-weekday" role="columnheader">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const list = byDay.get(d.key) ?? [];
          const shown = list.slice(0, chips);
          return (
            <button
              key={d.key}
              type="button"
              role="gridcell"
              aria-selected={selected === d.key}
              aria-label={`Ngày ${d.day}/${d.key.slice(5, 7)}: ${list.length} việc`}
              className={`cal-day ${d.inMonth ? '' : 'out'} ${d.weekend ? 'weekend' : ''} ${d.key === today ? 'today' : ''} ${selected === d.key ? 'selected' : ''}`}
              onClick={() => onSelect(d.key)}
            >
              <span className="cal-day-head">
                <span className="cal-date">{d.day}</span>
                {list.length > shown.length && <span className="cal-more">+{list.length - shown.length}</span>}
              </span>
              <span className="cal-items">
                {shown.map((t) => (
                  <span key={t.id} className={`cal-chip kind-${kindOf(t)}`} title={`${t.title} · ${t.assignee?.name ?? ''} · ${TASK_KINDS[kindOf(t)]}`}>
                    {t.title}
                  </span>
                ))}
              </span>
              {list.length > 0 && (
                <span className="cal-dots" aria-hidden="true">
                  {list.slice(0, 4).map((t) => (
                    <span key={t.id} className={`cal-key kind-${kindOf(t)}`} />
                  ))}
                  {list.length > 4 && <span className="cal-more">+{list.length - 4}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <ul className="cal-legend" aria-label="Chú thích">
        {Object.entries(TASK_KINDS).map(([k, label]) => {
          const n = inMonth.filter((t) => kindOf(t) === k).length;
          // Dự thảo chỉ có ở lãnh đạo, không có thì khỏi ghi.
          if (k === 'new' && !n) return null;
          return (
            <li key={k}>
              <span className={`cal-key kind-${k}`} aria-hidden="true" />
              {label} <span className="muted">{n}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
