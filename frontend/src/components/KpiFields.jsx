import { SCORE_NAMES, SCORE_SCALES, SCORE_VALUES } from '../labels.js';
import { Field } from './ui.jsx';

/** Số lượng sản phẩm giao (hồ sơ, văn bản…): khối lượng = số lượng × hệ số mức độ × tỷ trọng. */
export function QuantityField({ value, onChange }) {
  return (
    <Field label="Số lượng giao" hint="Số hồ sơ, văn bản, sản phẩm. Để 1 nếu là một việc.">
      <input className="input-narrow" type="number" min="0.1" max="1000" step="0.1" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Ô chọn điểm theo thang 100/95/85/70/50 kèm mô tả. */
export function ScoreSelect({ kind, value, onChange, autoValue }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={SCORE_NAMES[kind]}>
      {SCORE_VALUES.map((v) => (
        <option key={v} value={v}>
          {v} – {SCORE_SCALES[kind][v]}
          {autoValue === v ? ' (tự tính)' : ''}
        </option>
      ))}
    </select>
  );
}
