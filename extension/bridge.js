// Cầu nối: trang DNIS (page.js) ↔ phần nền của tiện ích (bg.js). Chỉ chuyển đúng các loại tin của tiện ích.
const TYPES = new Set(['scan', 'log', 'file', 'status']);
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || typeof e.data.__qlcvToBg !== 'string' || !TYPES.has(e.data.type)) return;
  const id = e.data.__qlcvToBg;
  chrome.runtime.sendMessage({ type: e.data.type, data: e.data.data }, (result) => {
    const err = chrome.runtime.lastError;
    window.postMessage({ __qlcvReply: id, result: err ? { ok: false, error: err.message } : result }, location.origin);
  });
});
// Nút "Đồng bộ ngay" trong cửa sổ của tiện ích.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'run-now') window.postMessage({ __qlcvRunNow: true }, location.origin);
});
