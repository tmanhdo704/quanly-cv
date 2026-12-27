/**
 * Đọc bảng "Tổng hợp ý kiến xử lý" của DNIS (VNPT iOffice) do hàm qlvb.van_ban_den.getDcmTrackActivitiLog trả về.
 *
 * Mỗi bước xử lý là một dòng <tr act_id=".." updated_by="<tên đăng nhập>" updated_date="dd/mm/yyyy HH:MM:SS">, trong đó:
 *   - người làm: <span class="log_user_xuly">Tên (tên đăng nhập)</span>
 *   - người nhận: mỗi người một <span class="c-red">Tên (tên đăng nhập). </span> sau chữ "Chuyển tới:"
 *     (nhận là đơn vị thì chỉ có tên đơn vị, kết thúc bằng ";"); phần "Trả lại:" cũng dùng span.c-red
 *   - tên bước: class "log-action-data<Tên bước>" (vd "Chuyển tiếp văn bản", "Trình Lãnh đạo phòng", "Ban hành", "Trả Chuyên viên")
 * Chữ tiếng Việt có thể ở dạng thực thể HTML (&#7875;) nên giải mã trước khi đọc.
 */

import { createHmac } from 'node:crypto';

/**
 * Tên đăng nhập DNIS dùng để ghép người. Tên toàn chữ số (thường là số định danh cá nhân) không lưu nguyên văn:
 * đổi thành mã một chiều "h-…" (cùng tên → cùng mã), để vẫn ghép đúng người mà phần mềm không giữ dãy số đó.
 */
export function dnisKey(u) {
  const v = String(u ?? '').trim().toLowerCase();
  if (!/^\d{6,}$/.test(v)) return v;
  const secret = process.env.DNIS_KEY_SECRET || process.env.JWT_SECRET || 'qlcv';
  return `h-${createHmac('sha256', secret).update(v).digest('hex').slice(0, 24)}`;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const text = (html) => decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2]) : '';
};

/** "Phạm Văn A (a.ubx)." → { name, u }; tên đơn vị (không có tên đăng nhập) → { name, unit: true }. */
export function personOf(s) {
  const t = text(s).replace(/[.;,\s]+$/, '');
  if (!t) return null;
  const m = /^(.*?)\s*\(([a-z0-9._-]{2,100})\)$/i.exec(t);
  return m ? { name: m[1].trim(), u: dnisKey(m[2]) } : { name: t, unit: true };
}

/** "27/11/2026 15:32:03" (giờ Việt Nam) → Date. */
export function parseVnDateTime(s) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s || '');
  if (!m) return null;
  const [, d, mo, y, h = '0', mi = '0', se = '0'] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${mi}:${se.padStart(2, '0')}+07:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Các bước xử lý trong một bảng log, theo thứ tự thời gian tăng dần. */
export function parseLog(html) {
  const src = String(html ?? '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  const events = [];
  const re = /<tr\b[^>]*\bact_id\s*=\s*["']?(\d+)[^>]*>/gi;
  const starts = [];
  let m;
  while ((m = re.exec(src))) starts.push({ index: m.index, tag: m[0], actId: m[1] });
  for (const [i, s] of starts.entries()) {
    const body = src.slice(s.index + s.tag.length, starts[i + 1]?.index ?? src.length);
    const actionM = /log-action-data([^"'<>]+)["']/i.exec(body);
    const byM = /class\s*=\s*["']log_user_xuly["'][^>]*>([\s\S]*?)<\/span>/i.exec(body);
    const cut = body.search(/cls_revert_to|Tr(?:ả|&#7843;) l(?:ại|&#7841;i):/i);
    const forward = cut >= 0 ? body.slice(0, cut) : body;
    const back = cut >= 0 ? body.slice(cut) : '';
    const spans = (part) => [...part.matchAll(/class\s*=\s*["']c-red["'][^>]*>([\s\S]*?)<\/span>/gi)].map((x) => personOf(x[1])).filter(Boolean);
    const updatedBy = dnisKey(attr(s.tag, 'updated_by'));
    const by = byM ? personOf(byM[1]) : null;
    events.push({
      actId: s.actId,
      action: actionM ? decodeEntities(actionM[1]).replace(/\s+/g, ' ').trim() : '',
      by: by && !by.unit ? by : updatedBy ? { name: by?.name ?? updatedBy, u: updatedBy } : null,
      to: spans(forward),
      returnedTo: spans(back.split(/log-action-data/i)[0]),
      at: parseVnDateTime(attr(s.tag, 'updated_date')) ?? parseVnDateTime(text(body)),
    });
  }
  return events.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || Number(a.actId) - Number(b.actId));
}

/** Bước "giao việc" của lãnh đạo: chuyển văn bản cho người khác xử lý (không phải trình lên, trả lại, ban hành). */
export const isForwardAction = (action) => /chuy[eể]n/i.test(action) && !/tr[ìi]nh|v[ăa]n th[ưu]|tr[ảa] /i.test(action);
