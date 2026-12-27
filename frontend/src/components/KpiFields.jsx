import { useEffect, useState } from 'react';
import { cacheGeneration, recall, remember } from '../api/cache.js';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';
import { DEFAULT_LEVEL_POINTS, LEVEL_LABELS, LEVEL_MAX_POINTS, LEVELS } from '../labels.js';
import { Field } from './ui.jsx';

/** Điểm gợi ý theo nhóm do lãnh đạo đặt ở trang Đánh giá (mặc định 50/110/220/320/420). */
const FORMULA = '/kpi/formula';
let asking = null; // lượt hỏi đang chạy: trang và ô nhập cùng cần thì chỉ hỏi máy chủ một lần

function askFormula() {
  const known = recall(FORMULA);
  if (known) return Promise.resolve(known);
  const gen = cacheGeneration();
  asking ??= api
    .get(FORMULA)
    .then((f) => {
      remember(FORMULA, f, gen);
      return f;
    })
    .finally(() => {
      asking = null;
    });
  return asking;
}

export function useGroupPoints() {
  const [points, setPoints] = useState(() => recall(FORMULA)?.groupPoints ?? DEFAULT_LEVEL_POINTS);
  useEffect(() => {
    let alive = true;
    askFormula()
      .then((f) => alive && setPoints(f.groupPoints))
      .catch(() => {});
    return () => {
      alive = false;
    };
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
    const points = !level ? '' : catalog?.points != null && level === catalog.complexity ? catalog.points : groupPoints[level];
    onChange({ level, points });
  };
  const max = LEVEL_MAX_POINTS[value.level];
  const over = value.level && Number(value.points) > max && !fromCatalog;
  return (
    <div className="grid-2">
      <Field label="Nhóm sản phẩm/công việc">
        <select value={value.level} onChange={(e) => setLevel(e.target.value)} required>
          <option value="">— Chọn nhóm —</option>
          {LEVELS.map((lv) => (
            <option key={lv} value={lv}>
              {LEVEL_LABELS[lv]}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="Điểm chấm"
        hint={fromCatalog ? 'Theo danh mục' : value.level ? `Tối đa ${max} điểm` : 'Chọn nhóm trước'}
      >
        <input
          className="input-narrow"
          type="number"
          min="1"
          max={fromCatalog ? undefined : max}
          step="1"
          value={value.points}
          onChange={(e) => onChange({ ...value, points: e.target.value })}
          disabled={!value.level}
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
    </label>
  );
}

export function ContinuousField({ checked, onChange }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> Việc cập nhật liên tục
    </label>
  );
}

/** Giá trị gửi lên máy chủ: việc giữ đúng điểm của danh mục thì không gửi điểm (máy chủ lấy theo danh mục). */
export function pointsPayload(value, catalog) {
  if (!value.level) return {};
  const fromCatalog = catalog?.points != null && value.level === catalog.complexity && Number(value.points) === catalog.points;
  return fromCatalog ? { level: value.level } : { level: value.level, points: Number(value.points) };
}
