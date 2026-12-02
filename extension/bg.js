// Phần nền: giữ kết nối của từng tài khoản DNIS { <tên đăng nhập DNIS>: { token, name, unit } } và gọi API /api/dnis-sync.
// Tài khoản DNIS nào chưa kết nối thì không gửi gì. Máy chủ cũng từ chối nếu mã và tài khoản DNIS không khớp.
const DEFAULT_APP = 'https://quanly.xalocquang.site';

const store = (keys) => chrome.storage.local.get(keys);
async function base() {
  const { appUrl = DEFAULT_APP } = await store(['appUrl']);
  return `${appUrl.replace(/\/+$/, '')}/api/dnis-sync`;
}

async function call(token, path, { dnisUser, ...init } = {}) {
  const headers = { ...(init.headers || {}), Authorization: `Bearer ${token}` };
  if (dnisUser) headers['X-Dnis-User'] = dnisUser;
  const res = await fetch((await base()) + path, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || (res.status === 413 ? 'Phần mềm không nhận vì dữ liệu quá lớn' : `Phần mềm trả lỗi ${res.status}`)), { status: res.status });
  return body;
}
const json = (data) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

const docPath = (d, rest) => `/docs/${encodeURIComponent(d.dnisId)}${rest}`;

async function tokenOf(dnisUser) {
  const { connections = {} } = await store(['connections']);
  const c = dnisUser && Object.hasOwn(connections, dnisUser) ? connections[dnisUser] : null;
  if (!c) throw new Error(`Tài khoản DNIS "${dnisUser || 'không rõ'}" chưa kết nối, không gửi gì.`);
  return c.token;
}

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'application/octet-stream' });
}

async function handle(msg) {
  const d = msg.data || {};
  switch (msg.type) {
    case 'hello': {
      const { connections = {} } = await store(['connections']);
      return { connected: Object.hasOwn(connections, d.dnisUser || '') };
    }
    case 'scan':
      return call(await tokenOf(d.dnisUser), '/scan', { dnisUser: d.dnisUser, ...json({ rows: d.rows || [] }) });
    case 'log':
      return call(await tokenOf(d.dnisUser), `/docs/${encodeURIComponent(d.dnisId)}/log`, { dnisUser: d.dnisUser, ...json({ logs: d.logs || [] }) });
    case 'file': {
      const fd = new FormData();
      fd.append('files', b64ToBlob(d.b64, d.mime), d.name);
      return call(await tokenOf(d.dnisUser), `/docs/${encodeURIComponent(d.dnisId)}/files`, { dnisUser: d.dnisUser, method: 'POST', body: fd });
    }
    // File lớn gửi từng mảnh.
    case 'big':
      return call(await tokenOf(d.dnisUser), docPath(d, '/big'), { dnisUser: d.dnisUser, ...json({ name: d.name, size: d.size, mime: d.mime }) });
    case 'bigPart':
      return call(await tokenOf(d.dnisUser), docPath(d, `/big/${encodeURIComponent(d.upload)}/${Number(d.i)}`), {
        dnisUser: d.dnisUser,
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: b64ToBlob(d.b64, 'application/octet-stream'),
      });
    case 'bigDone':
      return call(await tokenOf(d.dnisUser), docPath(d, `/big/${encodeURIComponent(d.upload)}/done`), { dnisUser: d.dnisUser, ...json({ name: d.name, size: d.size, mime: d.mime }) });
    case 'filesState':
      return call(await tokenOf(d.dnisUser), docPath(d, '/files-state'), { dnisUser: d.dnisUser, ...json({ failed: d.failed, names: d.names || [] }) });
    case 'probe':
      return call(await tokenOf(d.dnisUser), '/probe', { dnisUser: d.dnisUser, ...json({ row: d.row, logs: d.logs }) });
    // Bảng chia việc trong cửa sổ Chuyển xử lý.
    case 'plan':
      return call(await tokenOf(d.dnisUser), docPath(d, '/plan'), { dnisUser: d.dnisUser, ...json({ people: d.people }) });
    case 'draft':
      return call(await tokenOf(d.dnisUser), docPath(d, '/draft'), { dnisUser: d.dnisUser, ...json({ people: d.people, rows: d.rows }) });
    case 'roles':
      return call(await tokenOf(d.dnisUser), docPath(d, '/roles'), { dnisUser: d.dnisUser, ...json({ xlc: d.xlc, ph: d.ph, xem: d.xem, deadline: d.deadline }) });
    // Đang làm tới bước nào / kết quả lượt vừa xong: cửa sổ tiện ích đang mở tự hiện theo.
    case 'progress':
      await chrome.storage.local.set({ progress: { step: String(d.step || ''), at: Date.now() } });
      return {};
    case 'status':
      await chrome.storage.local.set({ lastStatus: { ...d, at: Date.now() }, progress: null });
      return {};
    default:
      throw new Error('Không rõ yêu cầu');
  }
}

// Các yêu cầu chỉ cửa sổ tiện ích được gọi (kiểm tra mã, gắn, ngắt kết nối).
async function fromPopup(msg) {
  const d = msg.data || {};
  if (msg.type === 'check') return call(d.token, '/me');
  if (msg.type === 'bind') {
    const r = await call(d.token, '/bind', json({ dnisUser: d.dnisUser, fullName: d.fullName }));
    const { connections = {} } = await store(['connections']);
    connections[d.dnisUser] = { token: d.token, name: r.name, unit: r.unit };
    await chrome.storage.local.set({ connections });
    await chrome.storage.local.remove('token'); // mã lưu kiểu cũ (chưa gắn tài khoản)
    return r;
  }
  if (msg.type === 'disconnect') {
    const { connections = {} } = await store(['connections']);
    delete connections[d.dnisUser];
    await chrome.storage.local.set({ connections });
    return {};
  }
  throw new Error('Không rõ yêu cầu');
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const run = sender.tab && !String(sender.url || '').startsWith(chrome.runtime.getURL('')) ? handle : fromPopup;
  run(msg).then(
    (r) => reply({ ...r, ok: true }),
    (e) => reply({ ok: false, error: String((e && e.message) || e), status: e && e.status }),
  );
  return true; // trả lời bất đồng bộ
});
