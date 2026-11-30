// Chạy trong trang DNIS (world MAIN để gọi được hàm của DNIS). CHỈ ĐỌC: không bấm nút, không gửi gì trên DNIS.
//  1. Đọc các dòng văn bản đến đang có trên màn hình (và các danh sách đã ghi nhớ, nạp lại trong khung ẩn) → gửi sang phần mềm.
//  2. Tải file đính kèm của văn bản mới (giống nút tải file của DNIS) → gửi sang phần mềm.
//  3. Đọc "Tổng hợp ý kiến xử lý" của các văn bản phần mềm đang theo dõi → phần mềm tự giao việc theo bước lãnh đạo chuyển.
(() => {
  if (window.top !== window || window.__qlcvSync) return;
  window.__qlcvSync = true;

  const EVERY = 5 * 60 * 1000; // mỗi 5 phút
  const RELOAD_LIST = 10 * 60 * 1000; // nạp lại danh sách đã ghi nhớ mỗi 10 phút
  const MAX_FILE = 4 * 1024 * 1024; // phần mềm nhận file tối đa ~4 MB mỗi lần gửi
  const TAB = Math.random().toString(36).slice(2);
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ───── gửi sang tiện ích (qua bridge.js) ─────
  const send = (type, data) =>
    new Promise((resolve) => {
      const id = TAB + Math.random().toString(36).slice(2);
      const timer = setTimeout(() => done({ ok: false, error: 'Tiện ích không phản hồi' }), 180000);
      function done(r) {
        clearTimeout(timer);
        window.removeEventListener('message', onReply);
        resolve(r || { ok: false, error: 'Không có phản hồi' });
      }
      function onReply(e) {
        if (e.source === window && e.data && e.data.__qlcvReply === id) done(e.data.result);
      }
      window.addEventListener('message', onReply);
      window.postMessage({ __qlcvToBg: id, type, data }, location.origin);
    });

  // ───── DNIS đang đăng nhập tài khoản nào ─────
  // Phải chắc chắn mới chạy: hai biến của trang DNIS cùng ghi một tên, và hỏi lại máy chủ DNIS thấy phiên hiện tại vẫn là người đó
  // (đăng nhập người khác ở tab khác thì trang cũ vẫn hiện tên cũ, nhưng mọi lệnh đọc đã chạy dưới tên người mới).
  const NAME_RE = /^[a-z0-9._-]{2,100}$/;
  const userOf = (w) => {
    try {
      const a = clean(w.user_id_notification).toLowerCase();
      const b = clean(w.user_id_loginUpdateUser).toLowerCase();
      return a && a === b && NAME_RE.test(a) ? a : '';
    } catch (e) {
      return '';
    }
  };
  const fullName = () => clean((document.getElementById('spanFullNameHomePage') || {}).textContent);

  async function sessionUser() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(location.href, { credentials: 'include', cache: 'no-store', signal: ctl.signal });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (value) text += dec.decode(value, { stream: true });
        const m = /\buser_id_notification\s*=\s*["']([^"']*)["']/.exec(text);
        if (m) return clean(m[1]).toLowerCase(); // chỉ đọc phần đầu trang (~70 KB) rồi ngắt
        if (done || text.length > 2000000) return '';
      }
    } catch (e) {
      return '';
    } finally {
      clearTimeout(timer);
      ctl.abort();
    }
  }
  const guard = async (who) => {
    const now = await sessionUser();
    if (!now) throw new Error('Không kiểm tra được tài khoản DNIS đang đăng nhập, dừng để tránh gửi nhầm');
    if (now !== who) throw new Error('DNIS đã đổi sang tài khoản khác. Tải lại trang DNIS (⌘R hoặc F5)');
  };

  // ───── chỉ một tab DNIS chạy đồng bộ ─────
  const lock = () => {
    try {
      const cur = JSON.parse(localStorage.getItem('qlcv-sync-lock') || 'null');
      if (cur && cur.tab !== TAB && Date.now() - cur.ts < 2 * EVERY) return false;
      localStorage.setItem('qlcv-sync-lock', JSON.stringify({ tab: TAB, ts: Date.now() }));
      return true;
    } catch (e) {
      return true;
    }
  };
  window.addEventListener('beforeunload', () => {
    try {
      const cur = JSON.parse(localStorage.getItem('qlcv-sync-lock') || 'null');
      if (cur && cur.tab === TAB) localStorage.removeItem('qlcv-sync-lock');
    } catch (e) {
      /* bỏ qua */
    }
  });

  // ───── đọc dòng văn bản đến trong các khung (frame) cùng trang ─────
  const frames = (w, out = []) => {
    try {
      if (w.document && w.document.body) out.push(w);
    } catch (e) {
      return out;
    }
    for (let i = 0; i < w.frames.length; i++) frames(w.frames[i], out);
    return out;
  };

  function rowsIn(doc) {
    const rows = [];
    const g = (tr, n) => clean(tr.getAttribute(n));
    const cell = (tr, cls) => {
      const td = tr.querySelector(`td.${cls}`);
      return td ? clean(td.textContent) : '';
    };
    // Văn bản đến chờ xử lý / mới đến: <tr id="vb_<mã>" so_ky_hieu=…>
    for (const tr of doc.querySelectorAll('tr[id^="vb_"][so_ky_hieu], tr[id^="vb_"][trich_yeu]')) {
      const m = /^vb_(\d+)$/.exec(tr.id);
      if (!m) continue;
      rows.push({
        dnisId: m[1],
        kind: 'pending',
        summary: g(tr, 'trich_yeu'),
        number: g(tr, 'so_ky_hieu'),
        issuedDate: g(tr, 'ngay_van_ban'),
        receivedDate: g(tr, 'ngay_den'),
        issuer: g(tr, 'don_vi_ban_hanh'),
        arrivalNumber: cell(tr, 'sodendi') || cell(tr, 'hide_td_sodendi'),
        deadline: cell(tr, 'vanbanden_hienthi_han_xuly'),
        hasFiles: !!tr.querySelector('a[href*="allFileDownload"], td.files_class a, td.files_class img'),
      });
    }
    // Văn bản đến đã xử lý: <tr id="vanban_id_<mã>" flyid=…>, cột XLC là td.hien_nguoi_xlcc
    for (const tr of doc.querySelectorAll('tr[id^="vanban_id_"]')) {
      const id = g(tr, 'flyid') || tr.id.replace('vanban_id_', '');
      if (!/^\d+$/.test(id) || !(g(tr, 'so_ky_hieu') || g(tr, 'trich_yeu'))) continue;
      if (g(tr, 'congvandendi') && g(tr, 'congvandendi') !== '1') continue; // chỉ văn bản đến
      rows.push({
        dnisId: id,
        kind: 'done',
        summary: g(tr, 'trich_yeu'),
        number: g(tr, 'so_ky_hieu'),
        issuedDate: g(tr, 'ngay_van_ban'),
        receivedDate: g(tr, 'ngay_den'),
        issuer: g(tr, 'don_vi_ban_hanh'),
        arrivalNumber: cell(tr, 'sodendi'),
        xlc: cell(tr, 'hien_nguoi_xlcc'),
        deadline: cell(tr, 'vanbanden_hienthi_han_xuly'),
        hasFiles: !!tr.querySelector('td.files_class a, td.files_class img, a[href*="allFileDownload"]'),
      });
    }
    return rows;
  }

  const scanWindow = (w) => frames(w).flatMap((f) => rowsIn(f.document));

  // Ghi nhớ địa chỉ trang danh sách người dùng đã mở, để sau này tự nạp lại trong khung ẩn.
  // Ghi riêng cho từng tài khoản DNIS.
  const urlKey = (who) => `qlcv-list-urls:${who}`;
  const loadedKey = (who) => `qlcv-list-loaded:${who}`;
  function rememberLists(who) {
    try {
      localStorage.removeItem('qlcv-list-urls'); // bản cũ dùng chung mọi tài khoản
      localStorage.removeItem('qlcv-list-loaded');
      const urls = JSON.parse(localStorage.getItem(urlKey(who)) || '{}');
      for (const f of frames(window)) {
        const r = rowsIn(f.document);
        if (!r.length) continue;
        urls[r[0].kind] = f.location.href;
      }
      localStorage.setItem(urlKey(who), JSON.stringify(urls));
    } catch (e) {
      /* bỏ qua */
    }
  }

  function loadHidden(url, who) {
    return new Promise((resolve) => {
      const ifr = document.createElement('iframe');
      ifr.style.cssText = 'position:absolute;width:1200px;height:800px;left:-99999px;top:0;visibility:hidden';
      ifr.setAttribute('aria-hidden', 'true');
      ifr.src = url;
      let tries = 0;
      const finish = (rows) => {
        clearInterval(poll);
        setTimeout(() => ifr.remove(), 0);
        resolve(rows);
      };
      const poll = setInterval(() => {
        tries += 1;
        let rows = [];
        try {
          rows = scanWindow(ifr.contentWindow);
          // Danh sách vừa tải là của tài khoản khác (hoặc không rõ): bỏ.
          if (rows.length && userOf(ifr.contentWindow) !== who) return finish([]);
        } catch (e) {
          return finish([]);
        }
        if (rows.length || tries > 40) finish(rows); // tối đa ~60 giây
      }, 1500);
      document.body.appendChild(ifr);
    });
  }

  // ───── gọi hàm đọc dữ liệu của DNIS ─────
  const dnisWin = () => frames(window).find((w) => w.NEORemoting && w.DataRemoting) || window;
  const call = (kind, q) =>
    new Promise((resolve, reject) => {
      const w = dnisWin();
      const fn = kind === 'rset' ? w.NEORemoting && w.NEORemoting.getRSet : w.DataRemoting && w.DataRemoting.getDoc;
      if (!fn) return reject(new Error('Trang DNIS chưa sẵn sàng'));
      const timer = setTimeout(() => reject(new Error('DNIS không trả lời (có thể đã hết phiên đăng nhập)')), 30000);
      fn.call(kind === 'rset' ? w.NEORemoting : w.DataRemoting, q, (d) => {
        clearTimeout(timer);
        resolve(d);
      });
    });
  const parse = (d) => {
    if (typeof d !== 'string') return d;
    try {
      return JSON.parse(d);
    } catch (e) {
      try {
        return new (dnisWin().Function)(`return (${d})`)();
      } catch (e2) {
        return null;
      }
    }
  };

  async function logsOf(id) {
    const track = parse(await call('rset', `qlvb.van_ban_den.getDcmTrack("${id}","")`));
    const out = [];
    for (const t of Array.isArray(track) ? track.slice(0, 6) : []) {
      if (!/^\d+$/.test(String(t.doc_id).trim())) continue;
      const html = await call('doc', `qlvb.van_ban_den.getDcmTrackActivitiLog("${String(t.doc_id).trim()}","${t.schema_id}","","","")`);
      if (typeof html === 'string') out.push(html.slice(0, 390000));
    }
    return out;
  }

  // File đính kèm: đúng cách nút tải file của DNIS làm (getFileAttachLst → smartoffice/jbm/download.jsp).
  async function filesOf(id) {
    const w = dnisWin();
    const list = parse(await call('rset', `qlvb.van_ban_den.getFileAttachLst("${id}","${w.config_sort_file || ''}")`)) || [];
    const B = w.Base64_Coder;
    const out = [];
    for (const f of list.slice(0, 10)) {
      let path = String(f.hdd_file || '');
      if (path.indexOf('upload/') < 0) path = B.encode(path);
      const url = new URL(
        `smartoffice/jbm/download.jsp?5E1XCBS.=${encodeURIComponent(B.encode(f.name))}&5FpXTEW.=${path}&TFbm5O..=${B.encode('tailieudientu')}`,
        w.document.baseURI,
      ).href;
      const name = String(f.name || 'tai-lieu');
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 90000); // DNIS không trả file thì bỏ qua, không treo cả lượt
        const res = await fetch(url, { credentials: 'include', signal: ctl.signal });
        const mime = (res.headers.get('content-type') || '').split(';')[0];
        if (!res.ok || /text\/html/i.test(mime)) throw new Error('DNIS không trả file');
        const blob = await res.blob();
        clearTimeout(timer);
        if (blob.size > MAX_FILE) {
          out.push({ name, error: 'file lớn hơn 4 MB, tải tay vào phần mềm' });
          continue;
        }
        const b64 = await new Promise((r) => {
          const fr = new FileReader();
          fr.onload = () => r(String(fr.result).split(',')[1] || '');
          fr.readAsDataURL(blob);
        });
        out.push({ name, mime, b64 });
      } catch (e) {
        out.push({ name, error: e.name === 'AbortError' ? 'DNIS không trả file sau 90 giây' : String(e.message || e) });
      }
    }
    return out;
  }

  // ───── một lượt đồng bộ ─────
  let running = false;
  let step = '';
  const progress = (t) => {
    step = t;
    return send('progress', { step: t });
  };
  async function cycle(force) {
    if (running) {
      if (force) progress(step || 'Đang chạy lượt trước…'); // bấm lại khi đang chạy: chỉ báo đang làm gì
      return;
    }
    if (!force && !lock()) return;
    running = true;
    const who = userOf(window);
    const status = { rows: 0, created: 0, tasks: 0, files: 0, errors: [], dnisUser: who };
    try {
      if (!who) throw new Error('Chưa đăng nhập DNIS trên tab này, hoặc không đọc được tài khoản đang đăng nhập');
      if (!dnisWin().NEORemoting) throw new Error('Trang DNIS chưa sẵn sàng');
      // Tài khoản này chưa kết nối: dừng ngay, không đọc danh sách, không gửi gì.
      const hello = await send('hello', { dnisUser: who });
      if (!hello.ok) throw new Error(hello.error);
      if (!hello.connected) {
        status.notConnected = true;
        return;
      }
      progress('Đang kiểm tra tài khoản DNIS…');
      await guard(who);
      progress('Đang đọc bảng văn bản trên DNIS…');
      rememberLists(who);
      let rows = scanWindow(window);
      const urls = JSON.parse(localStorage.getItem(urlKey(who)) || '{}');
      const loaded = JSON.parse(localStorage.getItem(loadedKey(who)) || '{}');
      for (const kind of ['pending', 'done']) {
        if (!urls[kind] || rows.some((r) => r.kind === kind) || Date.now() - (loaded[kind] || 0) < RELOAD_LIST) continue;
        progress(kind === 'pending' ? 'Đang tải lại danh sách chờ xử lý (tối đa 1 phút)…' : 'Đang tải lại danh sách đã xử lý (tối đa 1 phút)…');
        loaded[kind] = Date.now();
        localStorage.setItem(loadedKey(who), JSON.stringify(loaded));
        rows = rows.concat(await loadHidden(urls[kind], who));
      }
      const seen = new Set();
      rows = rows.filter((r) => !seen.has(r.kind + r.dnisId) && seen.add(r.kind + r.dnisId));
      status.rows = rows.length;
      progress(`Đọc được ${rows.length} văn bản, đang gửi sang phần mềm…`);
      await guard(who);
      const scan = await send('scan', { dnisUser: who, rows: rows.slice(0, 300) });
      if (!scan.ok) throw new Error(scan.error);
      status.created = scan.created || 0;
      let fileNo = 0;
      for (const id of scan.needFiles || []) {
        progress(`Đang lấy file đính kèm (văn bản ${++fileNo}/${scan.needFiles.length})…`);
        const files = await filesOf(id);
        await guard(who); // file vừa tải vẫn dưới tên đúng người
        for (const f of files) {
          if (f.error) {
            status.errors.push(`${f.name}: ${f.error}`);
            continue;
          }
          const r = await send('file', { dnisUser: who, dnisId: id, name: f.name, mime: f.mime, b64: f.b64 });
          if (r.ok) status.files += r.saved || 0;
          else status.errors.push(`${f.name}: ${r.error}`);
        }
      }
      let failed = 0;
      let logNo = 0;
      const found = [];
      for (const id of scan.watch || []) {
        progress(`Đang đọc lịch sử xử lý (văn bản ${++logNo}/${scan.watch.length})…`);
        try {
          const logs = await logsOf(id);
          failed = 0;
          if (logs.length) found.push({ id, logs });
        } catch (e) {
          // Một văn bản đọc lỗi thì bỏ qua, đọc tiếp văn bản khác; lỗi 2 lần liền (thường là hết phiên) thì dừng lượt này.
          status.errors.push(String(e.message || e));
          if (++failed >= 2) break;
        }
        await sleep(300); // nhẹ nhàng với máy chủ DNIS
      }
      if (found.length) {
        await guard(who);
        for (const { id, logs } of found) {
          const r = await send('log', { dnisUser: who, dnisId: id, logs });
          if (r.ok) status.tasks += (r.created || []).length;
          else status.errors.push(r.error);
        }
      }
    } catch (e) {
      status.errors.push(String(e.message || e));
    } finally {
      running = false;
      status.errors = [...new Set(status.errors)].slice(0, 10);
      await send('status', status);
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.__qlcvRunNow) cycle(true);
    else if (typeof e.data.__qlcvWho === 'string' && !('who' in e.data)) {
      const id = e.data.__qlcvWho;
      const who = userOf(window);
      const answer = (w) => window.postMessage({ __qlcvWho: id, who: w }, location.origin);
      if (!who) answer(null);
      else sessionUser().then((now) => answer(now === who ? { dnisUser: who, fullName: fullName() } : null));
    }
  });
  setTimeout(() => cycle(false), 8000); // để trang DNIS nạp xong danh sách
  setInterval(() => cycle(false), EVERY);
})();
