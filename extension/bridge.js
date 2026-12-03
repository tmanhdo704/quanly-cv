// Cầu nối: trang DNIS (page.js) ↔ phần nền của tiện ích (bg.js). Chỉ chuyển đúng các loại tin của tiện ích.
const TYPES = new Set(['hello', 'scan', 'pending', 'probe', 'log', 'drafts', 'draftLog', 'mode', 'file', 'big', 'bigPart', 'bigDone', 'filesState', 'plan', 'draft', 'roles', 'status', 'progress']);
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || typeof e.data.__qlcvToBg !== 'string' || !TYPES.has(e.data.type)) return;
  const id = e.data.__qlcvToBg;
  chrome.runtime.sendMessage({ type: e.data.type, data: e.data.data }, (result) => {
    const err = chrome.runtime.lastError;
    window.postMessage({ __qlcvReply: id, result: err ? { ok: false, error: err.message } : result }, location.origin);
  });
});
// Từ cửa sổ tiện ích: "Đồng bộ ngay", và hỏi DNIS đang đăng nhập tài khoản nào.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return undefined;
  if (msg.type === 'run-now') {
    window.postMessage({ __qlcvRunNow: true }, location.origin);
    reply({ ok: true });
  } else if (msg.type === 'who') {
    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => finish(null), 15000);
    const onMsg = (e) => {
      if (e.source === window && e.data && e.data.__qlcvWho === id && 'who' in e.data) finish(e.data.who);
    };
    function finish(who) {
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      reply({ ok: Boolean(who), who });
    }
    window.addEventListener('message', onMsg);
    window.postMessage({ __qlcvWho: id }, location.origin);
    return true;
  }
  return undefined;
});
