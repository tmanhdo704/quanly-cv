import { CatalogItem } from '../models/index.js';
import { User } from '../models/User.js';
import { sameId } from '../utils.js';
import { unitFilter } from './units.js';

/**
 * Đề xuất chia việc cho một văn bản đến — KHÔNG dùng AI, chỉ dùng quy tắc và dữ liệu sẵn có trong phần mềm:
 *  - Người thực hiện: tên ở cột XLC trên DNIS; nếu không có thì người thực hiện ghi trong danh mục sản phẩm.
 *  - Mục danh mục (nhóm N1–N5, điểm): so trích yếu + nội dung văn bản với danh mục của đơn vị.
 *  - Hạn xử lý: tìm câu "trước ngày dd/mm/yyyy", "chậm nhất ngày …" trong nội dung văn bản.
 * Lãnh đạo luôn xem lại và sửa trước khi bấm giao; phần mềm không tự giao.
 */

const DAY_MS = 86400000;
const DEFAULT_DAYS = 7;
const MIN_SCORE = 8;

/** Bỏ dấu, chữ thường; giữ nguyên độ dài chuỗi (mỗi ký tự → đúng 1 ký tự) để cắt được câu gốc theo vị trí. */
export function foldKeep(s) {
  let out = '';
  for (const ch of (s || '').normalize('NFC')) {
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const c = (base[0] ?? ' ').replace(/[đĐ]/, 'd').toLowerCase();
    out += c.length === 1 && c.charCodeAt(0) < 0xd800 ? c : ' ';
  }
  return out;
}

// Từ hư, địa danh, từ quá chung: bỏ khi so khớp.
const STOP = new Set(
  `ve viec cua va cac cho tai theo tren voi doi nhung mot so nay do la co duoc trong de den tu nam ngay thang
   xa loc quang dong nai thanh pho tinh ubnd uy ban nhan dan dang hdnd v/v kem gui thuc hien trien khai cong van
   ke hoach quyet dinh thong bao giai doan dot nham sau truoc khi phai can cung nhu tham muu`.split(/\s+/),
);

// Vài cách gọi khác nhau của cùng một lĩnh vực (văn bản viết một kiểu, danh mục viết kiểu khác).
const SYNONYMS = [
  [/ky niem chuong|xet tang|huan chuong|bang khen|giay khen|danh hieu/, 'thi dua khen thuong'],
  [/nop luu|ho so luu tru|chinh ly/, 'luu tru tai lieu'],
  [/chuyen doi so|du lieu so|ung dung cntt|cong nghe thong tin/, 'chuyen doi so cong nghe'],
  [/nguoi co cong|thuong binh|liet si/, 'nguoi co cong'],
  [/bao tro xa hoi|tro cap xa hoi/, 'bao tro xa hoi'],
  [/tuyen truyen|truyen thong|thong tin co so/, 'tuyen truyen thong tin'],
  [/the duc|the thao|giai dau|hoi thao the/, 'the duc the thao'],
];
const expand = (folded) => SYNONYMS.reduce((t, [re, add]) => (re.test(t) ? `${t} ${add}` : t), folded);

function features(text) {
  const words = (expand(foldKeep(text)).match(/[a-z0-9]+/g) || []).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  const f = new Set(words);
  for (let i = 0; i + 1 < words.length; i++) f.add(`${words[i]} ${words[i + 1]}`);
  return f;
}

const itemText = (it) => [it.section, it.task, it.detail, it.output].filter(Boolean).join(' ');
export const itemLabel = (it) => (it.detail || it.task || it.output || '').replace(/\s+/g, ' ').trim();

/** Xếp hạng mục danh mục theo mức trùng từ (có trọng số độ hiếm của từ trong danh mục). */
export function rankCatalog(items, { summary, content }) {
  const itemFeats = items.map((it) => features(itemText(it)));
  const df = new Map();
  for (const fs of itemFeats) for (const f of fs) df.set(f, (df.get(f) || 0) + 1);
  const n = items.length || 1;
  const idf = (f) => Math.log(1 + n / (df.get(f) || n));
  const sumF = features(summary);
  const bodyF = features((content || '').slice(0, 8000));
  return items
    .map((it, i) => {
      let score = 0;
      for (const f of itemFeats[i]) {
        const w = (f.includes(' ') ? 2 : 1) * idf(f);
        if (sumF.has(f)) score += 3 * w;
        else if (bodyF.has(f)) score += w;
      }
      return { item: it, score: score / Math.sqrt(itemFeats[i].size + 4) };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

const DATE_PATTERNS = [
  /(truoc|cham nhat|han chot|khong qua|han)\s*(la\s*)?(ngay\s*)?(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}))?/g,
  /(truoc|cham nhat|han chot|khong qua)\s*(la\s*)?ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})(?:\s*nam\s*(\d{4}))?/g,
];

const NEXT_YEAR_DAYS = 120; // hạn không ghi năm, ngày đã qua: chỉ hiểu là năm sau khi còn trong khoảng này

/** Các hạn tìm được trong văn bản (chỉ lấy ngày từ hôm nay trở đi), kèm câu gốc chứa hạn. */
export const findDeadlines = (text, now) => scanDeadlines(text, now).found;

/** `passed`: văn bản có ghi hạn nhưng hạn đã qua. */
function scanDeadlines(text, now = new Date()) {
  if (!text) return { found: [], passed: false };
  let passed = false;
  // PDF ngắt dòng giữa câu: nối dòng đơn lại (chỉ giữ ngắt đoạn) để cắt được trọn câu chứa hạn.
  text = text.replace(/([^\n])\n(?!\n)/g, '$1 ');
  const folded = foldKeep(text);
  const orig = [...text.normalize('NFC')];
  const year = new Date(now.getTime() + 7 * 3600000).getUTCFullYear();
  const today = new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);
  const found = new Map();
  for (const re of DATE_PATTERNS) {
    for (const m of folded.matchAll(re)) {
      const nums = m.slice(1).filter((x) => x && /^\d+$/.test(x));
      const [d, mo, y] = nums;
      const isoIn = (yy) => `${yy}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
      let iso = isoIn(y ?? year);
      // Cuối năm, văn bản ghi "trước ngày 15/01" là nói tháng 1 năm sau.
      if (!y && iso < today && new Date(`${isoIn(year + 1)}T00:00:00Z`) - new Date(`${today}T00:00:00Z`) <= NEXT_YEAR_DAYS * DAY_MS) iso = isoIn(year + 1);
      const dt = new Date(`${iso}T00:00:00Z`);
      if (Number.isNaN(dt.getTime()) || dt.getUTCDate() !== Number(d)) continue;
      if (iso < today) {
        passed = true;
        continue;
      }
      // Cắt câu chứa hạn: lùi/tiến đến dấu chấm, chấm phẩy hoặc xuống dòng.
      let s = m.index;
      while (s > 0 && m.index - s < 220 && !/[.;\n]/.test(folded[s - 1])) s--;
      let e = m.index + m[0].length;
      while (e < folded.length && e - m.index < 160 && !/[.;\n]/.test(folded[e])) e++;
      const sentence = orig.slice(s, e).join('').replace(/\s+/g, ' ').trim();
      const isReport = /bao cao|gui ve|gui ket qua|tong hop/.test(folded.slice(s, e));
      if (!found.has(iso)) found.set(iso, { date: iso, sentence, isReport });
    }
  }
  return { found: [...found.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6), passed };
}

const TYPE_PREFIX = { KH: 'Triển khai Kế hoạch', CV: 'Xử lý Công văn', QĐ: 'Thực hiện Quyết định', QD: 'Thực hiện Quyết định', TB: 'Thực hiện Thông báo', BC: 'Nghiên cứu Báo cáo', CT: 'Thực hiện Chỉ thị', NQ: 'Thực hiện Nghị quyết', CĐ: 'Thực hiện Công điện', HD: 'Thực hiện Hướng dẫn' };

/** Tên việc gợi ý từ loại văn bản (theo số ký hiệu) và trích yếu. */
export function mainTitle(doc) {
  let s = (doc.summary || '').replace(/\s+/g, ' ').trim().replace(/^(v\/v|về việc)\s*/i, '');
  if (s && s === s.toUpperCase()) s = s.charAt(0) + s.slice(1).toLowerCase(); // trích yếu viết HOA toàn bộ
  const code = (doc.number || '').split('/')[1]?.split('-')[0]?.toUpperCase();
  // "KH Triển khai…", "Công văn hướng dẫn…": bỏ tên loại văn bản ở đầu trích yếu vì tiền tố đã nói rồi.
  if (TYPE_PREFIX[code]) s = s.replace(/^(kh|cv|kế hoạch|công văn|quyết định|thông báo|báo cáo|tờ trình)\s+/i, '');
  s = s.charAt(0).toUpperCase() + s.slice(1);
  const prefix = TYPE_PREFIX[code] ? `${TYPE_PREFIX[code]} ${doc.number}` : doc.number ? `Xử lý văn bản ${doc.number}` : '';
  const title = prefix ? `${prefix}: ${s}` : s;
  return title.length > 300 ? `${title.slice(0, 297)}…` : title;
}

const foldName = (s) => foldKeep(s).replace(/\s+/g, ' ').trim();

function usersByNames(names, users) {
  const out = [];
  for (const n of names) {
    const u = users.find((x) => foldName(x.name) === foldName(n));
    if (u && !out.some((x) => sameId(x._id, u._id))) out.push(u);
  }
  return out;
}

const toInput = (d) => new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);

export async function suggestTasks(user, doc, unit, now = new Date()) {
  const [items, users] = await Promise.all([
    CatalogItem.find(unitFilter(unit)).lean(),
    User.find({ ...unitFilter(unit), role: { $ne: 'admin' }, active: { $ne: false } }).select('name role').lean(),
  ]);
  const assignable = users.filter((u) => !sameId(u._id, user._id));
  const ranked = rankCatalog(items, doc);
  // Khớp yếu thì không tự gắn mục danh mục (chỉ đưa vào danh sách gợi ý để lãnh đạo tự chọn).
  const best = ranked[0] && ranked[0].score >= MIN_SCORE ? ranked[0] : null;

  // Người thực hiện: XLC trước, sau đó đến người thực hiện của mục danh mục khớp nhất.
  const xlc = usersByNames((doc.handler || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean), assignable);
  let people = xlc.map((u) => ({ user: u, why: 'Có tên ở cột XLC trên DNIS' }));
  if (!people.length && best) {
    people = usersByNames(best.item.performerNames || [], assignable)
      .slice(0, 1)
      .map((u) => ({ user: u, why: 'Người thực hiện của mục danh mục khớp nhất' }));
  }
  if (!people.length) people = [{ user: null, why: 'Chưa tìm được người phù hợp, đồng chí chọn giúp' }];

  const { found: deadlines, passed } = scanDeadlines(doc.content, now);
  const work = deadlines.find((d) => !d.isReport) ?? deadlines[0];
  const fallback = doc.deadline ? toInput(doc.deadline) : toInput(new Date(now.getTime() + DEFAULT_DAYS * DAY_MS));
  let deadlineWhy = work
    ? `Hạn lấy từ văn bản: “${work.sentence}”`
    : doc.deadline
      ? 'Hạn chung của văn bản'
      : `${passed ? 'Hạn ghi trong văn bản đã qua' : 'Văn bản không ghi hạn'}, tạm để ${DEFAULT_DAYS} ngày`;

  const catalogOf = (r) =>
    r && { id: String(r.item._id), label: itemLabel(r.item), complexity: r.item.complexity ?? null, points: r.item.points ?? null };
  const catalogWhy = best
    ? `Khớp danh mục: “${itemLabel(best.item)}”${best.item.complexity ? ` (${best.item.complexity}${best.item.points ? `, ${best.item.points} điểm` : ''})` : ''}`
    : ranked.length
      ? 'Chưa chắc chắn mục danh mục nào: đồng chí chọn mức độ, hoặc bấm một mục gợi ý bên dưới'
      : 'Không khớp mục danh mục nào: đồng chí chọn mức độ';

  const fmt = (iso) => iso.split('-').reverse().join('/');
  const others = deadlines.filter((d) => d !== work && !d.isReport);
  if (others.length) deadlineWhy += ` (văn bản còn mốc: ${others.map((d) => fmt(d.date)).join(', ')}, đồng chí có thể chia thêm dòng theo từng mốc)`;
  const title = mainTitle(doc);
  const rows = people.map((p) => ({
    title,
    assignee: p.user ? { id: String(p.user._id), name: p.user.name } : null,
    deadline: work?.date ?? fallback,
    tentative: !work && !doc.deadline,
    level: best?.item.complexity ?? 'N2',
    catalogItem: catalogOf(best),
    reasons: [p.why, catalogWhy, deadlineWhy],
  }));

  // Văn bản yêu cầu báo cáo với hạn riêng → thêm một dòng "Báo cáo kết quả" cho người chủ trì.
  const report = deadlines.find((d) => d.isReport && d.date !== rows[0].deadline);
  if (report) {
    const rep = rankCatalog(items.filter((it) => /bao cao/.test(foldKeep(`${it.output} ${it.detail}`))), { summary: `báo cáo ${doc.summary}`, content: '' })[0];
    rows.push({
      kind: 'bao_cao',
      title: `Báo cáo kết quả thực hiện ${doc.number || 'văn bản'}`.slice(0, 300),
      assignee: rows[0].assignee,
      deadline: report.date,
      level: rep?.item.complexity ?? 'N1',
      catalogItem: rep && rep.score >= MIN_SCORE ? catalogOf(rep) : null,
      reasons: ['Văn bản yêu cầu gửi báo cáo với hạn riêng; báo cáo là một sản phẩm riêng nên được tính điểm KPI riêng', `Hạn lấy từ văn bản: “${report.sentence}”`],
    });
  }

  return {
    rows,
    alternatives: ranked.slice(best ? 1 : 0, best ? 4 : 3).map((r) => ({ ...catalogOf(r), performers: r.item.performerNames ?? [] })),
    hasContent: Boolean(doc.content),
  };
}
