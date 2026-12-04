// Chạy trong trang DNIS (world MAIN để gọi được hàm của DNIS). Đọc DNIS để gửi sang phần mềm; chỉ điền vào ô khi người dùng bấm "Điền".
// KHÔNG BAO GIỜ bấm Chuyển, Lưu, Trình, Ký, Trả lại… trên DNIS.
//  1. Đọc danh sách văn bản đến chờ xử lý và đã xử lý (địa chỉ lấy từ menu DNIS, nạp trong khung ẩn; không phụ thuộc trang đang mở) → gửi sang phần mềm.
//     Văn bản đã xử lý trước lúc kết nối thì không nhập, không giao việc.
//  2. PDF của văn bản: chỉ tải khi lãnh đạo mở cửa sổ Chuyển xử lý của văn bản đó (giống bấm tải file), gửi sang phần mềm đọc chữ rồi bỏ.
//  3. Đọc "Tổng hợp ý kiến xử lý" của các văn bản phần mềm đang theo dõi → phần mềm tự giao việc theo bước lãnh đạo chuyển.
//  4. Cửa sổ Chuyển xử lý: hiện bảng gợi ý giao việc (hoặc chọn "Chỉ để biết"); lãnh đạo sửa, bấm Điền rồi tự bấm Chuyển.
//  5. Dự thảo văn bản đi (danh sách văn bản đi của lãnh đạo): đọc lịch sử trình, trả, chuyển văn thư, ban hành → mốc của công việc.
(() => {
  if (window.top !== window || window.__qlcvSync) return;
  window.__qlcvSync = true;

  const EVERY = 5 * 60 * 1000; // mỗi 5 phút
  const RELOAD_LIST = 10 * 60 * 1000; // nạp lại danh sách đã ghi nhớ mỗi 10 phút
  const SMALL_FILE = 3 * 1024 * 1024; // lớn hơn thì gửi từng mảnh
  const MAX_FILE = 25 * 1024 * 1024; // PDF lớn hơn thường là bản scan: chỉ ghi tên, không đọc chữ
  const MAX_PAGES = 100; // chặn vòng lặp vô tận khi đọc các trang của danh sách
  const TAB = Math.random().toString(36).slice(2);
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  // Hẹn giờ chạy trong một Worker nhỏ: tab DNIS bị che/thu nhỏ thì Chrome dồn hẹn giờ của trang (chuỗi hẹn giờ chỉ chạy mỗi phút một
  // lần), làm lượt đồng bộ 5 phút chạy trễ và mỗi bước chờ bảng 1,5 giây kéo thành 1 phút. Hẹn giờ trong Worker không bị dồn như vậy.
  const ticker = (() => {
    try {
      const url = URL.createObjectURL(new Blob(['onmessage=(e)=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' }));
      const w = new Worker(url);
      const waits = new Map();
      let n = 0;
      w.onmessage = (e) => {
        const f = waits.get(e.data);
        waits.delete(e.data);
        if (f) f();
      };
      return (ms) => new Promise((r) => {
        const id = ++n;
        waits.set(id, r);
        w.postMessage({ id, ms });
      });
    } catch (e) {
      return null; // trang chặn Worker: dùng hẹn giờ thường
    }
  })();
  const sleep = (ms) => (ticker ? ticker(ms) : new Promise((r) => setTimeout(r, ms)));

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

  // Hỏi lại máy chủ DNIS ai đang đăng nhập. Trang đang mở để lâu có thể là địa chỉ dùng một lần (không còn ghi tên người):
  // thử thêm các địa chỉ danh sách lấy từ menu DNIS (chỉ đọc), rồi mới coi là không kiểm tra được.
  async function sessionUser() {
    const tried = new Set();
    for (const url of [location.href, ...Object.values(menuLists())]) {
      if (tried.has(url) || tried.size >= 3) continue;
      tried.add(url);
      const u = await sessionUserAt(url);
      if (u) return u;
    }
    return '';
  }
  async function sessionUserAt(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(url, { credentials: 'include', cache: 'no-store', signal: ctl.signal });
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
    if (!now) throw new Error('DNIS có thể đã hết phiên đăng nhập: tải lại trang DNIS (⌘R hoặc F5), đăng nhập lại nếu được hỏi. Chưa gửi gì để tránh gửi nhầm');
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

  // Dự thảo văn bản đi: "cần trình ký" <tr tridrecord=…>, "đã trình ký"/"đã phát hành" <tr id="vanban_id_…" congvandendi="2">.
  function draftsIn(doc) {
    const out = [];
    const g = (tr, n) => clean(tr.getAttribute(n));
    for (const tr of doc.querySelectorAll('tr[tridrecord]')) {
      const id = g(tr, 'tridrecord');
      if (/^\d+$/.test(id)) out.push({ dnisId: id, number: g(tr, 'so_ky_hieu'), summary: g(tr, 'trich_yeu'), date: g(tr, 'ngay_van_ban') });
    }
    for (const tr of doc.querySelectorAll('tr[id^="vanban_id_"][congvandendi="2"]')) {
      const id = g(tr, 'flyid') || tr.id.replace('vanban_id_', '');
      if (/^\d+$/.test(id)) out.push({ dnisId: id, number: g(tr, 'so_ky_hieu'), summary: g(tr, 'trich_yeu'), date: g(tr, 'ngay_van_ban') });
    }
    return out;
  }

  const scanWindow = (w, reader = rowsIn) => frames(w).flatMap((f) => reader(f.document));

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

  // Địa chỉ danh sách lấy từ menu của DNIS: <a href='javascript:link("m3065","<cấu hình>","", " ",0,0,"&…&6yXl=VAN_BAN_DEN_CA_NHAN&TFbm5O..=CaNhan…")'>.
  // Không bấm menu, chỉ ghép địa chỉ đúng như hàm link() của DNIS để nạp trong khung ẩn.
  const LINK_RE = /^javascript:link\("([^"]*)","([^"]*)","([^"]*)","[^"]*",[^,]*,[^,]*,"([^"]*)"\)/;
  // Có tài khoản ghi "Văn bản Cá nhân chờ xử lý" (…=CaNhan), có tài khoản ghi "Văn bản đến chờ xử lý" (không ghi loại). Không lấy "Văn bản Đơn vị".
  const isPending = (p) => /&6yXl=VAN_BAN_DEN_CA_NHAN&/.test(p) && !/&TFbm5O\.\.=(?!CaNhan(&|$))/.test(p);
  const isPersonal = (p) => /&TFbm5O\.\.=CaNhan(&|$)/.test(p);
  const isDone = (p) => /&6yXl=VAN_BAN_DA_XU_LY&CE9X635XCcHXCW\.\.=1(&|$)/.test(p);
  // Văn bản đi của lãnh đạo: cần trình ký, đã trình ký, đã phát hành.
  const draftKind = (p) => (/&6yXl=vanban_di(&|$)/.test(p) ? 'draftTodo' : /&6yXl=VAN_BAN_DA_XU_LY&CE9X635XCcHXCW\.\.=2(&|$)/.test(p) ? 'draftDone' : /&6yXl=vanban_di_da_banhanh(&|$)/.test(p) ? 'draftIssued' : '');
  function menuLists() {
    const out = {};
    for (const f of frames(window)) {
      let base = ['/qlvbdh_dnigov/main?IzL1Dx9w5BxmCEtw5A9c6Bnb=CEt1CzAwJyHx4yjbTq9vCBtuTt9fCcPbUo..&IyLlCc5f5w5fCES.=', '&CBAkTA9f5o..='];
      const src = typeof f.link === 'function' ? /refreshUrl\s*=\s*"([^"]+)"\s*\+\s*config\s*\+\s*"([^"]+)"/.exec(String(f.link)) : null;
      if (src) base = [src[1], src[2]];
      for (const a of f.document.querySelectorAll('a[href^="javascript:link("]')) {
        const m = LINK_RE.exec(a.getAttribute('href') || '');
        const kind = m && (isPending(m[4]) ? 'pending' : isDone(m[4]) ? 'done' : draftKind(m[4]));
        if (kind && (!out[kind] || (kind === 'pending' && isPersonal(m[4])))) out[kind] = new URL(base[0] + m[2] + base[1] + m[1] + m[4] + m[3], location.href).href;
      }
    }
    return out;
  }

  // Danh sách DNIS chia trang (đối tượng `page` của DNIS). Số trang của danh sách trong một cửa sổ.
  const pager = (w) => {
    try {
      const p = w.page;
      if (!p || typeof p.gotoPage !== 'function') return null;
      const total = Math.ceil(Number(p.totalRec) / Number(p.page_rec)) || Math.floor(Number(p.totalPage)) || 1;
      return { p, total, cur: Number(p.curr_page) || 1 };
    } catch (e) {
      return null;
    }
  };
  const pagesOf = (w) => Math.max(1, ...frames(w).map((f) => (pager(f) || { total: 1 }).total));

  // Lật từng trang TRONG KHUNG ẨN (không đụng trang người dùng đang xem). stopAt(rows): đủ rồi thì thôi.
  async function readPages(w, first, who, stopAt, reader = rowsIn) {
    const all = first.slice();
    const f = frames(w).find((x) => reader(x.document).length && pager(x));
    const pg = f && pager(f);
    if (!pg || pg.total < 2) return all;
    if (pg.total > MAX_PAGES) missedPages += pg.total - MAX_PAGES; // quá dài: không đọc hết
    const sig = (rows) => rows.map((r) => (r.kind || '') + r.dnisId).join();
    let last = sig(first);
    for (let n = 1; n <= Math.min(pg.total, MAX_PAGES); n++) {
      if (n === pg.cur) continue;
      progress(`Đang đọc trang ${n}/${pg.total} của danh sách…`);
      pg.p.gotoPage(n);
      let rows = [];
      for (let t = 0; t < 40; t++) {
        await sleep(500);
        rows = reader(f.document);
        if (rows.length && sig(rows) !== last) break;
        rows = [];
      }
      if (!rows.length) {
        missedPages += 1; // trang không tải được: báo để người dùng biết còn thiếu
        continue;
      }
      if (userOf(f) !== who) throw new Error('đổi tài khoản');
      last = sig(rows);
      all.push(...rows);
      if (stopAt && stopAt(rows)) break;
    }
    return all;
  }
  let missedPages = 0;

  // Trả về các dòng; [] (có .sure) nếu DNIS ghi rõ danh sách rỗng ("Không tìm thấy dữ liệu"); null nếu không tải được (hết phiên, mạng,
  // hoặc bảng đã vẽ mà mãi không có dòng, không có chữ "không tìm thấy": chưa chắc là rỗng, không được coi là rỗng).
  function loadHidden(url, who, stopAt, reader = rowsIn) {
    return new Promise((resolve) => {
      const ifr = document.createElement('iframe');
      ifr.style.cssText = 'position:absolute;width:1200px;height:800px;left:-99999px;top:0;visibility:hidden';
      ifr.setAttribute('aria-hidden', 'true');
      ifr.src = url;
      let tries = 0;
      let empty = 0;
      let quiet = 0;
      const cacheKey = `pageCache_${who}`; // DNIS nhớ trang đang xem ở đây và xoá khi nạp: giữ lại cho người dùng
      const cached = sessionStorage.getItem(cacheKey);
      const finish = (rows) => {
        if (cached !== null) sessionStorage.setItem(cacheKey, cached);
        setTimeout(() => ifr.remove(), 0);
        resolve(rows);
      };
      // Trả về true khi đã xong (gọi finish hoặc chuyển sang đọc các trang).
      const poll = () => {
        tries += 1;
        let rows = [];
        try {
          rows = scanWindow(ifr.contentWindow, reader);
          // Danh sách vừa tải là của tài khoản khác (hoặc không rõ): bỏ.
          if (rows.length && userOf(ifr.contentWindow) !== who) return finish(null) || true;
          // DNIS ghi rõ "Không tìm thấy dữ liệu" (vài lần liền): danh sách rỗng, không phải chờ hết giờ.
          // Bảng vẽ rồi mà chưa có dòng thì có thể DNIS đang tải chậm: chờ tiếp, không coi là rỗng.
          const none = frames(ifr.contentWindow).some((f) => {
            const box = f.document.getElementById('div_data_list');
            return box && userOf(f) === who && (/không (tìm thấy|có) dữ liệu/i.test(box.textContent) || !!box.querySelector('#not_found_td'));
          });
          empty = none && !rows.length ? empty + 1 : 0;
          if (empty >= 3) return finish(Object.assign([], { sure: true })) || true;
          // Có danh sách DNIS rỗng chỉ báo bằng thông báo nổi, bảng để trống: bảng đã vẽ ~20 giây mà không có dòng thì coi là rỗng
          // nhưng KHÔNG chắc (không dùng để đánh dấu văn bản đã rời hộp chờ).
          const drawn = frames(ifr.contentWindow).some((f) => {
            const box = f.document.getElementById('div_data_list');
            return box && userOf(f) === who && !!box.querySelector('table');
          });
          quiet = drawn && !rows.length ? quiet + 1 : 0;
          if (quiet >= 14) return finish([]) || true;
        } catch (e) {
          return finish(null) || true;
        }
        if (rows.length) {
          readPages(ifr.contentWindow, rows, who, stopAt, reader).then(finish, () => finish(rows));
          return true;
        }
        if (tries > 40) return finish(null) || true; // tối đa ~60 giây
        return false;
      };
      document.body.appendChild(ifr);
      (async () => {
        do await sleep(1500);
        while (!poll());
      })();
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

  async function logsOf(id, info = {}) {
    const track = parse(await call('rset', `qlvb.van_ban_den.getDcmTrack("${id}","")`));
    // Dự thảo đã bị xoá: DNIS vẫn trả lịch sử nhưng ô đơn vị để trống.
    info.gone = Array.isArray(track) && track.length > 0 && track.every((t) => !clean(t.unit));
    const out = [];
    for (const t of Array.isArray(track) ? track.slice(0, 6) : []) {
      if (!/^\d+$/.test(String(t.doc_id).trim())) continue;
      const html = await call('doc', `qlvb.van_ban_den.getDcmTrackActivitiLog("${String(t.doc_id).trim()}","${t.schema_id}","","","")`);
      if (typeof html === 'string') out.push(html.slice(0, 390000));
    }
    return out;
  }

  // Dự thảo soạn bằng nút "Văn bản trả lời" của văn bản đến này (chỉ đọc).
  async function repliesOf(id) {
    try {
      const list = parse(await call('rset', `qlvb.van_ban_den.getVBDiLienQuan("${id}")`));
      return Array.isArray(list) ? list.map((x) => clean(x.id)).filter((x) => /^\d+$/.test(x)).slice(0, 50) : undefined;
    } catch (e) {
      return undefined;
    }
  }

  // File đính kèm: đúng cách nút tải file của DNIS làm (getFileAttachLst → smartoffice/jbm/download.jsp).
  async function filesOf(id) {
    const w = dnisWin();
    const list = parse(await call('rset', `qlvb.van_ban_den.getFileAttachLst("${id}","${w.config_sort_file || ''}")`)) || [];
    const B = w.Base64_Coder;
    const out = [];
    for (const f of list.slice(0, 100)) {
      let path = String(f.hdd_file || '');
      if (path.indexOf('upload/') < 0) path = B.encode(path);
      const url = new URL(
        `smartoffice/jbm/download.jsp?5E1XCBS.=${encodeURIComponent(B.encode(f.name))}&5FpXTEW.=${path}&TFbm5O..=${B.encode('tailieudientu')}`,
        w.document.baseURI,
      ).href;
      const name = String(f.name || 'tai-lieu');
      if (/\.[a-z0-9]{2,5}$/i.test(name) && !/\.pdf$/i.test(name)) {
        out.push({ name, skip: true }); // không phải PDF: không tải về
        continue;
      }
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 300000); // DNIS không trả file thì bỏ qua, không treo cả lượt
        const res = await fetch(url, { credentials: 'include', signal: ctl.signal });
        const mime = (res.headers.get('content-type') || '').split(';')[0];
        if (!res.ok || /text\/html/i.test(mime)) throw new Error('DNIS không trả file');
        const blob = await res.blob();
        clearTimeout(timer);
        if (blob.size > MAX_FILE) {
          out.push({ name, skip: true });
          continue;
        }
        out.push({ name, mime, blob });
      } catch (e) {
        out.push({ name, error: e.name === 'AbortError' ? 'DNIS không trả file sau 5 phút' : String(e.message || e) });
      }
    }
    return out;
  }

  const toB64 = (blob) =>
    new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(String(fr.result).split(',')[1] || '');
      fr.readAsDataURL(blob);
    });

  // Gửi một file: nhỏ thì một lần, lớn thì từng mảnh. Trả về { ok, saved, error }.
  // quiet: tải lúc lãnh đạo mở văn bản, không phải lượt đồng bộ: không ghi tiến độ vào cửa sổ tiện ích (sẽ khoá nút Đồng bộ ngay).
  async function sendFile(who, dnisId, f, quiet) {
    const meta = { dnisUser: who, dnisId, name: f.name, mime: f.mime || 'application/octet-stream', size: f.blob.size };
    if (!meta.size) return { ok: false, error: 'file trống' };
    if (meta.size <= SMALL_FILE) return send('file', { ...meta, b64: await toB64(f.blob) });
    const start = await send('big', meta);
    if (!start.ok || start.skip) return start.ok ? { ok: true, saved: 0 } : start;
    const n = Math.ceil(meta.size / start.partSize);
    for (let i = 0; i < n; i++) {
      if (!quiet) progress(`Đang gửi file lớn ${f.name.slice(0, 40)} (${Math.round((i / n) * 100)}%)…`);
      const b64 = await toB64(f.blob.slice(i * start.partSize, (i + 1) * start.partSize));
      let r = await send('bigPart', { dnisUser: who, dnisId, upload: start.upload, i, b64 });
      if (!r.ok) r = await send('bigPart', { dnisUser: who, dnisId, upload: start.upload, i, b64 }); // mạng chập chờn: thử lại một lần
      if (!r.ok) return r;
    }
    return send('bigDone', { ...meta, upload: start.upload });
  }

  // ───── một lượt đồng bộ ─────
  let running = false;
  let step = '';
  const progress = (t) => {
    step = t;
    return send('progress', { step: t });
  };
  // onlyId: đang cần một văn bản có sẵn trên màn hình (bấm "Đưa vào phần mềm") thì không nạp lại các danh sách.
  async function cycle(force, onlyId) {
    if (running) {
      if (force) progress(step || 'Đang chạy lượt trước…'); // bấm lại khi đang chạy: chỉ báo đang làm gì
      return;
    }
    if (!force && !lock()) return;
    running = true;
    const who = userOf(window);
    missedPages = 0;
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
      const seen = new Set();
      const scan = { needFiles: [], watch: [], probe: [] };
      const byId = new Map();
      const sendRows = async (list) => {
        const rows = list.filter((r) => !seen.has(r.kind + r.dnisId) && seen.add(r.kind + r.dnisId));
        status.rows += rows.length;
        status.pending = (status.pending || 0) + rows.filter((r) => r.kind === 'pending').length;
        for (const r of rows) if (r.kind === 'done') byId.set(r.dnisId, r);
        await guard(who);
        for (let i = 0; i < rows.length; i += 50) {
          progress(`Đang gửi văn bản ${Math.min(i + 50, rows.length)}/${rows.length}…`);
          const r = await send('scan', { dnisUser: who, rows: rows.slice(i, i + 50) });
          if (!r.ok) throw new Error(r.error);
          status.created += r.created || 0;
          status.skipped = (status.skipped || 0) + (r.skipped || 0);
          scan.needFiles.push(...(r.needFiles || []));
          scan.probe.push(...(r.probe || []));
          scan.watch = [...new Set([...scan.watch, ...(r.watch || [])])];
        }
      };
      const screen = scanWindow(window);
      const quick = Boolean(onlyId) && screen.some((r) => r.dnisId === onlyId);
      // Văn bản chờ xử lý được gửi trước, không phải đợi danh sách đã xử lý.
      await sendRows(screen.filter((r) => r.kind === 'pending'));
      const menu = menuLists();
      const urls = { ...JSON.parse(localStorage.getItem(urlKey(who)) || '{}'), ...menu };
      const loaded = JSON.parse(localStorage.getItem(loadedKey(who)) || '{}');
      for (const kind of quick ? [] : ['pending', 'done']) {
        // Danh sách đang mở có thể đã cũ hoặc mới là một trang: vẫn nạp bản mới trong khung ẩn.
        const shown = screen.some((r) => r.kind === kind);
        if (shown && kind === 'done') await sendRows(screen.filter((r) => r.kind === 'done'));
        if (shown && !menu[kind] && pagesOf(window) < 2) {
          if (kind === 'pending') status.pendingBox = screen.filter((r) => r.kind === 'pending').length; // màn hình đang mở chính là hộp chờ, đủ một trang
          continue;
        }
        if (!urls[kind]) {
          if (kind === 'pending') status.errors.push('Chưa thấy menu "Văn bản Cá nhân chờ xử lý" trên DNIS nên chưa đọc được danh sách đó: mở mục này một lần');
          continue;
        }
        // Hộp chờ xử lý đọc lại mỗi lượt (để biết văn bản nào đã rời hộp); danh sách đã xử lý 10 phút một lần.
        if (kind === 'done' && !force && Date.now() - (loaded[kind] || 0) < RELOAD_LIST) continue;
        progress(kind === 'pending' ? 'Đang tải danh sách chờ xử lý (tối đa 1 phút)…' : 'Đang tải danh sách đã xử lý (tối đa 1 phút)…');
        // Danh sách đã xử lý: dừng khi cả trang đều là văn bản đến quá 7 ngày (chỉ cần các lần chuyển gần đây).
        const old = (r) => {
          const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(r.receivedDate || '');
          return m && Date.now() - new Date(+m[3], m[2] - 1, +m[1]).getTime() > 7 * 86400000;
        };
        const missedBefore = missedPages;
        const got = await loadHidden(urls[kind], who, kind === 'done' ? (list) => list.every(old) : null);
        if (!got) {
          status.errors.push(`Không tải được danh sách ${kind === 'pending' ? 'chờ xử lý' : 'đã xử lý'} (DNIS chậm hoặc đã hết phiên đăng nhập)`);
          continue;
        }
        loaded[kind] = Date.now();
        localStorage.setItem(loadedKey(who), JSON.stringify(loaded));
        await sendRows(got.filter((r) => r.kind === kind));
        // Đọc trọn hộp chờ (đủ mọi trang): văn bản không còn trong hộp là lãnh đạo đã xử lý trên DNIS.
        if (kind === 'pending' && missedPages === missedBefore && (got.length || got.sure)) {
          const r = await send('pending', { dnisUser: who, ids: [...new Set(got.filter((x) => x.kind === 'pending').map((x) => x.dnisId))] });
          if (!r.ok) status.errors.push(r.error);
          else status.pendingBox = got.filter((x) => x.kind === 'pending').length;
        }
      }
      // Không có dòng nào để gửi: vẫn hỏi phần mềm đang theo dõi những văn bản nào.
      if (!seen.size) {
        await guard(who);
        const r = await send('scan', { dnisUser: who, rows: [] });
        if (!r.ok) throw new Error(r.error);
        scan.watch = r.watch || [];
      }
      if (missedPages) status.errors.push(`${missedPages} trang của danh sách không tải được, lượt sau đọc lại`);
      // Văn bản đã xử lý mà phần mềm chưa có: đọc lịch sử, phần mềm chỉ nhập nếu được chuyển sau lúc kết nối. Mỗi văn bản hỏi lại sau 1 giờ.
      const probedKey = `qlcv-probed:${who}`;
      const probed = JSON.parse(localStorage.getItem(probedKey) || '{}');
      for (const k of Object.keys(probed)) if (Date.now() - probed[k] > 3600000) delete probed[k];
      let probeNo = 0;
      for (const id of quick ? [] : [...new Set(scan.probe)].filter((x) => force || !probed[x])) {
        progress(`Đang xem văn bản đã xử lý có phải mới chuyển không (${++probeNo})…`);
        try {
          const logs = await logsOf(id);
          await guard(who);
          const r = logs.length ? await send('probe', { dnisUser: who, row: byId.get(id), logs }) : { ok: true };
          if (!r.ok) throw new Error(r.error);
          probed[id] = Date.now();
          if (r.created) {
            status.created += r.created;
            scan.needFiles.push(...(r.needFiles || []));
            scan.watch = [...new Set([...scan.watch, id])];
          }
        } catch (e) {
          status.errors.push(String(e.message || e));
          break;
        }
        await sleep(300);
      }
      localStorage.setItem(probedKey, JSON.stringify(probed));
      scan.needFiles = [...new Set(scan.needFiles)];
      // File của văn bản chỉ tải khi lãnh đạo mở cửa sổ Chuyển xử lý của văn bản đó (xem readFiles).
      let failed = 0;
      let logNo = 0;
      const found = [];
      for (const id of scan.watch || []) {
        progress(`Đang đọc lịch sử xử lý (văn bản ${++logNo}/${scan.watch.length})…`);
        try {
          const logs = await logsOf(id);
          const replies = await repliesOf(id);
          failed = 0;
          if (logs.length) found.push({ id, logs, replies });
        } catch (e) {
          // Một văn bản đọc lỗi thì bỏ qua, đọc tiếp văn bản khác; lỗi 2 lần liền (thường là hết phiên) thì dừng lượt này.
          status.errors.push(String(e.message || e));
          if (++failed >= 2) break;
        }
        await sleep(300); // nhẹ nhàng với máy chủ DNIS
      }
      if (found.length) {
        await guard(who);
        for (const { id, logs, replies } of found) {
          const r = await send('log', { dnisUser: who, dnisId: id, logs, replies });
          if (r.ok) status.tasks += (r.created || []).length;
          else status.errors.push(r.error);
        }
      }
      if (!onlyId) await syncDrafts(who, force, urls, loaded, status);
    } catch (e) {
      status.errors.push(String(e.message || e));
    } finally {
      running = false;
      status.errors = [...new Set(status.errors)].slice(0, 10);
      await send('status', status);
    }
  }

  // ───── dự thảo văn bản đi: trình, trả, chuyển văn thư, ban hành ─────
  async function syncDrafts(who, force, urls, loaded, status) {
    const rows = [];
    const seenIds = new Set();
    const old = (r) => {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(r.date || '');
      return m && Date.now() - new Date(+m[3], m[2] - 1, +m[1]).getTime() > 45 * 86400000;
    };
    // Đã phát hành đọc trước: dự thảo có ở cả hai danh sách thì ghi là đã ban hành.
    for (const kind of ['draftIssued', 'draftDone', 'draftTodo']) {
      // "Cần trình ký" đọc mỗi lượt (dự thảo mới trình vào đây); hai danh sách kia 10 phút một lần.
      if (!urls[kind] || (kind !== 'draftTodo' && !force && Date.now() - (loaded[kind] || 0) < RELOAD_LIST)) continue;
      progress('Đang tải danh sách văn bản đi (tối đa 1 phút)…');
      const got = await loadHidden(urls[kind], who, (list) => list.every(old), draftsIn);
      if (!got) {
        const name = { draftTodo: 'Văn bản đi cần trình ký', draftDone: 'Văn bản đi đã trình ký', draftIssued: 'Văn bản đi đã phát hành' }[kind];
        status.errors.push(`Không tải được danh sách "${name}" (DNIS chậm hoặc đã hết phiên đăng nhập)`);
        continue;
      }
      loaded[kind] = Date.now();
      localStorage.setItem(loadedKey(who), JSON.stringify(loaded));
      for (const r of got) if (!old(r) && !seenIds.has(r.dnisId) && seenIds.add(r.dnisId)) rows.push({ ...r, kind });
    }
    await guard(who);
    const res = await send('drafts', { dnisUser: who, rows: rows.slice(0, 500) });
    if (!res.ok) throw new Error(res.error);
    let n = 0;
    let failed = 0;
    for (const id of res.watch || []) {
      progress(`Đang đọc lịch sử dự thảo (${++n}/${res.watch.length})…`);
      try {
        const info = {};
        const logs = await logsOf(id, info);
        failed = 0;
        if (!logs.length) continue;
        await guard(who);
        const r = await send('draftLog', { dnisUser: who, dnisId: id, logs, gone: info.gone });
        if (r.ok) status.steps = (status.steps || 0) + (r.applied || 0);
        else status.errors.push(r.error);
      } catch (e) {
        status.errors.push(String(e.message || e));
        if (++failed >= 2) break;
      }
      await sleep(300);
    }
    status.drafts = (res.watch || []).length;
    status.draftsOpen = res.open;
  }

  // ───── bảng chia việc trong cửa sổ Chuyển xử lý ─────
  // Hiện gợi ý của phần mềm; lãnh đạo sửa rồi bấm "Điền vào DNIS" (tích người, điền nội dung, hạn). Lãnh đạo tự bấm Chuyển.
  // Việc chỉ được giao khi lịch sử DNIS cho thấy đã chuyển thật.
  const LEVELS = ['N1', 'N2', 'N3', 'N4', 'N5'];
  let panel = null; // { f, dnisId, who, host, people, plan, filled, roleSig }

  function modalNow() {
    for (const f of frames(window)) {
      const d = f.document;
      const m = d.getElementById('modalNewVanBan');
      const grid = d.getElementById('dt_basic_test');
      const ta = d.getElementById('txtCommentBanHanh');
      const id = clean((d.getElementById('txt_id') || {}).value);
      if (m && grid && ta && /^\d+$/.test(id) && f.getComputedStyle(m).display !== 'none' && grid.getClientRects().length && grid.querySelector('input.rd_unit_emp')) return { f, d, m, id };
    }
    return null;
  }
  const boxes = (d, cls) => [...d.querySelectorAll(`#dt_basic_test input.${cls}`)].filter((b) => b.getAttribute('isunit') !== '1' && (b.closest('tr') || { getAttribute: () => '1' }).getAttribute('isunit') !== '1');
  const peopleIn = (d) =>
    boxes(d, 'rd_unit_emp')
      .map((b) => ({ u: clean(b.value).toLowerCase(), name: clean((b.closest('tr').querySelector('td label') || {}).textContent) }))
      .filter((p) => NAME_RE.test(p.u))
      .slice(0, 3000);
  const ticked = (d, cls) => boxes(d, cls).filter((b) => b.checked).map((b) => clean(b.value).toLowerCase()).filter((u) => NAME_RE.test(u));

  const el = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e[k] = v;
    }
    e.append(...kids.filter((x) => x != null));
    return e;
  };
  const CSS = `
    :host { all: initial; display: block; margin: 6px 0 10px; }
    .box { font: 14px/1.45 system-ui, sans-serif; color: #1f2933; background: #f5f9ff; border: 1px solid #b6d0f5; border-radius: 8px; padding: 10px 12px; }
    .top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
    b.t { font-size: 15px; } .muted { color: #667085; font-size: 12px; } .err { color: #991b1b; } .ok { color: #166534; } .warn { color: #92400e; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; } th { text-align: left; font-size: 12px; color: #475467; padding: 2px 4px; } td { padding: 3px 4px; vertical-align: top; }
    input, select { font: inherit; width: 100%; box-sizing: border-box; padding: 5px 6px; border: 1px solid #c7ccd1; border-radius: 6px; background: #fff; color: inherit; }
    button { font: inherit; padding: 6px 12px; border-radius: 6px; border: 1px solid #1d4ed8; background: #1d4ed8; color: #fff; cursor: pointer; } button.g { background: #fff; color: #1d4ed8; } button.x { border: 0; background: none; color: #991b1b; padding: 4px 6px; } button:disabled { opacity: .55; }
    label.mode { display: inline-flex; gap: 6px; align-items: center; margin-right: 14px; font-weight: 600; } label.mode input { width: auto; }
    .alarm { margin: 8px 0; padding: 8px 10px; border: 1px solid #f59e0b; border-left: 5px solid #b45309; border-radius: 6px; background: #fffbeb; color: #7c2d12; } .alarm button { padding: 3px 12px; background: #b45309; border-color: #b45309; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }`;

  function drawPanel(msg, kind) {
    const p = panel;
    const body = p.body;
    body.replaceChildren();
    const head = el('div', { className: 'top' }, el('b', { className: 't', textContent: 'Gợi ý giao việc (Quản lý công việc)' }), el('button', { className: 'g', type: 'button', textContent: p.open ? 'Thu gọn' : 'Mở ra', onclick: () => ((p.open = !p.open), drawPanel()) }));
    body.append(head);
    if (!p.open) return;
    const say = (t, c) => body.append(el('div', { className: c || '', textContent: t }));
    if (p.state === 'loading') return say('Đang lấy gợi ý…', 'muted');
    if (p.state === 'missing') {
      say('Văn bản này chưa có trong phần mềm.', 'warn');
      body.append(
        el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Đưa vào phần mềm', onclick: async () => {
          p.state = 'loading';
          drawPanel();
          await cycle(true, p.dnisId);
          if (panel === p) loadPlan();
        } }), el('span', { className: 'muted', textContent: 'hoặc chuyển như bình thường, không cần bảng này' })),
      );
      return undefined;
    }
    if (p.state === 'error') {
      say(p.error, 'err');
      body.append(el('button', { type: 'button', className: 'g', textContent: 'Thử lại', onclick: () => loadPlan() }));
      return undefined;
    }
    const { plan } = p;
    // Văn bản chỉ để biết: chuyển trên DNIS không tạo việc, không tính KPI.
    const mode = async (forInfo) => {
      const r = await send('mode', { dnisUser: p.who, dnisId: p.dnisId, forInfo });
      if (!r.ok) return drawPanel(r.error, 'err');
      plan.forInfo = forInfo;
      return drawPanel();
    };
    const radio = (v, text) => el('label', { className: 'mode' }, el('input', { type: 'radio', name: 'qlcv-mode', checked: Boolean(plan.forInfo) === v, onchange: () => mode(v) }), text);
    body.append(el('div', { className: 'row' }, radio(false, 'Giao việc (tính KPI)'), radio(true, 'Chỉ để biết (không tính KPI)')));
    if (plan.forInfo) {
      say('Chuyển văn bản này sẽ không tạo việc trong phần mềm, kể cả người được tích Xử lý chính. Lãnh đạo tự tích người, tự bấm Chuyển như thường.', 'muted');
      return undefined;
    }
    p.warnEl = el('div');
    body.append(p.warnEl);
    drawWarn(p);
    if (plan.existing.length) say(`Đã giao trong phần mềm: ${plan.existing.map((t) => `${t.name} – ${t.title}`).join('; ')}. Những người này không bị giao lần nữa.`, 'warn');
    if (!plan.hasContent) say('Chưa đọc được chữ trong file nên hạn chỉ là tạm tính 7 ngày.', 'warn');
    const tb = el('tbody');
    p.rows.forEach((r, i) => {
      const sel = el('select', { onchange: (e) => (r.u = e.target.value || null) }, el('option', { value: '', textContent: '— chọn người —' }), ...plan.choices.map((c) => el('option', { value: c.u, textContent: c.name, selected: c.u === r.u })));
      const role = el('select', { onchange: (e) => (r.role = e.target.value) }, el('option', { value: 'chu_tri', textContent: 'Xử lý chính', selected: r.role === 'chu_tri' }), el('option', { value: 'phoi_hop', textContent: 'Phối hợp', selected: r.role === 'phoi_hop' }));
      const why = [r.catalogItem && r.catalogItem.label ? `Danh mục: ${r.catalogItem.label}` : '', ...(r.reasons || [])].filter(Boolean).join(' · ');
      const level = el('select', { title: 'Đổi nhóm thì bỏ mục danh mục', onchange: (e) => { r.level = e.target.value; if (r.catalogItem) { r.catalogItem = null; drawPanel(); } } }, ...LEVELS.map((l) => el('option', { value: l, textContent: l, selected: l === (r.level || 'N2') })));
      tb.append(
        el('tr', {},
          el('td', { style: 'width:46%' }, el('input', { value: r.title, maxLength: 300, onchange: (e) => (r.title = e.target.value) }), el('div', { className: 'muted', textContent: why })),
          el('td', { style: 'width:20%' }, sel),
          el('td', { style: 'width:13%' }, role),
          el('td', { style: 'width:12%' }, el('input', { type: 'date', value: r.deadline || '', onchange: (e) => (r.deadline = e.target.value) })),
          el('td', { style: 'width:7%' }, level),
          el('td', {}, el('button', { className: 'x', type: 'button', title: 'Bỏ dòng', textContent: '✕', onclick: () => { p.rows.splice(i, 1); drawPanel(); } })),
        ),
      );
    });
    body.append(el('table', {}, el('thead', {}, el('tr', {}, ...['Công việc', 'Người thực hiện', 'Vai trò', 'Hạn', 'Nhóm', ''].map((t) => el('th', { textContent: t })))), tb));
    const fill = el('button', { type: 'button', textContent: p.busy ? 'Đang điền…' : 'Điền vào DNIS', disabled: Boolean(p.busy), onclick: () => fillNow() });
    body.append(
      el('div', { className: 'row' }, fill,
        el('button', { type: 'button', className: 'g', textContent: 'Thêm dòng', onclick: () => {
          const last = p.rows[p.rows.length - 1];
          p.rows.push({ title: '', u: null, role: 'phoi_hop', deadline: last ? last.deadline : '', level: 'N2', catalogItem: null, reasons: [] });
          drawPanel();
        } }),
        el('span', { className: 'muted', textContent: 'Chỉ điền, không chuyển. Kiểm tra rồi tự bấm Chuyển; chuyển xong phần mềm mới giao việc theo bảng này.' })),
    );
    if (msg) say(msg, kind || 'ok');
    return undefined;
  }

  async function loadPlan() {
    const p = panel;
    p.state = 'loading';
    drawPanel();
    try {
      await guard(p.who);
      p.people = peopleIn(p.f.document);
      const r = await send('plan', { dnisUser: p.who, dnisId: p.dnisId, people: p.people });
      if (panel !== p) return;
      if (!r.ok && r.status === 404) p.state = 'missing';
      else if (!r.ok) {
        p.state = 'error';
        p.error = r.error;
      } else {
        p.state = 'ready';
        p.plan = r;
        p.rows = r.rows;
      }
    } catch (e) {
      p.state = 'error';
      p.error = String(e.message || e);
    }
    if (panel === p) drawPanel();
    // Chưa có chữ của văn bản: lãnh đạo đang mở văn bản này, giờ mới tải file để tìm hạn, gợi ý người làm.
    if (panel === p && p.state === 'ready' && !p.plan.hasContent && !p.filesRead) {
      p.filesRead = true;
      if (await readFiles(p.who, p.dnisId)) loadPlan();
    }
  }

  /** Tải file của một văn bản (giống bấm tải file trên DNIS), gửi sang phần mềm đọc chữ. Trả về true nếu đọc được chữ. */
  async function readFiles(who, id) {
    try {
      const files = await filesOf(id);
      await guard(who);
      let bad = 0;
      let text = false;
      for (const f of files) {
        const r = f.skip ? { ok: true } : f.error ? { ok: false } : await sendFile(who, id, f, true);
        if (!r.ok) bad += 1;
        if (r.hasText) text = true;
      }
      await send('filesState', { dnisUser: who, dnisId: id, failed: bad, names: files.map((f) => f.name.slice(0, 300)) });
      return text;
    } catch (e) {
      return false;
    }
  }

  const ROLE_BOXES = ['rd_unit_emp', 'chk_unit_emp_xuly'];
  const personName = (p, u) => (u === p.who ? 'chính đồng chí' : (p.people.find((x) => x.u === u) || { name: u }).name);
  // Người đang được tích mà không nằm trong bảng. Chưa điền thì chỉ xét ô tích sẵn của chính lãnh đạo (người khác có thể do lãnh đạo tự tích).
  const outside = (p, d) => [...new Set(ROLE_BOXES.flatMap((c) => ticked(d, c)))].filter((u) => (p.inTable ? !p.inTable.includes(u) : u === p.who));
  /** Bỏ tích (chạy đúng xử lý của DNIS). Trả về { off: đã bỏ, left: DNIS không cho bỏ }. */
  function untick(d, users) {
    const off = new Set();
    for (const c of ROLE_BOXES) {
      for (const b of boxes(d, c)) {
        const u = clean(b.value).toLowerCase();
        if (!b.checked || !users.includes(u)) continue;
        b.click();
        off.add(u);
        const tr = b.closest('tr');
        if (tr) tr.style.background = '';
      }
    }
    return { off: [...off], left: [...off].filter((u) => ROLE_BOXES.some((c) => ticked(d, c).includes(u))) };
  }
  function drawWarn(p) {
    if (!p.warnEl) return;
    const now = modalNow();
    const list = now && now.id === p.dnisId ? outside(p, now.d) : [];
    const sig = list.join();
    if (p.warnEl.dataset.sig === sig) return;
    p.warnEl.dataset.sig = sig;
    p.warnEl.replaceChildren();
    p.warnEl.className = list.length ? 'alarm' : '';
    if (!list.length) return;
    p.warnEl.append(
      el('b', { textContent: `Đang tích người ngoài bảng: ${list.map((u) => personName(p, u)).join(', ')}. ` }),
      el('span', { textContent: 'Chuyển đi mà còn ô này thì DNIS vẫn ghi người đó xử lý. ' }),
      el('button', { type: 'button', textContent: 'Bỏ tích', onclick: () => {
        const at = modalNow();
        if (panel !== p || !at || at.id !== p.dnisId) return;
        const r = untick(at.d, list);
        drawWarn(p);
        if (r.left.length) drawPanel(`DNIS không cho bỏ tích ${r.left.map((u) => personName(p, u)).join(', ')}, bỏ bằng tay.`, 'err');
      } }),
    );
  }

  const dmy = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
  async function fillNow() {
    const p = panel;
    if (p.busy) return;
    const rows = p.rows.map((r) => ({ title: clean(r.title), u: r.u, role: r.role, deadline: r.deadline, level: r.level || 'N2', catalogItem: r.catalogItem ? r.catalogItem.id : null }));
    const bad = rows.findIndex((r) => !r.title || !r.u || !r.deadline);
    if (!rows.length || bad >= 0) return drawPanel(rows.length ? `Dòng ${bad + 1}: điền đủ công việc, người thực hiện và hạn.` : 'Bảng chưa có dòng nào.', 'err');
    p.busy = true;
    drawPanel();
    try {
      await guard(p.who);
      const saved = await send('draft', { dnisUser: p.who, dnisId: p.dnisId, people: p.people, rows });
      if (!saved.ok) throw new Error(saved.error);
      const now = modalNow();
      if (panel !== p || !now || now.id !== p.dnisId) throw new Error('Cửa sổ Chuyển xử lý đã đóng hoặc đổi sang văn bản khác, chưa điền gì.');
      const { d, f } = now;
      const problems = [];
      const find = (cls, u) => boxes(d, cls).find((b) => clean(b.value).toLowerCase() === u);
      const set = (cls, u, on) => {
        const b = find(cls, u);
        if (!b) return false;
        if (b.checked !== on) b.click(); // click() chạy đúng xử lý onchange của DNIS
        const tr = b.closest('tr');
        if (tr) tr.style.background = on ? '#fff3b0' : '';
        return true;
      };
      const uniq = (a) => [...new Set(a)];
      const xlc = uniq(rows.filter((r) => r.role === 'chu_tri').map((r) => r.u));
      const ph = uniq(rows.filter((r) => r.role === 'phoi_hop').map((r) => r.u));
      // Điền lại: bỏ những ô do lần điền trước tích mà bảng mới không còn. Ô lãnh đạo tự tích thì giữ nguyên.
      for (const [cls, u] of p.filled || []) if (!(cls === 'rd_unit_emp' ? xlc : ph).includes(u)) set(cls, u, false);
      for (const u of xlc) set('rd_unit_emp', u, true);
      for (const u of ph) set('chk_unit_emp_xuly', u, true);
      p.filled = [...xlc.map((u) => ['rd_unit_emp', u]), ...ph.map((u) => ['chk_unit_emp_xuly', u])];
      const nameOf = (u) => (p.plan.choices.find((c) => c.u === u) || { name: u }).name;
      await sleep(400); // DNIS có thể tự bỏ tích người trước (chỉ cho một người xử lý chính)
      for (const u of xlc) if (!(find('rd_unit_emp', u) || {}).checked) problems.push(`DNIS không giữ ô Xử lý chính của ${nameOf(u)}`);
      for (const u of ph) if (!(find('chk_unit_emp_xuly', u) || {}).checked) problems.push(`DNIS không giữ ô Phối hợp của ${nameOf(u)}`);
      // Văn thư trình lên thường tích sẵn chính lãnh đạo: chuyển đi mà còn ô này thì lãnh đạo vẫn bị ghi là người xử lý chính.
      const self = untick(d, [p.who]);
      if (self.left.length) problems.push('DNIS không cho bỏ ô tích của chính đồng chí, bỏ bằng tay');
      else if (self.off.length) problems.push('đã bỏ ô tích sẵn của chính đồng chí');
      p.inTable = [...xlc, ...ph];
      const extra = outside(p, d);
      if (extra.length) problems.push(`đang tích thêm người ngoài bảng: ${extra.map((u) => personName(p, u)).join(', ')}`);
      const put = (id, v) => {
        const x = d.getElementById(id);
        if (!x) return;
        if (f.jQuery) f.jQuery(x).val(v).trigger('change');
        else {
          x.value = v;
          x.dispatchEvent(new f.Event('change', { bubbles: true }));
        }
      };
      const ta = d.getElementById('txtCommentBanHanh');
      const comment = p.plan.direction || rows.map((r) => `- ${nameOf(r.u)}${r.role === 'phoi_hop' ? ' (phối hợp)' : ''}: ${r.title} (hạn ${dmy(r.deadline)})`).join('\n');
      const cur = clean(ta.value);
      if (!cur || cur === clean(p.comment)) {
        put('txtCommentBanHanh', comment);
        p.comment = comment;
      } else problems.push('ô Nội dung xử lý đã có chữ nên giữ nguyên');
      put('txtHanXuLyBanHanh', dmy(rows.find((r) => r.role === 'chu_tri').deadline));
      p.busy = false;
      drawPanel(`Đã điền: xử lý chính ${xlc.map(nameOf).join(', ')}${ph.length ? `; phối hợp ${ph.map(nameOf).join(', ')}` : ''}; hạn ${dmy(rows.find((r) => r.role === 'chu_tri').deadline)}. ${problems.length ? `Lưu ý: ${problems.join('; ')}. ` : ''}Kiểm tra rồi tự bấm Chuyển.`, problems.length ? 'warn' : 'ok');
    } catch (e) {
      p.busy = false;
      if (panel === p) drawPanel(String(e.message || e), 'err');
    }
    return undefined;
  }

  // Hạn đang gõ trên DNIS (dd/mm/yyyy → yyyy-mm-dd). DNIS chỉ gửi hạn khi ô đang hiện.
  const hanIn = (d, id) => {
    const x = d.getElementById(id);
    const m = x && x.getClientRects().length && /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean(x.value));
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  };

  // Gửi lần lượt: hai lần ghi sát nhau mà tới sai thứ tự thì bản cũ đè bản mới.
  const sendRoles = (p, r) => (p.chain = (p.chain || Promise.resolve()).then(() => send('roles', { dnisUser: p.who, dnisId: p.dnisId, ...r })));

  // Ghi lại ô đang tích và hạn (lịch sử DNIS không ghi ai xử lý chính, hạn bao nhiêu). Chỉ là gợi ý, không giao việc.
  async function noteRoles(p) {
    const d = p.f.document;
    const r = { xlc: ticked(d, 'rd_unit_emp'), ph: ticked(d, 'chk_unit_emp_xuly'), xem: ticked(d, 'chk_unit_emp_xem'), deadline: hanIn(d, 'txtHanXuLyBanHanh') };
    const sig = JSON.stringify(r);
    if (p.state === 'ready') drawWarn(p);
    if (sig === p.roleSig || p.state !== 'ready') return;
    p.roleSig = sig;
    p.touched = p.touched || r.xlc.length + r.ph.length > 0;
    if (r.xlc.length || r.ph.length || r.xem.length) await sendRoles(p, r);
  }

  // DNIS có cửa sổ Chuyển xử lý thứ hai ("Chuyển tiếp văn bản", bảng #dt_ds_chuyentiep). Ở đây chỉ ghi lại ô đang tích và hạn, không thêm gì vào màn hình.
  let fwd = null; // { f, dnisId, who, sig, connected, next, touched }
  function forwardNow() {
    for (const f of frames(window)) {
      const grid = f.document.getElementById('dt_ds_chuyentiep');
      const id = clean(f.current_id);
      // Chuyển hàng loạt: một lần chuyển nhiều văn bản, không biết ô tích là của văn bản nào nên không ghi.
      if (grid && grid.getClientRects().length && /^\d+$/.test(id) && Number(f.state_chuyen_hangloat) !== 1 && Number(f.isChuyenhangLoat) !== 1) return { f, grid, id };
    }
    return null;
  }
  function forwardTicks({ f, grid }) {
    const names = (sel) => [...new Set([...grid.querySelectorAll(sel)].filter((b) => b.checked).map((b) => clean(b.value).split('|')[0].toLowerCase()).filter((u) => NAME_RE.test(u) && !/^u\d+$/.test(u)))];
    // Mẫu bảng cũ không có cột "Xem để biết": chk_chuyentiep là xử lý chính, chk_chuyentiep_ph là phối hợp.
    const hasXem = [...grid.querySelectorAll('th')].some((h) => /xem để biết/i.test(clean(h.textContent)));
    const main = 'input[name="rdo_chuyentiep"], input[name="rd_unit_emp"]';
    const a = names('input[name="chk_chuyentiep"]');
    const b = names('input[name="chk_chuyentiep_ph"]');
    const xlc = [...new Set([...names(main), ...(hasXem ? [] : a)])];
    const ph = (hasXem ? a : b).filter((u) => !xlc.includes(u));
    const xem = (hasXem ? b : []).filter((u) => !xlc.includes(u) && !ph.includes(u));
    return { xlc, ph, xem, deadline: hanIn(f.document, 'txtHanXuLyChuyenTiep') };
  }
  async function watchForward() {
    const now = forwardNow();
    if (fwd && (!now || now.id !== fwd.dnisId || now.f !== fwd.f)) {
      const p = fwd;
      fwd = null;
      if (p.touched) afterClose(p);
    }
    if (!now) return;
    if (!fwd) {
      const who = userOf(window);
      if (!who || userOf(now.f) !== who) return;
      const p = (fwd = { f: now.f, dnisId: now.id, who, sig: '', next: 0 });
      const hello = await send('hello', { dnisUser: who });
      p.connected = hello.ok && hello.connected;
      return;
    }
    const p = fwd;
    if (!p.connected || Date.now() < p.next) return;
    const r = forwardTicks(now);
    const sig = JSON.stringify(r);
    if (sig === p.sig || !(r.xlc.length || r.ph.length || r.xem.length)) return;
    p.sig = sig;
    p.touched = true;
    const res = await sendRoles(p, r);
    if (!res.ok && p.sig === sig) (p.sig = ''), (p.next = Date.now() + 15000); // văn bản chưa có trong phần mềm, mất mạng…: thử lại sau
  }

  // Cửa sổ vừa đóng: có thể vừa chuyển → đọc lịch sử văn bản đó ngay, không chờ lượt 5 phút.
  async function afterClose(p) {
    await p.chain;
    for (const ms of [4000, 12000, 30000]) {
      await sleep(ms);
      try {
        await guard(p.who);
        const logs = await logsOf(p.dnisId);
        await guard(p.who);
        const r = logs.length ? await send('log', { dnisUser: p.who, dnisId: p.dnisId, logs }) : null;
        if (r && r.ok && (r.created || []).length) {
          await send('status', { dnisUser: p.who, rows: 1, created: 0, files: 0, tasks: r.created.length, errors: r.notes || [] });
          return;
        }
      } catch (e) {
        return;
      }
    }
  }

  async function watchModal() {
    const now = modalNow();
    if (panel && (!now || now.id !== panel.dnisId || now.f !== panel.f)) {
      const p = panel;
      panel = null;
      p.host.remove();
      if (p.touched) afterClose(p);
    }
    if (!now) return;
    if (panel) {
      noteRoles(panel);
      return;
    }
    const who = userOf(window);
    if (!who || userOf(now.f) !== who) return;
    const host = now.d.createElement('div');
    host.id = 'qlcv-panel';
    const root = host.attachShadow({ mode: 'closed' });
    const body = el('div', { className: 'box' });
    root.append(el('style', { textContent: CSS }), body);
    const p = (panel = { f: now.f, dnisId: now.id, who, host, body, open: true, state: 'loading', rows: [], filled: [], roleSig: '' });
    const hello = await send('hello', { dnisUser: who });
    if (panel !== p) return;
    if (!hello.ok || !hello.connected) return; // tài khoản chưa kết nối: không hiện, không đọc gì
    const at = now.m.querySelector('.modal-body') || now.m;
    at.insertBefore(host, at.firstChild);
    loadPlan();
  }
  setInterval(watchModal, 1200);
  setInterval(watchForward, 1200);
  // Bấm nút trong cửa sổ (kể cả Chuyển): ghi ô đang tích trước khi DNIS xử lý. Không chặn, không bấm thay.
  document.addEventListener('click', (e) => {
    if (panel && e.target && e.target.closest && e.target.closest('#modalNewVanBan .modal-footer')) noteRoles(panel);
    if (fwd) watchForward();
  }, true);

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
  // Tự chạy: lần đầu sau 8 giây (để trang DNIS nạp xong danh sách), rồi mỗi 5 phút (hẹn giờ trong Worker, xem sleep).
  (async () => {
    await sleep(8000);
    for (;;) {
      const t = Date.now();
      try {
        await cycle(false);
      } catch (e) {
        /* lượt lỗi đã báo trong cycle; lượt sau chạy lại */
      }
      await sleep(Math.max(30000, EVERY - (Date.now() - t)));
    }
  })();
})();
