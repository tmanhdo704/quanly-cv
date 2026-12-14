const $ = (id) => document.getElementById(id);
const DEFAULT_APP = 'https://roviec.xalocquang.site';
// Địa chỉ cũ (trước 14/12/2026): máy đã lưu địa chỉ này thì tự dùng địa chỉ mới.
const OLD_APPS = ['https://quanly.xalocquang.site'];
const appOf = (u) => { const v = (u || '').trim().replace(/\/+$/, ''); return !v || OLD_APPS.includes(v) ? DEFAULT_APP : v; };
const DNIS_TABS = 'https://dnis.dongnai.gov.vn/qlvbdh_dnigov/*';
const STALE = 200000; // quá lâu không có bước mới: coi như tab DNIS đã đóng hoặc chuyển trang giữa chừng
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 10) return 'vừa xong';
  if (s < 60) return `${s} giây trước`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} phút trước` : `${Math.round(m / 60)} giờ trước`;
}

// ───── trạng thái: tự vẽ lại mỗi giây và mỗi khi tiện ích ghi bước mới ─────
let state = {};
let note = ''; // thông báo tại chỗ (chưa mở DNIS…)
let startedAt = 0;

function resultHtml(s) {
  if (s.notConnected) return `<span class="err">Không gửi gì:</span> tài khoản DNIS <b>${esc(s.dnisUser)}</b> chưa kết nối với phần mềm.`;
  const lines = [`Lần đồng bộ gần nhất: ${ago(s.at)}`, `Thêm <b>${esc(s.created)}</b> văn bản · giao <b>${esc(s.tasks)}</b> việc`];
  // Số văn bản đang nằm trong hộp "chờ xử lý" của lãnh đạo trên DNIS: chỉ ghi khi đọc được trọn hộp (không đoán là 0).
  const box = s.pendingBox;
  const parts = [];
  parts.push(box !== undefined ? `${box} văn bản trong hộp chờ xử lý trên DNIS` : 'chưa đọc được hộp chờ xử lý lượt này');
  if (s.skipped) parts.push(`${s.skipped} văn bản đã xử lý từ trước lúc kết nối, bỏ qua`);
  if (parts.length) lines.push(parts.join(' · '));
  if (s.drafts !== undefined) lines.push(`Dự thảo văn bản đi: theo dõi <b>${esc(s.draftsOpen ?? s.drafts)}</b> dự thảo chưa ban hành · ghi <b>${esc(s.steps || 0)}</b> mốc mới (trình, trả, duyệt)`);
  const errs = s.errors || [];
  if (!errs.length && box === undefined) lines.push('<span class="err">Chưa đọc được hộp chờ xử lý</span> (DNIS tải chậm). Lượt sau tự đọc lại; cần ngay thì bấm Đồng bộ ngay lần nữa.');
  else if (!errs.length) lines.push(s.created || s.tasks || s.steps ? '<span class="ok">Xong.</span>' : '<span class="ok">Xong, không có gì mới.</span>');
  if (errs.length) lines.push(`<span class="err">Lỗi: ${errs.map(esc).join('; ')}</span>`);
  return lines.join('<br>');
}

function render() {
  const { progress, lastStatus } = state;
  const stale = progress && Date.now() - progress.at > STALE;
  const busy = Boolean(progress && !stale);
  $('run').disabled = busy;
  if (busy) {
    const sec = Math.round((Date.now() - (startedAt || progress.at)) / 1000);
    $('last').innerHTML = `<span class="run"></span>${esc(progress.step)}<br><span class="muted">${sec} giây. Giữ tab DNIS mở, thường xong trong 1–2 phút.</span>`;
  } else if (note) $('last').innerHTML = note;
  else if (stale) $('last').innerHTML = '<span class="err">Lượt đồng bộ dừng giữa chừng</span> (tab DNIS bị đóng hoặc chuyển trang). Mở lại danh sách trên DNIS rồi bấm Đồng bộ ngay.';
  else if (lastStatus) $('last').innerHTML = resultHtml(lastStatus);
  else $('last').textContent = 'Chưa đồng bộ lần nào. Mở DNIS và đăng nhập, tiện ích sẽ tự chạy.';
}

async function load() {
  state = await chrome.storage.local.get(['progress', 'lastStatus']);
  if (!state.progress) startedAt = 0;
  else if (!startedAt) startedAt = state.progress.at;
  render();
}
chrome.storage.onChanged.addListener((c) => {
  if (!c.progress && !c.lastStatus) return;
  note = '';
  load();
});
setInterval(render, 1000);

// ───── kết nối: mỗi tài khoản DNIS một mã ─────
let who = null; // tài khoản DNIS đang đăng nhập (đã hỏi lại máy chủ DNIS)
const bg = (type, data) => new Promise((r) => chrome.runtime.sendMessage({ type, data }, (x) => r(x || { ok: false, error: chrome.runtime.lastError?.message || 'Không có phản hồi' })));
const dnisTabs = async () => (await chrome.tabs.query({ url: DNIS_TABS })).sort((x, y) => Number(y.active) - Number(x.active) || (y.lastAccessed || 0) - (x.lastAccessed || 0));
const ask = (tabId, msg) => new Promise((r) => chrome.tabs.sendMessage(tabId, msg, (x) => r(chrome.runtime.lastError ? null : x)));

async function showConnection() {
  const { appUrl, connections = {}, token = '' } = await chrome.storage.local.get(['appUrl', 'connections', 'token']);
  $('app').value = appOf(appUrl);
  $('list').replaceChildren(
    ...Object.entries(connections).map(([u, c]) => {
      const el = document.createElement('div');
      el.className = 'item';
      const t = document.createElement('span');
      t.innerHTML = `${esc(c.name)} · ${esc(c.unit)}<br><span class="muted">DNIS: ${esc(u)}</span>`;
      const btn = document.createElement('button');
      btn.className = 'ghost';
      btn.textContent = 'Ngắt';
      btn.addEventListener('click', async () => {
        await bg('disconnect', { dnisUser: u });
        showConnection();
      });
      el.append(t, btn);
      return el;
    }),
  );
  if (token) $('hint').textContent = 'Đã có mã lưu từ bản trước: để trống ô trên rồi bấm Kết nối để dùng mã đó.';
  const c = who && Object.hasOwn(connections, who.dnisUser) ? connections[who.dnisUser] : null;
  if (!who) $('conn').innerHTML = '<span class="muted">Chưa thấy DNIS đang đăng nhập. Mở DNIS, đăng nhập, tải lại trang (⌘R hoặc F5).</span>';
  else if (c) $('conn').innerHTML = `<span class="ok">Đã kết nối:</span> ${esc(c.name)} · ${esc(c.unit)}<br><span class="muted">DNIS đang đăng nhập: ${esc(who.fullName)} (${esc(who.dnisUser)})</span>`;
  else $('conn').innerHTML = `<span class="err">Chưa kết nối, không gửi gì.</span><br>DNIS đang đăng nhập: <b>${esc(who.fullName)}</b> (${esc(who.dnisUser)})`;
  if (who && !c) $('setup').open = !Object.keys(connections).length;
}

async function findWho() {
  who = null;
  for (const t of await dnisTabs()) {
    const r = await ask(t.id, { type: 'who' });
    if (r && r.ok) {
      who = r.who;
      break;
    }
  }
  await showConnection();
}

$('app').addEventListener('change', () => chrome.storage.local.set({ appUrl: appOf($('app').value) }));

const say = (html) => {
  $('confirm').hidden = !html;
  $('confirm').innerHTML = html;
};
$('save').addEventListener('click', async () => {
  say('');
  const { token: old = '' } = await chrome.storage.local.get(['token']);
  const token = $('token').value.trim() || old;
  if (!token) return say('<span class="err">Dán mã kết nối trước.</span>');
  await chrome.storage.local.set({ appUrl: appOf($('app').value) });
  await findWho();
  if (!who) return say('<span class="err">Chưa thấy DNIS đang đăng nhập.</span> Mở DNIS, đăng nhập đúng tài khoản cần kết nối, tải lại trang rồi bấm lại.');
  const target = who;
  const me = await bg('check', { token });
  if (!me.ok) return say(`<span class="err">${esc(me.error)}</span>`);
  say(`DNIS đang đăng nhập: <b>${esc(target.fullName)}</b> (${esc(target.dnisUser)})<br>Phần mềm: <b>${esc(me.name)}</b> · ${esc(me.unit)}<br>Đây có phải cùng một người không?<br>`);
  const yes = document.createElement('button');
  yes.id = 'yes';
  yes.textContent = 'Đúng, kết nối';
  const no = document.createElement('button');
  no.className = 'ghost';
  no.textContent = 'Không';
  no.addEventListener('click', () => say(''));
  yes.addEventListener('click', async () => {
    const r = await bg('bind', { token, dnisUser: target.dnisUser, fullName: target.fullName });
    if (!r.ok) return say(`<span class="err">${esc(r.error)}</span>`);
    $('token').value = '';
    say('<span class="ok">Đã kết nối.</span> Từ nay chỉ khi DNIS đăng nhập đúng tài khoản này tiện ích mới gửi dữ liệu.');
    return showConnection();
  });
  $('confirm').append(yes, ' ', no);
  return undefined;
});

// ───── Đồng bộ ngay: chỉ một tab DNIS chạy (ưu tiên tab đang xem) ─────
$('run').addEventListener('click', async () => {
  const tabs = await dnisTabs();
  note = '';
  if (!tabs.length) {
    note = '<span class="err">Chưa mở DNIS.</span> Mở DNIS, đăng nhập rồi bấm lại.';
    return render();
  }
  for (const t of tabs) {
    if (!(await ask(t.id, { type: 'run-now' }))?.ok) continue;
    startedAt = Date.now();
    note = '<span class="run"></span>Đang bắt đầu…';
    render();
    setTimeout(() => {
      if (/Đang bắt đầu/.test(note)) {
        note = '<span class="err">Tab DNIS không phản hồi.</span> Tải lại trang DNIS (⌘R hoặc F5), đợi bảng hiện rồi bấm lại.';
        render();
      }
    }, 10000);
    return undefined;
  }
  note = '<span class="err">Tab DNIS mở từ trước khi cài tiện ích.</span> Tải lại trang DNIS (⌘R hoặc F5), đợi bảng hiện rồi bấm lại.';
  return render();
});

$('ver').textContent = `Phiên bản ${chrome.runtime.getManifest().version}. `;
showConnection().then(findWho);
load();
