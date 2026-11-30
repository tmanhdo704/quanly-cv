/**
 * Đồng bộ một chiều DNIS → phần mềm (tiện ích Chrome chỉ ĐỌC DNIS rồi gửi sang):
 *  - văn bản đến trong danh sách của lãnh đạo/văn thư → văn bản trong phần mềm (kèm file);
 *  - lãnh đạo "Chuyển xử lý"/"Chuyển tiếp văn bản" trên DNIS → tự giao việc cho đúng người trong phần mềm.
 * Chỉ xét các bước chuyển từ ngày bắt đầu dùng tiện ích (không tạo lại việc của các tháng trước).
 */
import { Document } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { commitTask, prepareTask } from '../routes/tasks.js';
import { findExisting, norm } from '../routes/documents.js';
import { canAssignTo, getPermissionMatrix, permsFor } from './permissions.js';
import { suggestTasks, mainTitle } from './suggest.js';
import { isForwardAction, parseLog } from './dnisLog.js';
import { resolveUnit, unitFilter } from './units.js';
import { formatDateVN, parseDeadline } from '../utils.js';

const DAY_MS = 86400000;
const PH_SHARE = 20; // tỷ lệ tham gia mặc định của mỗi người phối hợp (lãnh đạo sửa được trong phần mềm)

/** Ngày bắt đầu đồng bộ: 0h ngày tạo mã kết nối (giờ VN). Bước chuyển trước ngày này không tạo việc. */
export function syncStart(user) {
  const created = user.dnisSync?.createdAt ?? new Date();
  const vn = new Date(created.getTime() + 7 * 3600000);
  return new Date(`${vn.toISOString().slice(0, 10)}T00:00:00+07:00`);
}

const toIsoDay = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || '').trim());
  return m ? new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00+07:00`) : undefined;
};
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Các dòng văn bản đến đọc từ danh sách DNIS. kind: 'pending' (chờ xử lý/văn bản mới) hoặc 'done' (đã xử lý, có cột XLC).
 * Văn bản mới chỉ được tạo nếu là văn bản chờ xử lý hoặc đến từ ngày bắt đầu đồng bộ; văn bản đã có thì cập nhật mã DNIS, XLC.
 */
export async function upsertRows(user, unit, rows, now = new Date()) {
  const start = syncStart(user);
  let created = 0;
  let updated = 0;
  const needFiles = [];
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
    let doc = await findExisting(unit, row);
    if (!doc) {
      const fresh = r.kind === 'pending' || (row.receivedDate && row.receivedDate >= new Date(start.getTime() - 3 * DAY_MS));
      if (!fresh) continue;
      doc = await Document.create({ ...row, handler: xlc, deadline, source: 'dnis', dnisFrom: user.dnisSync?.dnisUser, createdBy: user._id, unit });
      created += 1;
      if (r.hasFiles) needFiles.push(row.dnisId);
      continue;
    }
    const full = await Document.findById(doc._id);
    let changed = false;
    if (!full.dnisId) (full.dnisId = row.dnisId), (changed = true);
    if (xlc && xlc !== full.handler) (full.handler = xlc), (changed = true);
    if (deadline && !full.deadline) (full.deadline = deadline), (changed = true);
    if (changed) {
      await full.save();
      updated += 1;
    }
    if (r.hasFiles && !full.files.length && full.source === 'dnis' && full.createdAt >= new Date(now.getTime() - 30 * DAY_MS)) needFiles.push(full.dnisId);
  }
  return { created, updated, needFiles: [...new Set(needFiles)].slice(0, 20) };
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

/**
 * Người này đã có việc của văn bản này chưa: do tiện ích tạo, hoặc lãnh đạo giao tay trong phần mềm (khi đó ghi nhớ là việc của
 * lần chuyển này). Việc bị huỷ sau lần chuyển cũng tính là đã có, để không tự tạo lại việc lãnh đạo đã bỏ.
 */
async function alreadyAssigned(doc, user, ref, at) {
  if (await Task.exists({ dnisRef: ref })) return true;
  const tasks = await Task.find({ document: doc._id, assignee: user._id }).select('status statusHistory dnisRef').sort({ createdAt: 1, _id: 1 });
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

/**
 * Lịch sử xử lý của một văn bản đến (các bảng log HTML) → tự giao việc.
 * Trả về { created: [{ name, role }], notes: [] }.
 */
export async function applyLog(syncUser, doc, logs, now = new Date()) {
  const start = syncStart(syncUser);
  const events = logs.flatMap((h) => parseLog(h)).filter((e) => isForwardAction(e.action) && e.at && e.at >= start && e.by?.u);
  const people = await User.find({ ...unitFilter(doc.unit), active: true, role: { $ne: 'admin' } }).select('name role dnisUsername unit active');
  const byName = new Map();
  for (const u of people) {
    const k = norm(u.name);
    byName.set(k, byName.has(k) ? null : u);
  }
  // Tài khoản trong phần mềm của một người trên DNIS: theo tên đăng nhập DNIS đã ghép, nếu chưa thì theo họ tên (duy nhất) rồi ghi nhớ.
  const mapUser = async (p) => {
    const known = people.find((u) => u.dnisUsername === p.u);
    if (known) return known;
    const u = byName.get(norm(p.name));
    if (!u || u.dnisUsername) return null;
    if (await User.exists({ dnisUsername: p.u })) return null;
    u.dnisUsername = p.u;
    await User.updateOne({ _id: u._id }, { dnisUsername: p.u });
    return u;
  };
  const xlcNames = new Set((doc.handler || '').split(/[,;]/).map(norm).filter(Boolean));
  const notes = [];
  const created = [];

  for (const e of events) {
    const actor = await mapUser(e.by);
    if (!actor) {
      notes.push(`${e.by.name} chuyển văn bản trên DNIS nhưng chưa ghép được với tài khoản trong phần mềm`);
      continue;
    }
    await withPerms(actor);
    const recips = [];
    for (const p of e.to.filter((x) => x.u)) {
      const u = await mapUser(p);
      if (u && canAssignTo(actor, u)) recips.push({ p, u });
      else if (!u) notes.push(`Chưa ghép được ${p.name} (DNIS) với tài khoản trong phần mềm`);
    }
    if (!recips.length) continue;
    const refOf = (r) => `${doc.dnisId}|${r.p.u}`;
    const todo = [];
    for (const r of recips) if (!(await alreadyAssigned(doc, r.u, refOf(r), e.at))) todo.push(r);
    if (!todo.length) continue;

    // Ai xử lý chính: theo cột XLC của danh sách "Văn bản đến đã xử lý"; chuyển cho một người thì người đó là chính.
    let isMain;
    if (recips.length === 1) isMain = () => true;
    else if (recips.some((r) => xlcNames.has(norm(r.u.name)) || xlcNames.has(norm(r.p.name)))) isMain = (r) => xlcNames.has(norm(r.u.name)) || xlcNames.has(norm(r.p.name));
    else {
      notes.push('Chưa rõ ai xử lý chính: mở danh sách "Văn bản đến đã xử lý" trên DNIS để tiện ích đọc cột XLC');
      continue;
    }

    const plan = (await suggestTasks(actor, doc, doc.unit, e.at)).rows[0];
    let deadline = parseDeadline(plan?.deadline) ?? new Date(e.at.getTime() + 7 * DAY_MS);
    if (deadline <= now) deadline = new Date(now.getTime() + DAY_MS);
    // Việc chủ trì đã có (tự tạo lần trước, hoặc lãnh đạo giao tay trong phần mềm): người phối hợp mới gắn vào việc đó.
    let main = await Task.findOne({ document: doc._id, role: 'chu_tri', status: { $nin: ['huy', 'tu_choi'] }, assignee: { $in: recips.filter(isMain).map((r) => r.u._id) } }).sort({ createdAt: 1, _id: 1 });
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
    const base = {
      title: plan?.title || mainTitle(doc),
      description: `Tự tạo từ DNIS: ${actor.name} chuyển văn bản ${doc.number || ''} ngày ${formatDateVN(e.at)}.`.replace(/\s+/g, ' '),
      deadline,
      level: plan?.level,
      catalogItem: plan?.catalogItem?.id,
      assignNow: true,
    };
    for (const r of [...mains, ...ph]) {
      const role = isMain(r) ? 'chu_tri' : 'phoi_hop';
      const t = await prepareTask(
        actor,
        { ...base, description: base.description + (role === 'chu_tri' ? together : ''), assignee: r.u._id, role, share: role === 'chu_tri' ? mainShare : phShare },
        { document: doc, now },
      );
      t.dnisRef = refOf(r);
      if (role === 'phoi_hop' && main) t.coordinationOf = main._id;
      try {
        await commitTask(t, actor, true, e.at > now ? now : e.at);
      } catch (err) {
        if (err.code !== 11000) throw err;
        // Máy khác (lãnh đạo, văn thư cùng chạy tiện ích) vừa giao đúng việc này: dùng việc đó.
        if (role === 'chu_tri' && !main) main = await Task.findOne({ dnisRef: refOf(r) });
        continue;
      }
      if (role === 'chu_tri' && !main) main = t;
      created.push({ name: r.u.name, role });
    }
  }
  const note = [...new Set(notes)].join('; ').slice(0, 500);
  if (note !== (doc.dnisNote ?? '')) {
    await Document.updateOne({ _id: doc._id }, note ? { $set: { dnisNote: note } } : { $unset: { dnisNote: 1 } });
  }
  return { created, notes: [...new Set(notes)] };
}
