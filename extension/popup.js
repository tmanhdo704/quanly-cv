const $ = (id) => document.getElementById(id);
const DEFAULT_APP = 'https://quanly.xalocquang.site';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'vừa xong' : m < 60 ? `${m} phút trước` : `${Math.round(m / 60)} giờ trước`;
}

async function refresh() {
  const { appUrl = DEFAULT_APP, token = '', lastStatus } = await chrome.storage.local.get(['appUrl', 'token', 'lastStatus']);
  $('app').value = appUrl;
  $('token').value = token ? `${token.slice(0, 10)}…` : '';
  $('setup').open = !token;
  if (!token) $('conn').innerHTML = '<span class="err">Chưa kết nối.</span> Dán mã kết nối ở mục Cài đặt bên dưới.';
  else {
    chrome.runtime.sendMessage({ type: 'me' }, (r) => {
      $('conn').innerHTML = r && r.ok ? `<span class="ok">Đã kết nối:</span> ${esc(r.name)} · ${esc(r.unit)}` : `<span class="err">Không kết nối được:</span> ${esc((r && r.error) || '')}`;
    });
  }
  if (lastStatus) {
    const s = lastStatus;
    $('last').innerHTML = `Lần đồng bộ gần nhất: ${ago(s.at)}<br>Đọc ${s.rows} văn bản trên DNIS · thêm ${s.created} văn bản · ${s.files} file · giao ${s.tasks} việc${
      s.errors && s.errors.length ? `<br><span class="err">Lỗi: ${s.errors.map(esc).join('; ')}</span>` : ''
    }`;
  } else $('last').textContent = 'Chưa đồng bộ lần nào. Mở DNIS và đăng nhập, tiện ích sẽ tự chạy.';
}

$('save').addEventListener('click', async () => {
  const set = { appUrl: ($('app').value.trim() || DEFAULT_APP).replace(/\/+$/, '') };
  const t = $('token').value.trim();
  if (t && !t.endsWith('…')) set.token = t;
  await chrome.storage.local.set(set);
  refresh();
});

$('run').addEventListener('click', async () => {
  const tabs = await chrome.tabs.query({ url: 'https://dnis.dongnai.gov.vn/qlvbdh_dnigov/*' });
  if (!tabs.length) {
    $('last').innerHTML = '<span class="err">Chưa mở DNIS.</span> Mở DNIS, đăng nhập rồi bấm lại.';
    return;
  }
  for (const t of tabs) chrome.tabs.sendMessage(t.id, { type: 'run-now' }, () => void chrome.runtime.lastError);
  $('last').textContent = 'Đang đồng bộ… mở lại cửa sổ này sau ít phút để xem kết quả.';
});

refresh();
