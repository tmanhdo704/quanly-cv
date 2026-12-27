/**
 * Đồng bộ một chiều DNIS → phần mềm (tiện ích Chrome chỉ ĐỌC DNIS rồi gửi sang):
 *  - văn bản đến trong danh sách của lãnh đạo/văn thư → văn bản trong phần mềm (kèm file);
 *  - lãnh đạo "Chuyển xử lý"/"Chuyển tiếp văn bản" trên DNIS → tự giao việc cho đúng người trong phần mềm.
 * Chỉ xét các bước chuyển từ ngày bắt đầu dùng tiện ích (không tạo lại việc của các tháng trước).
 */
import { CatalogItem, Document } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { commitTask, prepareTask } from '../routes/tasks.js';
import { completeCoordinators } from './coordination.js';
import { findExisting, keepFirst, norm } from '../routes/documents.js';
import { canAssignTo, getPermissionMatrix, permsFor } from './permissions.js';
import { suggestTasks, mainTitle } from './suggest.js';
import { dnisKey, isForwardAction, parseLog } from './dnisLog.js';
import { resolveUnit, unitFilter } from './units.js';
import { badRequest, formatDateVN, parseDeadline, sameId } from '../utils.js';

const DAY_MS = 86400000;
const MAX_FILE_TRIES = 5;
const SKEW_MS = 15 * 60000; // đồng hồ DNIS và phần mềm có thể lệch nhau
// Việc phụ của cùng người trong cùng lần chuyển (báo cáo riêng…): "<mã>|<người>|2". Không tính là việc chính của người đó.
const EXTRA_REF = /\|[^|]+\|\d+$/;
const PH_SHARE = 20; // tỷ lệ tham gia mặc định của mỗi người phối hợp (lãnh đạo sửa được trong phần mềm)

const START_SKEW_MS = 2 * 60000;
/** Mốc bắt đầu: đúng lúc kết nối lần đầu (trừ 2 phút lệch giờ với DNIS). Văn bản đã chuyển trước lúc này là việc cũ, không tự giao. */
export function syncStart(user) {
  const at = user.dnisSync?.boundAt ?? user.dnisSync?.createdAt ?? new Date();
  return new Date(at.getTime() - START_SKEW_MS);
}

const toIsoDay = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || '').trim());
  const d = m && new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00+07:00`);
  return d && !Number.isNaN(d.getTime()) ? d : undefined;
};
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Các dòng văn bản đến đọc từ danh sách DNIS. kind: 'pending' (chờ xử lý/văn bản mới) hoặc 'done' (đã xử lý, có cột XLC).
 * Văn bản chờ xử lý thì tạo mới. Văn bản đã xử lý mà phần mềm chưa có thì KHÔNG tạo (thường là việc cũ trước khi kết nối): trả về `probe`
 * để tiện ích đọc lịch sử; chỉ khi lãnh đạo chuyển sau lúc kết nối mới nhập (probeRow). Văn bản đã có thì cập nhật mã DNIS, XLC.
 */
/** Văn bản "Chỉ để biết" không lưu vào Rõ Việc: xoá nội dung, chỉ giữ mã DNIS (để đồng bộ không nhập lại). Có việc gắn rồi thì không xoá. */
export const PURGED_SUMMARY = '(Chỉ để biết, không lưu nội dung)';
export async function purgeForInfo(doc) {
  if (await Task.exists({ document: doc._id, status: { $ne: 'huy' } })) return false;
  await Document.updateOne(
    { _id: doc._id },
    {
      $set: { summary: PURGED_SUMMARY, number: '', issuer: '', arrivalNumber: '', direction: '', content: '', handler: '', files: [], dnisFiles: [], purgedAt: new Date() },
      $unset: { issuedDate: 1, deadline: 1, dnisDraft: 1, dnisRoles: 1, dnisNote: 1, dnisReplies: 1, dnisFileTries: 1 },
    },
    { timestamps: false },
  );
  return true;
}

export async function upsertRows(user, unit, rows, now = new Date(), { confirmed = false } = {}) {
  const start = syncStart(user);
  let created = 0;
  let updated = 0;
  const needFiles = [];
  const probe = [];
  let skipped = 0;
  // Phần lớn các dòng là văn bản đã có: đọc cả loạt một lần thay vì 2 lệnh mỗi dòng (tiện ích gửi 3 phút một lượt).
  const ids = rows.map((r) => r.dnisId).filter(Boolean);
  const known = new Map((await Document.find({ ...unitFilter(unit), dnisId: { $in: ids } }).select('-content').sort({ _id: -1 })).map((d) => [d.dnisId, d]));
  for (const r of rows) {
    const row = {
      dnisId: r.dnisId,
      summary: clean(r.summary, 1000),
      number: clean(r.number, 100).replace(/\s*([-/.])\s*/g, '$1'),
      issuedDate: toIsoDay(r.issuedDate),
      receivedDate: toIsoDay(r.receivedDate),
      issuer: clean(r.issuer, 300),
      arrivalNumber: clean(r.arrivalNumber, 50),
    };
    if (!row.summary) continue;
    const xlc = clean(r.xlc, 300);
    const dl = toIsoDay(r.deadline);
    const deadline = dl ? parseDeadline(new Date(dl.getTime() + 7 * 3600000).toISOString().slice(0, 10)) : undefined;
    let doc = known.get(row.dnisId) ?? (await findExisting(unit, row));
    if (!doc) {
      if (r.kind !== 'pending' && !confirmed) {
        skipped += 1;
        if (row.receivedDate && row.receivedDate >= new Date(start.getTime() - 4 * DAY_MS) && probe.length < 30) probe.push(row.dnisId);
        continue;
      }
      const made = await Document.create({ ...row, handler: xlc, deadline, source: 'dnis', dnisFrom: user.dnisSync?.dnisUser, createdBy: user._id, unit });
      if (!sameId((await keepFirst(unit, made))._id, made._id)) continue; // máy khác vừa tạo
      created += 1;
      if (r.hasFiles) needFiles.push(row.dnisId);
      continue;
    }
    const full = known.get(row.dnisId) ?? (await Document.findById(doc._id));
    // "Chỉ để biết": không nhập lại, không cập nhật nội dung.
    if (full.forInfo) continue;
    let changed = false;
    // Đã chọn lại "Giao việc" sau khi xoá nội dung: lấy lại nội dung từ DNIS.
    if (full.purgedAt) {
      Object.assign(full, { summary: row.summary, number: row.number, issuer: row.issuer, arrivalNumber: row.arrivalNumber, issuedDate: row.issuedDate, receivedDate: row.receivedDate ?? full.receivedDate, purgedAt: undefined });
      changed = true;
    }
    if (!full.dnisId) (full.dnisId = row.dnisId), (changed = true);
    if (xlc && xlc !== full.handler) (full.handler = xlc), (changed = true);
    if (deadline && !full.deadline) (full.deadline = deadline), (changed = true);
    if (changed) {
      await full.save();
      updated += 1;
    }
    if (r.hasFiles && ((!full.files.length && !full.dnisFiles.length) || (full.dnisFileTries > 0 && full.dnisFileTries < MAX_FILE_TRIES)) && full.source === 'dnis' && full.createdAt >= new Date(now.getTime() - 30 * DAY_MS)) needFiles.push(full.dnisId);
  }
  return { created, updated, skipped, needFiles: [...new Set(needFiles)], probe: [...new Set(probe)] };
}

/**
 * Đọc trọn danh sách "chờ xử lý" của lãnh đạo: văn bản tiện ích của chính lãnh đạo này đưa vào mà không còn trong danh sách
 * là lãnh đạo đã xử lý trên DNIS (ghi dnisLeftAt; không giao việc trong phòng thì thôi coi là chờ xử lý). Quay lại hộp chờ thì bỏ dấu.
 */
export async function markPendingBox(user, unit, ids, now = new Date()) {
  const base = { ...unitFilter(unit), source: 'dnis', dnisFrom: user.dnisSync?.dnisUser };
  const left = await Document.updateMany(
    { ...base, dnisId: { $type: 'string', $nin: ids }, dnisLeftAt: null, createdAt: { $gte: new Date(now.getTime() - 45 * DAY_MS) } },
    { $set: { dnisLeftAt: now } },
    { timestamps: false },
  );
  const back = await Document.updateMany({ ...base, dnisId: { $in: ids }, dnisLeftAt: { $ne: null } }, { $unset: { dnisLeftAt: 1 } }, { timestamps: false });
  return { left: left.modifiedCount, back: back.modifiedCount };
}

/** Văn bản đã xử lý mà phần mềm chưa có: chỉ nhập khi lịch sử cho thấy chính lãnh đạo này chuyển sau lúc kết nối. */
export async function probeRow(user, unit, row, logs, now = new Date()) {
  const start = syncStart(user);
  const mine = logs.flatMap((h) => parseLog(h)).some((e) => isForwardAction(e.action) && e.at && e.at >= start && e.by?.u === user.dnisSync?.dnisUser && e.to.some((p) => p.u));
  return mine ? upsertRows(user, unit, [{ ...row, kind: 'done' }], now, { confirmed: true }) : { created: 0, updated: 0, needFiles: [], probe: [] };
}

/** Văn bản cần tiện ích đọc lại lịch sử xử lý: văn bản DNIS trong 45 ngày, cái lâu chưa đọc trước. */
export async function watchList(unit, now = new Date()) {
  const docs = await Document.find({ ...unitFilter(unit), dnisId: { $type: 'string' }, createdAt: { $gte: new Date(now.getTime() - 45 * DAY_MS) } })
    .select('dnisId dnisCheckedAt')
    .sort({ dnisCheckedAt: 1, createdAt: -1 })
    .limit(15)
    .lean();
  // Đánh dấu ngay khi phát ra: văn bản không có lịch sử hoặc đọc lỗi cũng xuống cuối hàng, không chiếm chỗ văn bản khác.
  // Không đổi updatedAt để màn hình của mọi người không tự tải lại vì lượt đọc định kỳ.
  await Document.updateMany({ _id: { $in: docs.map((d) => d._id) } }, { dnisCheckedAt: now }, { timestamps: false });
  return docs.map((d) => d.dnisId);
}

export async function withPerms(user) {
  user.$locals.perms = permsFor(user.role, await getPermissionMatrix());
  user.$locals.unit = await resolveUnit(user, null);
  return user;
}

/** Tài khoản trong phần mềm của một người trên DNIS: theo tên đăng nhập DNIS đã ghép, nếu chưa thì theo họ tên (chỉ khi đúng một người). */
function userMapper(people) {
  const byName = new Map();
  for (const u of people) {
    const k = norm(u.name);
    byName.set(k, byName.has(k) ? null : u);
  }
  return (p) => {
    // So theo dạng đã mã hoá: tài khoản cũ có thể còn lưu tên DNIS toàn chữ số (trước bản 1.5.0).
    const known = p.u && people.find((u) => u.dnisUsername && dnisKey(u.dnisUsername) === dnisKey(p.u));
    if (known) return known;
    const u = byName.get(norm(p.name));
    return u && !u.dnisUsername ? u : null;
  };
}

const unitPeople = (unit) => User.find({ ...unitFilter(unit), active: true, role: { $ne: 'admin' } }).select('name role dnisUsername unit active');
const isoDay = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);

/**
 * Gợi ý chia việc hiện trong cửa sổ Chuyển xử lý của DNIS. people: cán bộ trong cây chọn người nhận { u, name }.
 * Đã có bảng lãnh đạo sửa trước đó thì trả lại bảng đó.
 */
export async function planFor(user, doc, dnisPeople, now = new Date()) {
  const people = await unitPeople(doc.unit);
  const map = userMapper(people);
  const choices = [];
  for (const p of dnisPeople) {
    const u = map({ ...p, u: dnisKey(p.u) });
    if (u && canAssignTo(user, u) && !choices.some((c) => sameId(c.id, u._id))) choices.push({ u: p.u, name: u.name, id: String(u._id) });
  }
  const uOf = (id) => choices.find((c) => sameId(c.id, id))?.u ?? null;
  const existing = await Task.find({ document: doc._id, status: { $ne: 'huy' } }).select('title assignee status').populate('assignee', 'name').lean();
  let rows;
  const draft = doc.dnisDraft && sameId(doc.dnisDraft.by, user._id) && doc.dnisDraft;
  if (draft) {
    const items = new Map((await CatalogItem.find({ _id: { $in: draft.rows.map((r) => r.catalogItem).filter(Boolean) } }).lean()).map((i) => [String(i._id), i]));
    rows = draft.rows.map((r) => ({
      title: r.title,
      u: uOf(r.user),
      role: r.role,
      deadline: isoDay(r.deadline),
      level: r.level,
      catalogItem: r.catalogItem ? { id: String(r.catalogItem), label: items.get(String(r.catalogItem))?.detail || items.get(String(r.catalogItem))?.task || '' } : null,
      reasons: ['Bảng đồng chí đã sửa lần trước'],
    }));
  } else {
    const s = (await suggestTasks(user, doc, doc.unit, now)).rows;
    const mainId = s[0]?.assignee?.id;
    rows = s.map((r) => ({
      title: r.title,
      u: r.assignee ? uOf(r.assignee.id) : null,
      role: r.kind === 'bao_cao' || r === s[0] || r.assignee?.id === mainId ? 'chu_tri' : 'phoi_hop',
      report: r.kind === 'bao_cao' || undefined,
      deadline: r.deadline,
      level: r.level,
      catalogItem: r.catalogItem ? { id: r.catalogItem.id, label: r.catalogItem.label } : null,
      reasons: r.reasons,
    }));
  }
  return {
    document: { id: String(doc._id), number: doc.number, summary: doc.summary },
    forInfo: Boolean(doc.forInfo),
    hasContent: Boolean(doc.content),
    direction: (doc.direction || '').trim(),
    draft: Boolean(draft),
    rows,
    choices: choices.map(({ u, name }) => ({ u, name })),
    existing: existing.map((t) => ({ title: t.title, name: t.assignee?.name ?? '', status: t.status })),
  };
}

/** Lưu bảng chia việc lãnh đạo đã sửa trên DNIS. Chưa giao gì: chỉ giao khi lịch sử DNIS cho thấy đã chuyển. */
export async function saveDraft(user, doc, rows, dnisPeople, now = new Date()) {
  const people = await unitPeople(doc.unit);
  const map = userMapper(people);
  const out = [];
  for (const [i, r] of rows.entries()) {
    const p = dnisPeople.find((x) => x.u === r.u);
    const u = p && map({ ...p, u: dnisKey(p.u) });
    if (!u || !canAssignTo(user, u)) throw badRequest(`Dòng ${i + 1}: chọn người thực hiện có tài khoản trong phần mềm.`);
    const deadline = parseDeadline(r.deadline);
    if (!deadline || deadline <= now) throw badRequest(`Dòng ${i + 1}: hạn phải sau thời điểm hiện tại.`);
    if (r.catalogItem && !(await CatalogItem.exists({ _id: r.catalogItem, ...unitFilter(doc.unit) }))) throw badRequest(`Dòng ${i + 1}: không tìm thấy mục danh mục.`);
    out.push({ title: r.title, user: u._id, u: dnisKey(r.u), role: r.role, deadline, level: r.level, catalogItem: r.catalogItem ?? null });
  }
  // Ghép theo họ tên thì ghi nhớ tên đăng nhập DNIS (như khi đọc lịch sử), để ô đã tích trên DNIS ghép được đúng người.
  for (const r of out) {
    const u = people.find((x) => sameId(x._id, r.user));
    if (u.dnisUsername || (await User.exists({ dnisUsername: r.u }))) continue;
    u.dnisUsername = r.u;
    await User.updateOne({ _id: u._id }, { dnisUsername: r.u });
  }
  // Một người chỉ có một vai trong một văn bản; việc thứ hai của cùng người là sản phẩm riêng.
  for (const r of out) {
    const first = out.find((x) => sameId(x.user, r.user));
    if (first.role !== r.role) throw badRequest(`${people.find((u) => sameId(u._id, r.user)).name} vừa xử lý chính vừa phối hợp: chọn một vai trò.`);
  }
  if (!out.some((r) => r.role === 'chu_tri')) throw badRequest('Chọn ít nhất một người xử lý chính.');
  await Document.updateOne({ _id: doc._id }, { $set: { dnisDraft: { rows: out, by: user._id, at: now } }, $unset: { dnisCheckedAt: 1 } }, { timestamps: false });
}

/** Ô đang tích trên DNIS lúc lãnh đạo chuyển. Chỉ là gợi ý vai trò; việc chỉ được giao khi lịch sử DNIS xác nhận đã chuyển. */
export async function saveRoles(user, doc, { xlc, ph, xem = [], deadline }, now = new Date()) {
  [xlc, ph, xem] = [xlc, ph, xem].map((a) => a.map(dnisKey));
  await Document.updateOne({ _id: doc._id }, { $set: { dnisRoles: { xlc, ph, xem, deadline: deadline || undefined, by: user._id, at: now } }, $unset: { dnisCheckedAt: 1 } }, { timestamps: false });
}

/**
 * Người này đã có việc của văn bản này chưa: do tiện ích tạo, hoặc lãnh đạo giao tay trong phần mềm (khi đó ghi nhớ là việc của
 * lần chuyển này). Việc bị huỷ sau lần chuyển cũng tính là đã có, để không tự tạo lại việc lãnh đạo đã bỏ.
 */
async function alreadyAssigned(doc, user, ref, at) {
  if (await Task.exists({ dnisRef: ref })) return true;
  const tasks = await Task.find({ document: doc._id, assignee: user._id, dnisRef: { $not: EXTRA_REF } }).select('status statusHistory dnisRef').sort({ createdAt: 1, _id: 1 });
  const live = tasks.find((t) => t.status !== 'huy');
  const dropped = tasks.find((t) => t.status === 'huy' && t.statusHistory.at(-1)?.at >= at);
  const found = live ?? dropped;
  if (!found) return false;
  if (!found.dnisRef) {
    await Task.updateOne({ _id: found._id }, { dnisRef: ref }, { timestamps: false }).catch((err) => {
      if (err.code !== 11000) throw err;
    });
  }
  return true;
}

/** Chừa tỷ trọng cho người phối hợp mới của một việc chủ trì đã có (tổng cả nhóm ≤ 100%, chủ trì giữ ít nhất 40%). Trả về tỷ trọng mỗi người. */
async function makeRoom(main, want, count) {
  const others = await Task.find({ coordinationOf: main._id, status: { $ne: 'huy' } }).select('share').lean();
  const used = others.reduce((n, t) => n + (t.share ?? 0), 0);
  const free = 100 - used - main.share;
  // Việc đã xong thì không đổi tỷ trọng nữa, chỉ dùng phần còn trống.
  const canTake = main.status === 'hoan_thanh' ? 0 : Math.max(0, main.share - 40);
  const each = Math.min(want, Math.floor((free + canTake) / count));
  if (each < 1) return 0;
  const take = each * count - free;
  if (take > 0) {
    main.share -= take;
    await main.save();
  }
  return each;
}

/** Ô đã tích, hạn đã gõ chỉ dùng cho lần chuyển của chính người đó, sau khi ghi (cho lệch giờ một chút). */
const fitsRoles = (x, actor, ev) => sameId(x.by, actor._id) && ev.at >= new Date(new Date(x.at).getTime() - SKEW_MS);

/**
 * Lịch sử DNIS chỉ ghi người xử lý chính ở "Chuyển tới", không ghi người phối hợp. Ô phối hợp tiện ích ghi lại lúc lãnh đạo bấm Chuyển
 * thì có đủ: bước chuyển của chính lãnh đạo đó, tới người xử lý chính đã tích, thì thêm người phối hợp đã tích vào người nhận.
 * Tên đăng nhập DNIS chưa ghép được thì ghép theo bảng chia việc của lãnh đạo đó (dòng có ghi tên đăng nhập; hoặc chỉ còn đúng
 * một người phối hợp trong bảng chưa có tên đăng nhập). Không ghép được thì báo.
 */
function addTickedCoordinators(doc, events, people, mapper, notes) {
  const roles = doc.dnisRoles;
  if (!roles?.ph?.length || !roles.xlc?.length) return;
  const actor = people.find((u) => sameId(u._id, roles.by));
  if (!actor) return;
  const rows = doc.dnisDraft && sameId(doc.dnisDraft.by, roles.by) ? doc.dnisDraft.rows : [];
  const known = (k) => mapper({ u: k, name: '' });
  const rowOf = (k) => rows.find((r) => r.u === k);
  const userOf = (k) => {
    const u = known(k);
    if (u) return u;
    const row = rowOf(k);
    if (row) return people.find((x) => sameId(x._id, row.user));
    const left = roles.ph.filter((x) => !roles.xlc.includes(x) && !known(x) && !rowOf(x));
    // Người trong bảng đã có tên đăng nhập DNIS thì ô của họ đã ghép ở trên, không phải người còn thiếu.
    const ids = [...new Set(rows.filter((r) => r.role === 'phoi_hop' && !r.u).map((r) => String(r.user)))];
    const cands = ids.map((id) => people.find((x) => String(x._id) === id)).filter((x) => x && !x.dnisUsername);
    return left.length === 1 && cands.length === 1 ? cands[0] : null;
  };
  for (const e of events) {
    if (!sameId(mapper(e.by)?._id, actor._id) || !fitsRoles(roles, actor, e)) continue;
    const keys = e.to.map((p) => p.u).filter(Boolean);
    if (!roles.xlc.some((k) => keys.includes(k))) continue;
    for (const k of roles.ph) {
      if (keys.includes(k) || roles.xlc.includes(k)) continue;
      const u = userOf(k);
      if (u) e.to.push({ name: u.name, u: k });
      else notes.push(`Chưa ghép được người phối hợp ${k} (tên đăng nhập DNIS) với tài khoản trong phần mềm nên chưa giao`);
    }
  }
}

/**
 * Lịch sử xử lý của một văn bản đến (các bảng log HTML) → tự giao việc.
 * Trả về { created: [{ name, role }], notes: [] }.
 */
export async function applyLog(syncUser, doc, logs, now = new Date()) {
  const start = syncStart(syncUser);
  const forwards = logs.flatMap((h) => parseLog(h)).filter((e) => isForwardAction(e.action) && e.at && e.by?.u);
  const events = forwards.filter((e) => e.at >= start);
  const people = await unitPeople(doc.unit);
  const mapper = userMapper(people);
  // Ghép theo họ tên lần đầu thì ghi nhớ tên đăng nhập DNIS.
  const mapUser = async (p) => {
    const u = mapper(p);
    if (!u || u.dnisUsername) return u;
    if (await User.exists({ dnisUsername: p.u })) return null;
    u.dnisUsername = p.u;
    await User.updateOne({ _id: u._id }, { dnisUsername: p.u });
    return u;
  };
  const xlcNames = new Set((doc.handler || '').split(/[,;]/).map(norm).filter(Boolean));
  const notes = [];
  const created = [];
  addTickedCoordinators(doc, events, people, mapper, notes);

  // Chính lãnh đạo này đã chuyển trước lúc kết nối (hoặc trong lúc mất kết nối) mà phần mềm chưa có việc: không tự giao, chỉ nhắc.
  const before = forwards.filter((e) => e.at < start && e.by.u === syncUser.dnisSync?.dnisUser && e.to.some((p) => p.u && mapper(p)));
  if (before.length && !events.length && !(await Task.exists({ document: doc._id }))) {
    notes.push(`đã chuyển trên DNIS ngày ${formatDateVN(before.at(-1).at)}, trước lúc kết nối tiện ích nên không tự giao; cần theo dõi thì bấm Giao việc`);
  }

  for (const e of events) {
    const actor = await mapUser(e.by);
    if (!actor) {
      // Lịch sử có cả các bước ở cấp trên (UBND xã chuyển cho các phòng, cho lãnh đạo phòng): không phải việc của phòng nên bỏ qua.
      // Chỉ báo khi người chưa ghép được chuyển thẳng cho chuyên viên của phòng (có thể là lãnh đạo phòng tên viết khác).
      const staff = e.to.filter((p) => p.u).map(mapper).filter((u) => u && u.role !== 'lanh_dao');
      if (staff.length) notes.push(`${e.by.name} chuyển văn bản cho ${staff.map((u) => u.name).join(', ')} trên DNIS nhưng chưa ghép được với tài khoản trong phần mềm nên chưa giao`);
      continue;
    }
    await withPerms(actor);
    const seen = doc.dnisRoles && fitsRoles(doc.dnisRoles, actor, e) ? doc.dnisRoles : null;
    const onlyWatch = new Set((seen?.xem ?? []).filter((x) => !seen.xlc.includes(x) && !seen.ph.includes(x)));
    const recips = [];
    for (const p of e.to.filter((x) => x.u && !onlyWatch.has(x.u))) {
      const u = await mapUser(p);
      if (u && canAssignTo(actor, u)) recips.push({ p, u });
      else if (!u) notes.push(`Chưa ghép được ${p.name} (DNIS) với tài khoản trong phần mềm`);
    }
    if (!recips.length) continue;
    // Bảng chia việc lãnh đạo đã sửa trên DNIS (nếu có) chỉ dùng cho lần chuyển của chính người đó, sau khi soạn bảng.
    const fitsEvent = (x) => (ev) => ev.at >= new Date(new Date(x.at).getTime() - SKEW_MS);
    const fits = (x) => x && sameId(x.by, actor._id) && fitsEvent(x)(e);
    // Lãnh đạo chọn "Chỉ để biết" trước khi chuyển: không tạo việc.
    if (fits(doc.forInfo)) {
      notes.push('lãnh đạo chọn "Chỉ để biết": không giao việc, không tính KPI');
      continue;
    }
    const draft = fits(doc.dnisDraft) ? doc.dnisDraft : null;
    const roles = seen;
    const lead = draft?.rows.find((x) => x.role === 'chu_tri');
    const draftOf = (r) => (draft ? draft.rows.filter((x) => sameId(x.user, r.u._id)) : []);
    // Người có trong bảng nhưng không được chuyển ở bước nào thì không giao, báo lãnh đạo (tới khi người đó có việc của văn bản).
    if (draft) {
      const sent = new Set(events.filter(fitsEvent(draft)).flatMap((x) => x.to.filter((p) => p.u).map((p) => String(mapper(p)?._id))));
      for (const id of new Set(draft.rows.map((x) => String(x.user)))) {
        const u = people.find((x) => String(x._id) === id);
        if (u && !sent.has(id) && !(await Task.exists({ document: doc._id, assignee: u._id, status: { $ne: 'huy' } }))) notes.push(`${u.name} có trong bảng chia việc nhưng không được chuyển trên DNIS nên chưa giao`);
      }
    }
    const refOf = (r) => `${doc.dnisId}|${r.p.u}`;
    const todo = [];
    for (const r of recips) if (!(await alreadyAssigned(doc, r.u, refOf(r), e.at))) todo.push(r);
    if (!todo.length) continue;

    const drafted = recips.filter((r) => draftOf(r).length);

    // Ai xử lý chính: ô đã tích lúc chuyển → bảng đã sửa → cột XLC của danh sách đã xử lý → chuyển cho một người thì là người đó.
    const isXlc = (r) => xlcNames.has(norm(r.u.name)) || xlcNames.has(norm(r.p.name));
    let isMain;
    if (roles && recips.some((r) => roles.xlc.includes(r.p.u))) isMain = (r) => roles.xlc.includes(r.p.u);
    else if (drafted.length) isMain = (r) => draftOf(r)[0]?.role === 'chu_tri';
    else if (recips.length === 1) isMain = () => true;
    else if (recips.some(isXlc)) isMain = isXlc;
    if (!isMain || !recips.some(isMain)) {
      notes.push('Chưa rõ ai xử lý chính: mở danh sách "Văn bản đến đã xử lý" trên DNIS để tiện ích đọc cột XLC');
      continue;
    }
    const suggested = (await suggestTasks(actor, doc, doc.unit, e.at)).rows;
    const plan = suggested.find((x) => x.kind !== 'bao_cao');
    // Hạn lãnh đạo gõ lúc chuyển → hạn ghi trong văn bản, hạn DNIS → tạm 7 ngày ("hạn tạm": chưa ai đặt, không tính chậm tới khi lãnh đạo xác nhận).
    const typed = parseDeadline(roles?.deadline);
    const tentative = !typed && (!plan || Boolean(plan.tentative));
    const report = draft ? null : suggested.find((x) => x.kind === 'bao_cao');
    const future = (d) => (d && d > now ? d : new Date(now.getTime() + DAY_MS));
    const rowOf = (x) => ({ title: x.title, deadline: future(new Date(x.deadline)), level: x.level, catalogItem: x.catalogItem ?? undefined });
    const planRow = { title: plan?.title || mainTitle(doc), deadline: future(typed ?? parseDeadline(plan?.deadline) ?? new Date(e.at.getTime() + 7 * DAY_MS)), tentative, level: plan?.level, catalogItem: plan?.catalogItem?.id };
    const reportRow = report && { title: report.title, deadline: future(parseDeadline(report.deadline)), level: report.level, catalogItem: report.catalogItem?.id };

    // Việc chủ trì đã có (tự tạo lần trước, hoặc lãnh đạo giao tay trong phần mềm): người phối hợp mới gắn vào việc đó.
    let main = await Task.findOne({ document: doc._id, role: 'chu_tri', dnisRef: { $not: EXTRA_REF }, status: { $ne: 'huy' }, assignee: { $in: recips.filter(isMain).map((r) => r.u._id) } }).sort({ createdAt: 1, _id: 1 });
    const mains = todo.filter(isMain);
    const ph = todo.filter((r) => !isMain(r));
    const nMain = recips.filter(isMain).length;
    let phShare = ph.length ? Math.min(PH_SHARE, Math.floor(60 / ph.length)) : 0;
    if (main && ph.length) {
      phShare = await makeRoom(main, phShare, ph.length);
      if (!phShare) {
        notes.push(`Việc chủ trì đã hết tỷ trọng, chưa giao phối hợp cho ${ph.map((r) => r.u.name).join(', ')}`);
        ph.length = 0;
      }
    }
    // Nhiều người cùng xử lý chính: DNIS không ghi tỷ lệ nên chia đều, để một sản phẩm không bị tính 100% nhiều lần.
    const rest = 100 - phShare * ph.length;
    const mainShare = Math.floor(rest / nMain);
    const together = nMain > 1 ? ` DNIS ghi ${nMain} người cùng xử lý chính nên phần mềm chia đều tỷ trọng (${mainShare}%), đồng chí sửa lại nếu cần.` : '';
    const description = `Tự tạo từ DNIS: ${actor.name} chuyển văn bản ${doc.number || ''} ngày ${formatDateVN(e.at)}.`.replace(/\s+/g, ' ');
    const at = e.at > now ? now : e.at;

    /** Giao một việc; máy khác vừa giao đúng việc này thì thôi (trả về việc đó). */
    const give = async (r, { tentative: guess, ...row }, role, share, ref, extra = '') => {
      const t = await prepareTask(actor, { ...row, description: description + extra, assignee: r.u._id, role, share, assignNow: true }, { document: doc, now });
      t.dnisRef = ref;
      if (guess) t.deadlineTentative = true;
      if (role === 'phoi_hop' && main) t.coordinationOf = main._id;
      try {
        await commitTask(t, actor, true, at, 'Nhận văn bản trên DNIS');
      } catch (err) {
        if (err.code !== 11000) throw err;
        return Task.findOne({ dnisRef: ref });
      }
      created.push({ name: r.u.name, role });
      return t;
    };

    for (const r of [...mains, ...ph]) {
      const role = isMain(r) ? 'chu_tri' : 'phoi_hop';
      const rows = draftOf(r).map(rowOf);
      const [drafted1, ...extras] = rows;
      // Đã bấm Điền rồi lại sửa hạn trên DNIS: theo hạn trên DNIS.
      const first = !drafted1 ? planRow : sameId(lead?.user, r.u._id) && typed && roles.at >= draft.at ? { ...drafted1, deadline: future(typed) } : drafted1;
      // Việc phụ (báo cáo riêng, việc thứ hai của cùng người) là sản phẩm riêng nên tính 100%. Tạo trước, để việc đầu là dấu "đã giao xong".
      if (!draft && reportRow && r === mains[0] && !main) extras.push(reportRow);
      for (const [i, x] of extras.entries()) {
        const ref = `${refOf(r)}|${i + 2}`;
        if (!(await Task.exists({ dnisRef: ref }))) await give(r, x, 'chu_tri', 100, ref);
      }
      const t = await give(r, first, role, role === 'chu_tri' ? mainShare : phShare, refOf(r), role === 'chu_tri' ? together : '');
      if (role === 'chu_tri' && !main) main = t;
    }
    // Giao thêm người phối hợp cho việc chủ trì đã duyệt xong: hoàn thành luôn theo chủ trì.
    if (main?.status === 'hoan_thanh') await completeCoordinators(main, actor, at);
  }
  const note = [...new Set(notes)].join('; ').slice(0, 500);
  if (note !== (doc.dnisNote ?? '')) {
    await Document.updateOne({ _id: doc._id }, note ? { $set: { dnisNote: note } } : { $unset: { dnisNote: 1 } });
  }
  return { created, notes: [...new Set(notes)] };
}
