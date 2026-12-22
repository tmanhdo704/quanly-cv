import { LEVEL_LABELS, TASK_ROLE_LABELS } from '../labels.js';

// Tên ngắn của từng mức (đủ để phân biệt, không thay cho mô tả đầy đủ ở tooltip).
const LEVEL_SHORT = { N1: 'Đơn giản', N2: 'Quy trình', N3: 'Chuyên đề', N4: 'Kế hoạch', N5: 'Chiến lược' };

/**
 * Huy hiệu mức độ N1..N5, màu liền mạch dễ → khó (xanh lá, xanh lam, vàng, cam, đỏ; xem khối "Mức độ" trong styles.css).
 * Luôn ghi chữ mã mức nên không chỉ dựa vào màu. `full`: kèm tên ngắn ("N3 · Chuyên đề").
 */
export function LevelBadge({ level, full = false }) {
  if (!LEVEL_LABELS[level]) return null;
  return (
    <span className={`badge level-badge level-${level}`} title={LEVEL_LABELS[level]}>
      {level}
      {full && <span className="level-name"> · {LEVEL_SHORT[level]}</span>}
    </span>
  );
}

/** Nguồn việc: 'dnis' (xử lý trên DNIS, Rõ Việc theo sau) hoặc 'rieng' (giao trực tiếp trên Rõ Việc). */
export function OriginBadge({ origin }) {
  if (origin !== 'dnis' && origin !== 'rieng') return null;
  return origin === 'dnis' ? (
    <span className="badge origin-badge origin-dnis" title="Xử lý trên DNIS, Rõ Việc chỉ theo dõi">
      DNIS
    </span>
  ) : (
    <span className="badge origin-badge origin-rieng" title="Giao trực tiếp trên Rõ Việc">
      Việc riêng
    </span>
  );
}

/** Vai trò của người thực hiện: xử lý chính hay phối hợp (việc cũ chưa ghi vai trò là xử lý chính). */
export function RoleBadge({ role }) {
  const key = role === 'phoi_hop' ? 'phoi_hop' : 'chu_tri';
  return <span className={`badge origin-badge role-${key}`}>{TASK_ROLE_LABELS[key]}</span>;
}
