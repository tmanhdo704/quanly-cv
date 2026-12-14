/**
 * Dự thảo văn bản đi trên DNIS → các mốc của công việc trong phần mềm (tiện ích ở máy lãnh đạo chỉ ĐỌC DNIS rồi gửi sang).
 *
 * Mỗi bước trong "Tổng hợp ý kiến xử lý" của dự thảo (lãnh đạo thấy đủ, kể cả bước văn thư trả):
 *   "Trình …" do người soạn làm      → báo cáo kết quả, Chờ phê duyệt (giờ = giờ trên DNIS)
 *   "Trả …"                           → bị trả lại, cộng 1 lần bị trả, chưa phân loại (chưa trừ điểm); văn thư trả = chuyên viên làm sai
 *   "Chuyển Văn thư"                  → lãnh đạo duyệt nội dung: Hoàn thành, đúng hạn xét theo lần trình cuối
 *   "Ban hành"                        → chỉ ghi mốc, thôi theo dõi
 * Dự thảo chuyên viên tự trình mà không thuộc việc nào được giao = THAM MƯU: lãnh đạo bấm "Là tham mưu" (một lần) thì tạo việc
 * "Tham mưu: …" loại nhận thêm (điểm cộng). Không tự tạo: lúc mới kết nối, việc cũ chưa có trong phần mềm nên dễ cộng nhầm.
 * Mỗi bước chỉ ghi một lần (khoá theo mã dòng trên DNIS). Việc đã huỷ thì bỏ qua. Thao tác tay trong phần mềm vẫn dùng được:
 * bước tự động trùng với việc đã làm tay thì chỉ gắn vào, không đếm thêm.
 */
import { REVIEW_RESULT, STATUS } from '../constants.js';
import { DnisDraft, Document, Submission } from '../models/index.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { dnisKey, parseLog } from './dnisLog.js';
import { completeCoordinators, reopenCoordinators } from './coordination.js';
import { notify } from './notify.js';
import { unitFilter } from './units.js';
import { formatDateVN, sameId } from '../utils.js';
import { commitTask, prepareTask } from '../routes/tasks.js';
import { withPerms } from './dnisSync.js';

const DAY_MS = 86400000;
const SKEW_MS = 15 * 60000;
const WATCH_DAYS = 45; // theo dõi dự thảo tối đa 45 ngày kể từ lúc thấy lần đầu
const OPEN = [STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI, STATUS.NOP];
export const SOURCE_LABELS = { lanh_dao: 'Lãnh đạo trả', van_thu: 'Văn thư trả', trinh_ky: 'Cấp ký trả', khac: 'Bị trả' };

const norm = (v) => (v || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
/** Bỏ dấu, chữ thường: so tên thao tác DNIS. */
const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const vnDay = (d) => new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10);
const fromVnDate = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(s || '').trim());
  return m ? new Date(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T00:00:00+07:00`) : null;
};

/** Loại bước theo tên thao tác trên DNIS. author: người soạn (người trình lần đầu). */
export function stepKind(action, byU, authorU) {
  const a = fold(action);
  if (/^tra( |$)/.test(a)) return 'tra';
  if (/^trinh/.test(a)) return byU && byU === authorU ? 'trinh' : 'khac';
  if (/chuyen van thu/.test(a)) return 'duyet';
  if (/^ban hanh|phat hanh/.test(a)) return 'ban_hanh';
  return 'khac';
}

/** Các bước của dự thảo đọc từ bảng lịch sử, theo thời gian. */
export function draftSteps(logs) {
  const events = logs.flatMap((h) => parseLog(h)).filter((e) => e.at && e.actId && e.action);
  const seen = new Set();
  const list = events.filter((e) => !seen.has(e.actId) && seen.add(e.actId));
  const author = list.find((e) => /^trinh/.test(fold(e.action)))?.by ?? null;
  return {
    author,
    steps: list.map((e) => ({
      actId: e.actId,
      action: e.action.slice(0, 100),
      kind: stepKind(e.action, e.by?.u, author?.u),
      byU: e.by?.u,
      byName: e.by?.name?.slice(0, 120),
      toU: (e.to || []).map((p) => p.u).filter(Boolean).slice(0, 20),
      toNames: (e.to || []).map((p) => (p.name || '').slice(0, 120)).filter(Boolean).slice(0, 20),
      at: e.at,
    })),
  };
}

const unitPeople = (unit) => User.find({ ...unitFilter(unit), active: true, role: { $ne: 'admin' } }).select('name role dnisUsername');
function mapperOf(people) {
  const byName = new Map();
  for (const u of people) byName.set(norm(u.name), byName.has(norm(u.name)) ? null : u);
  return (p) => (p ? (p.u && people.find((u) => u.dnisUsername && dnisKey(u.dnisUsername) === dnisKey(p.u))) || byName.get(norm(p.name)) || null : null);
}

/**
 * Dòng dự thảo đọc được ở các danh sách văn bản đi của lãnh đạo. Dòng ở danh sách "đã phát hành" thì ghi ngay là đã ban hành.
 * Trả về các dự thảo cần đọc lịch sử lượt này: MỌI dự thảo đang theo dõi (chưa ban hành, chưa bị xoá; đọc mỗi lượt để trình/trả
 * vào phần mềm ngay) cộng vài dự thảo vừa ban hành/vừa bị xoá (đọc lần cuối, xoay vòng); open: số dự thảo đang theo dõi.
 */
export async function upsertDrafts(syncUser, unit, rows, now = new Date()) {
  for (const r of rows) {
    const set = { number: r.number || '', summary: r.summary || '', lastSeenAt: now };
    await DnisDraft.updateOne(
      { ...unitFilter(unit), dnisId: r.dnisId },
      { $set: set, $setOnInsert: { unit, dnisId: r.dnisId, firstSeenAt: now, link: 'none', from: syncUser._id } },
      { upsert: true },
    );
    if (r.kind === 'draftIssued') {
      const day = fromVnDate(r.date);
      await DnisDraft.updateOne({ ...unitFilter(unit), dnisId: r.dnisId, issuedAt: null }, { issuedAt: day && day < now ? day : now });
    }
  }
  const since = new Date(now.getTime() - WATCH_DAYS * DAY_MS);
  const base = { ...unitFilter(unit), firstSeenAt: { $gte: since }, link: { $ne: 'ignored' } };
  const open = await DnisDraft.find({ ...base, issuedAt: null, goneAt: null }).select('dnisId').sort({ lastSeenAt: -1, firstSeenAt: -1 }).limit(60).lean();
  const tail = await DnisDraft.find({
    ...base,
    _id: { $nin: open.map((d) => d._id) },
    $and: [{ $or: [{ issuedAt: null }, { issuedAt: { $gte: new Date(now.getTime() - 7 * DAY_MS) } }] }, { $or: [{ goneAt: null }, { goneAt: { $gte: new Date(now.getTime() - DAY_MS) } }] }],
  })
    .select('dnisId')
    .sort({ readAt: 1, firstSeenAt: -1 })
    .limit(5)
    .lean();
  const list = [...open, ...tail];
  await DnisDraft.updateMany({ _id: { $in: list.map((d) => d._id) } }, { readAt: now });
  return { watch: list.map((d) => d.dnisId), open: open.length };
}

/**
 * Việc có thể là của dự thảo: việc đang làm của người soạn. sure: có liên kết "Văn bản trả lời" trên DNIS.
 * Tự gắn thì bỏ qua việc đã có dự thảo khác đang theo dõi; lãnh đạo chọn tay (withBusy) thì vẫn hiện, vì chuyên viên có thể soạn
 * bản mới thay cho bản bị trả. busy: số việc đang làm đã có dự thảo khác.
 */
async function candidatesFor(draft, author, { withBusy = false } = {}) {
  if (!author) return { tasks: [], sure: false, busy: 0 };
  const busy = (await DnisDraft.find({ _id: { $ne: draft._id }, task: { $ne: null }, link: { $in: ['auto', 'confirmed'] }, issuedAt: null, goneAt: null }).select('task').lean()).map((d) => String(d.task));
  const all = await Task.find({ ...unitFilter(draft.unit), assignee: author._id, status: { $in: OPEN } }).select('title status document assignedAt').sort({ assignedAt: -1 }).lean();
  const tasks = withBusy ? all : all.filter((t) => !busy.includes(String(t._id)));
  const busyCount = all.length - all.filter((t) => !busy.includes(String(t._id))).length;
  const docs = await Document.find({ dnisReplies: draft.dnisId, ...unitFilter(draft.unit) }).select('_id').lean();
  const linked = tasks.filter((t) => docs.some((d) => sameId(d._id, t.document)));
  return linked.length === 1 ? { tasks: linked, sure: true, busy: busyCount } : { tasks, sure: false, busy: busyCount };
}

/** Lịch sử của một dự thảo: lưu các bước, gắn với việc (khi chắc), ghi các mốc chưa ghi. */
export async function applyDraftLog(syncUser, unit, dnisId, logs, { gone = false } = {}, now = new Date()) {
  const draft = await DnisDraft.findOne({ ...unitFilter(unit), dnisId });
  if (!draft) return { applied: 0 };
  const { author, steps } = draftSteps(logs);
  const people = await unitPeople(unit);
  const map = mapperOf(people);
  const authorUser = map(author);
  if (author) {
    draft.authorU = author.u;
    draft.authorName = author.name;
    draft.author = authorUser?._id;
  }
  const known = new Map(draft.steps.map((s) => [s.actId, s]));
  for (const s of steps) {
    const k = known.get(s.actId);
    if (!k) draft.steps.push(s);
    else if (!k.toNames?.length && s.toNames?.length) Object.assign(k, { toU: s.toU, toNames: s.toNames });
  }
  draft.steps.sort((a, b) => a.at - b.at || Number(a.actId) - Number(b.actId));
  const issued = draft.steps.find((s) => s.kind === 'ban_hanh');
  if (issued && !draft.issuedAt) draft.issuedAt = issued.at;
  if (gone && !draft.goneAt && !issued) draft.goneAt = now;
  if (!gone && draft.goneAt) draft.goneAt = undefined;
  if (draft.link === 'none' && authorUser && authorUser.role !== 'lanh_dao' && draft.steps.some((s) => s.kind === 'trinh')) {
    const c = await candidatesFor(draft, authorUser);
    if (c.tasks.length === 1) {
      draft.task = c.tasks[0]._id;
      draft.link = 'auto';
      draft.linkNote = c.sure ? 'Theo liên kết "Văn bản trả lời" trên DNIS' : 'Người soạn chỉ có một việc đang làm';
    } else if (c.tasks.length) draft.linkNote = `Người soạn có ${c.tasks.length} việc đang làm, chờ lãnh đạo chọn`;
    else if (c.busy) draft.linkNote = 'Có thể là bản soạn lại của dự thảo bị trả: chọn đúng việc rồi bấm Gắn (không bấm "Là tham mưu")';
    else draft.linkNote = 'Không thuộc việc nào đang làm: nếu là tham mưu thì bấm "Là tham mưu"';
  }
  // Đã gắn việc: lưu các bước cùng lúc với lúc ghi vào việc (applySteps lưu), để trang công việc không thấy bước mới mà trạng thái còn cũ.
  const linked = draft.task && ['auto', 'confirmed'].includes(draft.link);
  const applied = linked ? await applySteps(draft, syncUser, people, now) : 0;
  if (!linked) await draft.save();
  return { applied, linked: Boolean(draft.task), link: draft.link };
}

/** Việc "Tham mưu" cho dự thảo chuyên viên tự trình: loại nhận thêm (điểm cộng), giao từ lúc trình lần đầu. */
async function createAdvice(draft, leader, author) {
  await withPerms(leader);
  const first = draft.steps.find((s) => s.kind === 'trinh')?.at ?? new Date();
  const title = `Tham mưu: ${draft.summary || draft.number || 'dự thảo trên DNIS'}`.slice(0, 300);
  const t = await prepareTask(leader, { title, description: `Tự tạo từ DNIS: ${author.name} trình dự thảo ${draft.number || ''} (mã DNIS ${draft.dnisId}) không thuộc việc được giao nào.`.replace(/\s+/g, ' '), assignee: author._id, deadline: new Date(Date.now() + 7 * DAY_MS), level: 'N1', unplanned: true, assignNow: true });
  t.dnisRef = `draft|${draft.dnisId}`;
  await commitTask(t, leader, true, new Date(first.getTime() - 1000));
  return t;
}

/** Ghi các bước chưa ghi của dự thảo vào công việc đã gắn. */
export async function applySteps(draft, syncUser, people, now = new Date()) {
  const task = await Task.findById(draft.task);
  if (!task) {
    await draft.save();
    return 0;
  }
  const map = mapperOf(people ?? (await unitPeople(draft.unit)));
  let count = 0;
  for (const s of draft.steps) {
    if (s.done) continue;
    s.done = true;
    if (task.status === STATUS.HUY || (task.assignedAt && s.at < new Date(task.assignedAt.getTime() - SKEW_MS))) continue;
    const by = map({ u: s.byU, name: s.byName });
    const actor = by ?? syncUser;
    const label = `dự thảo ${draft.number || draft.summary.slice(0, 60)}`.trim();
    // Bước cũ hơn lần đổi trạng thái gần nhất trong phần mềm (đã làm tay, hoặc gắn dự thảo muộn): chỉ gắn vào bản ghi có sẵn, không đổi trạng thái.
    const stale = s.at < (task.statusHistory.at(-1)?.at ?? 0);
    if (s.kind === 'trinh') count += await onSubmit(task, s, label, stale);
    else if (s.kind === 'tra') count += await onReturn(task, s, by, actor, label, now, stale, map);
    else if (s.kind === 'duyet' && !stale) count += await onApprove(task, s, by, actor, now);
  }
  await draft.save();
  return count;
}

async function latestSubmission(task) {
  return Submission.findOne({ task: task._id }).sort({ submittedAt: -1 });
}

/** by: người trong phần mềm; byName: tên trên DNIS khi người thao tác chưa có tài khoản (văn thư…), hiện thay cho người kết nối tiện ích. */
function setStatus(task, to, at, note, by, byName) {
  task.statusHistory.push({ from: task.status, to, by: by._id, at, note, byName: byName ? byName.slice(0, 120) : undefined });
  task.status = to;
}

async function onSubmit(task, s, label, stale) {
  if (stale) {
    const near = (await Submission.find({ task: task._id, dnisActId: null }).lean()).filter((x) => Math.abs(x.submittedAt - s.at) < DAY_MS).sort((a, b) => Math.abs(a.submittedAt - s.at) - Math.abs(b.submittedAt - s.at))[0];
    if (near) await Submission.updateOne({ _id: near._id }, { dnisActId: s.actId });
    return 0;
  }
  if (task.status === STATUS.NOP) {
    // Đã báo cáo tay trong phần mềm: chỉ gắn lần trình này vào.
    const last = await latestSubmission(task);
    if (last && !last.dnisActId) await Submission.updateOne({ _id: last._id }, { dnisActId: s.actId });
    return 0;
  }
  if (![STATUS.GIAO, STATUS.NHAN, STATUS.DANG_LAM, STATUS.TRA_LAI].includes(task.status)) return 0;
  await Submission.create({ task: task._id, submittedBy: task.assignee, content: `Trình ký trên DNIS (${label}).`, submittedAt: s.at, dnisActId: s.actId });
  setStatus(task, STATUS.NOP, s.at, 'Trình ký trên DNIS', { _id: task.assignee });
  await task.save();
  await notify({ users: [task.createdBy], actor: task.assignee, type: 'nop_bai', task, message: `Công việc "${task.title}" đã được trình ký trên DNIS lúc ${formatDateVN(s.at)}.` });
  return 1;
}

async function onReturn(task, s, by, actor, label, now, stale, map) {
  const source = by?.role === 'lanh_dao' ? 'lanh_dao' : /van thu/.test(fold(s.byName)) || /^vt[._-]/.test(s.byU || '') ? 'van_thu' : 'khac';
  const byName = by ? undefined : s.byName;
  // Trả cho người khác (DNIS chọn sẵn người đầu danh sách, văn thư quên đổi): không phải người thực hiện bị trả, không đếm.
  const to = (s.toNames || []).map((name, i) => ({ u: s.toU?.[i], name }));
  if (to.length && map && !to.some((p) => sameId(map(p)?._id, task.assignee))) {
    task.statusHistory.push({ from: task.status, to: task.status, by: actor._id, byName, at: s.at, note: `${SOURCE_LABELS[source]} ${label} trên DNIS nhưng chuyển cho ${to.map((p) => p.name).join(', ')}, không phải người thực hiện: không tính lần bị trả.`.slice(0, 2000) });
    await task.save();
    return 0;
  }
  // Đã ghi tay cùng ngày, cùng nơi trả: là một lần.
  const manual = task.dnisReturns.find((r) => !r.actId && r.source === source && vnDay(r.at) === vnDay(s.at));
  if (manual) {
    manual.actId = s.actId;
    await task.save();
    return 0;
  }
  const last = await latestSubmission(task);
  const manualReview = (await Submission.find({ task: task._id, 'review.result': REVIEW_RESULT.TRA_LAI, 'review.dnisActId': null }).lean()).find((x) => Math.abs(x.review.at - s.at) < DAY_MS);
  if (manualReview && (stale || task.status === STATUS.TRA_LAI)) {
    // Lãnh đạo vừa trả lại trong phần mềm: cũng là lần này.
    await Submission.updateOne({ _id: manualReview._id }, { 'review.dnisActId': s.actId });
    return 0;
  }
  const note = `${SOURCE_LABELS[source]} trên DNIS (${label}). Chưa phân loại mức độ.`;
  const wasDone = !stale && task.status === STATUS.HOAN_THANH;
  task.dnisReturns.push({ at: s.at, source, note, major: false, auto: true, actId: s.actId, recordedAt: now });
  task.returnCount += 1;
  if (stale) {
    // Bị trả từ trước, phần mềm chưa ghi: vẫn đếm, không đổi trạng thái hiện tại.
  } else if (task.status === STATUS.NOP) {
    if (last && !last.review?.result) await Submission.updateOne({ _id: last._id }, { review: { result: REVIEW_RESULT.TRA_LAI, comment: note, by: actor._id, at: s.at, dnisActId: s.actId } });
    setStatus(task, STATUS.TRA_LAI, s.at, note, actor, byName);
  } else if (task.status === STATUS.HOAN_THANH) {
    // Duyệt rồi mới bị trả (văn thư trả): coi như chưa hoàn thành, làm lại rồi trình lại.
    setStatus(task, STATUS.TRA_LAI, s.at, note, actor, byName);
    for (const k of ['completedAt', 'approvedAt', 'approvedBy', 'quantityDone', 'objectiveDelay']) task[k] = undefined;
  }
  await task.save();
  if (wasDone) await reopenCoordinators(task, actor, s.at);
  await notify({ users: [task.assignee], actor: actor._id, type: 'tra_lai', task, message: `Công việc "${task.title}": ${SOURCE_LABELS[source].toLowerCase()} trên DNIS lúc ${formatDateVN(s.at)}. Đồng chí chỉnh sửa rồi trình lại.` });
  return 1;
}

async function onApprove(task, s, by, actor, now) {
  if (task.status !== STATUS.NOP) return 0;
  const last = await latestSubmission(task);
  if (!last) return 0;
  if (!last.review?.result) await Submission.updateOne({ _id: last._id }, { review: { result: REVIEW_RESULT.DAT, comment: 'Lãnh đạo chuyển văn thư trên DNIS', by: actor._id, at: s.at, dnisActId: s.actId } });
  setStatus(task, STATUS.HOAN_THANH, s.at, 'Lãnh đạo duyệt, chuyển văn thư trên DNIS', actor, by ? undefined : s.byName);
  task.quantityDone = task.quantity ?? 1;
  task.completedAt = last.submittedAt; // đúng hạn xét theo lần trình được duyệt
  task.approvedAt = s.at;
  task.approvedBy = actor._id;
  await task.save();
  await completeCoordinators(task, actor, s.at);
  await notify({ users: [task.assignee], actor: actor._id, type: 'duyet_dat', task, message: `Kết quả công việc "${task.title}" đã được lãnh đạo duyệt (chuyển văn thư trên DNIS).` });
  return 1;
}

/** Dự thảo chờ lãnh đạo gắn việc, kèm các việc gợi ý. */
export async function pendingDrafts(unit) {
  const list = await DnisDraft.find({ ...unitFilter(unit), link: 'none', author: { $ne: null }, goneAt: null, issuedAt: null, 'steps.kind': 'trinh' })
    .populate('author', 'name role')
    .sort({ firstSeenAt: -1 })
    .limit(50);
  const out = [];
  for (const d of list) {
    if (!d.author || d.author.role === 'lanh_dao') continue;
    const { tasks } = await candidatesFor(d, d.author, { withBusy: true });
    out.push({ ...summary(d), candidates: tasks.map((t) => ({ id: String(t._id), title: t.title, status: t.status })) });
  }
  return out;
}

export const summary = (d) => ({
  id: String(d._id),
  dnisId: d.dnisId,
  number: d.number,
  summary: d.summary,
  author: d.author?.name ?? d.authorName ?? '',
  link: d.link,
  linkNote: d.linkNote ?? '',
  task: d.task ? String(d.task._id ?? d.task) : null,
  issuedAt: d.issuedAt ?? null,
  goneAt: d.goneAt ?? null,
  steps: d.steps.map((s) => ({ at: s.at, action: s.action, by: s.byName, to: s.toNames ?? [], kind: s.kind })),
});

/** Lãnh đạo gắn dự thảo với một việc (hoặc thôi theo dõi). Đã ghi mốc vào việc khác thì không đổi được. */
export async function linkDraft(user, unit, id, { task, ignore, advice }) {
  const draft = await DnisDraft.findOne({ _id: id, ...unitFilter(unit) });
  if (!draft) return null;
  const appliedTo = draft.task && draft.steps.some((s) => s.done);
  if (ignore) {
    draft.link = 'ignored';
  } else if (advice) {
    if (appliedTo) return { error: 'Dự thảo đã ghi mốc vào việc khác: bỏ gắn ở việc đó trước.' };
    const author = draft.author && (await User.findById(draft.author));
    if (!author) return { error: 'Không rõ người soạn trong phần mềm.' };
    draft.task = (await createAdvice(draft, user, author))._id;
    draft.link = 'confirmed';
    draft.linkNote = `${user.name} xác nhận là tham mưu`;
    for (const s of draft.steps) s.done = false;
  } else if (task) {
    if (appliedTo && !sameId(draft.task, task)) return { error: 'Dự thảo đã ghi mốc vào việc khác: bỏ gắn ở việc đó trước.' };
    const t = await Task.findOne({ _id: task, ...unitFilter(unit) });
    if (!t) return { error: 'Không tìm thấy công việc.' };
    if (!sameId(draft.task, t._id)) for (const s of draft.steps) s.done = false;
    draft.task = t._id;
    draft.link = 'confirmed';
    draft.linkNote = `${user.name} gắn`;
  } else {
    draft.task = undefined;
    draft.link = 'ignored';
    draft.linkNote = `${user.name} bỏ gắn`;
  }
  await draft.save();
  if (draft.task && draft.link === 'confirmed') await applySteps(draft, user);
  return { draft: summary(draft) };
}
