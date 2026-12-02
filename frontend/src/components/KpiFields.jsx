import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { coefOf, DEFAULT_LEVEL_POINTS, LEVEL_LABELS, LEVEL_MAX_POINTS, LEVELS, num } from '../labels.js';
import { Field } from './ui.jsx';

/** Số lượng sản phẩm giao (hồ sơ, văn bản…): khối lượng = số lượng × hệ số × tỷ lệ tham gia. */
export function QuantityField({ value, onChange }) {
  return (
    <Field label="Số lượng giao" hint="Số hồ sơ, văn bản, sản phẩm. Để 1 nếu là một việc.">
      <input className="input-narrow" type="number" min="0.1" max="1000" step="0.1" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Điểm gợi ý theo nhóm do lãnh đạo đặt ở trang Đánh giá (mặc định 50/110/220/320/420). */
let cached = null;
export function useGroupPoints() {
  const [points, setPoints] = useState(cached ?? DEFAULT_LEVEL_POINTS);
  useEffect(() => {
    if (cached) return;
    api
      .get('/kpi/formula')
      .then((f) => {
        cached = f.groupPoints;
        setPoints(f.groupPoints);
      })
      .catch(() => {});
  }, []);
  return points;
}

/**
 * Nhóm sản phẩm N1–N5 và điểm chấm. Việc theo danh mục: điền sẵn điểm theo Phụ lục III.
 * Việc ngoài danh mục: chọn nhóm rồi nhập điểm (không vượt điểm tối đa của nhóm); hệ số = điểm ÷ 5.
 * value = { level, points }, onChange nhận { level, points }. Dùng `pointsPayload` để biết có cần gửi điểm lên không.
 */
export function PointsFields({ value, onChange, catalog }) {
  const groupPoints = useGroupPoints();
  const { user } = useAuth();
  // Đơn vị viên chức không dùng điểm chấm, hệ số quy đổi (đánh giá theo số lượng sản phẩm).
  if (user?.unit?.kind === 'vien_chuc') return null;
  const fromCatalog = catalog?.points != null && value.level === catalog.complexity && Number(value.points) === catalog.points;
  const setLevel = (level) => {
    const points = catalog?.points != null && level === catalog.complexity ? catalog.points : groupPoints[level];
    onChange({ level, points });
  };
  const max = LEVEL_MAX_POINTS[value.level];
  const over = Number(value.points) > max && !fromCatalog;
  return (
    <div className="grid-2">
      <Field label="Nhóm sản phẩm/công việc" hint="Theo Phụ lục II: tính chất công việc, đặc điểm sản phẩm.">
        <select value={value.level} onChange={(e) => setLevel(e.target.value)}>
          {LEVELS.map((lv) => (
            <option key={lv} value={lv}>
              {LEVEL_LABELS[lv]}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="Điểm chấm"
        hint={
          fromCatalog
            ? `Theo danh mục (Phụ lục III) · hệ số quy đổi ${num(coefOf(value.points))}`
            : `Nhóm ${value.level} tối đa ${max} điểm; gợi ý ${groupPoints[value.level]} · hệ số quy đổi ${num(coefOf(value.points))}`
        }
      >
        <input
          className="input-narrow"
          type="number"
          min="1"
          max={fromCatalog ? undefined : max}
          step="1"
          value={value.points}
          onChange={(e) => onChange({ ...value, points: e.target.value })}
          required
        />
        {over && <span className="field-hint danger">Vượt điểm tối đa của nhóm {value.level}.</span>}
      </Field>
    </div>
  );
}

/** Ô "nhiệm vụ nhận thêm, đột xuất". */
export function UnplannedField({ checked, onChange }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> Nhiệm vụ đột xuất, phát sinh ngoài kế hoạch
      <span className="muted small"> (không cộng vào khối lượng giao, có cộng vào khối lượng hoàn thành)</span>
    </label>
  );
}

export function ContinuousField({ checked, onChange }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> Việc cập nhật liên tục
      <span className="muted small"> (phải chỉnh nhiều lần theo tính chất công việc: vẫn ghi mọi lần bị trả, không trừ điểm)</span>
    </label>
  );
}

/** Giá trị gửi lên máy chủ: việc giữ đúng điểm của danh mục thì không gửi điểm (máy chủ lấy theo danh mục). */
export function pointsPayload(value, catalog) {
  const fromCatalog = catalog?.points != null && value.level === catalog.complexity && Number(value.points) === catalog.points;
  return fromCatalog ? { level: value.level } : { level: value.level, points: Number(value.points) };
}
