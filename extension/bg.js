// Phần nền: giữ địa chỉ phần mềm + mã kết nối, gọi API /api/dnis-sync của phần mềm.
const DEFAULT_APP = 'https://quanly.xalocquang.site';

async function cfg() {
  const { appUrl = DEFAULT_APP, token = '' } = await chrome.storage.local.get(['appUrl', 'token']);
  return { appUrl: appUrl.replace(/\/+$/, ''), token };
}

async function api(path, init = {}) {
  const { appUrl, token } = await cfg();
  if (!token) throw new Error('Chưa dán mã kết nối (bấm biểu tượng tiện ích để dán).');
  const res = await fetch(`${appUrl}/api/dnis-sync${path}`, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Phần mềm trả lỗi ${res.status}`);
  return body;
}
const post = (path, data) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

function b64ToBlob(b64, mime) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'application/octet-stream' });
}

async function handle(msg) {
  const d = msg.data || {};
  if (msg.type === 'scan') return post('/scan', { rows: d.rows || [] });
  if (msg.type === 'log') return post(`/docs/${encodeURIComponent(d.dnisId)}/log`, { logs: d.logs || [] });
  if (msg.type === 'file') {
    const fd = new FormData();
    fd.append('files', b64ToBlob(d.b64, d.mime), d.name);
    return api(`/docs/${encodeURIComponent(d.dnisId)}/files`, { method: 'POST', body: fd });
  }
  if (msg.type === 'status') {
    await chrome.storage.local.set({ lastStatus: { ...d, at: Date.now() } });
    return { ok: true };
  }
  if (msg.type === 'me') return api('/me');
  throw new Error('Không rõ yêu cầu');
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  handle(msg).then(
    (r) => reply({ ok: true, ...r }),
    (e) => reply({ ok: false, error: String((e && e.message) || e) }),
  );
  return true; // trả lời bất đồng bộ
});
