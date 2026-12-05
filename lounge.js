/* =====================================================================
 * 北大惜食平台 NTPU SaveBite － lounge.js（交流廳、暱稱快速加入、QR 進場）
 * ---------------------------------------------------------------------
 * 這個檔案是「增補」：原本 app.js 的功能都沒拿掉，只在幾個地方掛上：
 *   1. 學生登入視窗最上面多一個「輸入暱稱快速加入」（免帳密）
 *   2. 首頁多一個「📱 掃碼加入」按鈕，跳出大 QR Code 給台下同學掃
 *   3. 學生端、店家端多一個「💬 交流廳」頁面（每則最多 10 個字、5 種貼圖）
 *
 * 即時同步會自動挑能用的方式：
 *   A. 在 Claude 線上版裡：room（即時廣播）＋ db（擁有者自動存聊天紀錄）
 *      ※ Claude 只讓「受邀且已登入」的人連線，公開連結進來的人只能看不能說。
 *   B. 放在一般網址（GitHub Pages、Netlify…）：用公開的 MQTT 即時通道，
 *      不用申請帳號或金鑰，同學掃碼就能聊天。
 *   C. 兩者都連不上：至少同一台瀏覽器的多個分頁會互通（方便自己測試）。
 * ===================================================================== */

const LOUNGE = {
  maxLen: 15,                 // 每則訊息最多 15 個字
  keep: 80,                   // 最多保留最近 80 則
  cooldownMs: 1200,           // 同一支手機連續發言的間隔
  // ★ 換一個字串就是全新的聊天室（例如報告前想清空舊訊息，也可以用店家端的「清空」）
  topicBase: 'savebite-tw-demo/lounge-7f3k2q',
  brokers: ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'],
  mqttLib: 'https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js',
  artifactUrl: 'https://claude.ai/artifact/QkG91oGc9RqyY35DxXz3n6'
};

/* 網址帶 #join（或 ?join）＝ 掃 QR Code 進來的，載入後直接打開暱稱加入視窗 */
const LOUNGE_JOIN_INTENT = /^#join\b/.test(location.hash) || /[?&]join\b/.test(location.search);

/* ---------- 5 種貼圖：飯糰「惜惜」表情包（純 SVG，不用載圖片） ---------- */
const STICKERS = [
  { id: 'like', label: '讚啦', color: '#3BAA6E' },
  { id: 'love', label: '愛了', color: '#E8594A' },
  { id: 'haha', label: '哈哈', color: '#E0A400' },
  { id: 'cry', label: '哭哭', color: '#4A90E2' },
  { id: 'hungry', label: '餓了', color: '#FF9F43' }
];
function stickerSvg(id) {
  const s = STICKERS.find(x => x.id === id) || STICKERS[0];
  const ink = '#2D3436';
  const faces = {
    like: `<path d="M35 50q5-7 10 0M55 50q5-7 10 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M41 58q9 9 18 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <g transform="translate(74 36) rotate(-12)"><rect x="0" y="10" width="16" height="16" rx="4" fill="#FFD7A8" stroke="${ink}" stroke-width="2.5"/><path d="M4 11V3q0-4 4-3 3 1 3 5v5" fill="#FFD7A8" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/></g>`,
    love: `<path d="M34 47c0-4 5-5 6-1 1-4 6-3 6 1 0 4-6 7-6 8-1-1-6-4-6-8zM54 47c0-4 5-5 6-1 1-4 6-3 6 1 0 4-6 7-6 8-1-1-6-4-6-8z" fill="#E8594A"/>
      <path d="M42 58q8 10 16 0z" fill="${ink}"/>
      <path d="M78 26c0-3 4-4 5-1 1-3 5-2 5 1 0 3-5 6-5 6s-5-3-5-6z" fill="#E8594A"/>`,
    haha: `<path d="M35 46l8 4-8 4M65 46l-8 4 8 4" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M39 57h22q-2 13-11 13t-11-13z" fill="${ink}"/><path d="M44 65q6 4 12 0" stroke="#E8594A" stroke-width="3" fill="none"/>
      <path d="M27 50q-4 6 0 9 4-3 0-9zM73 50q-4 6 0 9 4-3 0-9z" fill="#7CC4F5"/>`,
    cry: `<circle cx="40" cy="49" r="3.5" fill="${ink}"/><circle cx="60" cy="49" r="3.5" fill="${ink}"/>
      <path d="M37 54v14M63 54v14" stroke="#7CC4F5" stroke-width="5" stroke-linecap="round"/>
      <path d="M43 64q7-7 14 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    hungry: `<circle cx="40" cy="48" r="5" fill="#fff" stroke="${ink}" stroke-width="2.5"/><circle cx="41" cy="49" r="2.4" fill="${ink}"/>
      <circle cx="60" cy="48" r="5" fill="#fff" stroke="${ink}" stroke-width="2.5"/><circle cx="61" cy="49" r="2.4" fill="${ink}"/>
      <ellipse cx="50" cy="61" rx="7" ry="5" fill="${ink}"/><path d="M55 64q2 7 0 9-3-2 0-9z" fill="#7CC4F5"/>
      <text x="80" y="34" font-size="10" font-weight="900" fill="${s.color}" text-anchor="middle">咕嚕</text>`
  };
  return `<svg viewBox="0 0 100 120" role="img" aria-label="貼圖：${s.label}" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="50" cy="94" rx="34" ry="4" fill="rgba(0,0,0,.12)"/>
    <path d="M50 10c6 0 9 3 12 8l27 47c5 10-1 23-14 23H25c-13 0-19-13-14-23l27-47c3-5 6-8 12-8z" fill="#fff" stroke="${ink}" stroke-width="3"/>
    <rect x="35" y="70" width="30" height="18" rx="3" fill="#2F4A3A"/>
    <circle cx="31" cy="60" r="5" fill="#FFB3B3" opacity=".8"/><circle cx="69" cy="60" r="5" fill="#FFB3B3" opacity=".8"/>
    ${faces[s.id]}
    <rect x="18" y="99" width="64" height="19" rx="9.5" fill="${s.color}"/>
    <text x="50" y="113" font-size="12" font-weight="900" fill="#fff" text-anchor="middle">${s.label}</text>
  </svg>`;
}

/* ---------- 交流廳狀態 ---------- */
const lounge = {
  msgs: [], ids: new Set(), epoch: 0,
  mode: 'local',        // claude / mqtt / local
  status: 'connecting', // connecting / live / readonly / local
  online: 0, canClear: false, draft: '', lastSend: 0, unread: 0,
  transport: null, bc: null
};
const LOUNGE_CID = (() => {
  let id = '';
  try { id = localStorage.getItem('savebite_lounge_cid') || ''; } catch (e) { /* 忽略 */ }
  if (!id) { id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); try { localStorage.setItem('savebite_lounge_cid', id); } catch (e) { /* 忽略 */ } }
  return id;
})();

function loungeChars(s) { return Array.from(String(s || '')); }
/* 驗證別人送來的訊息（網路上的資料都不可信） */
function loungeClean(m) {
  if (!m || typeof m !== 'object') return null;
  const id = String(m.id || '').slice(0, 40);
  const ts = Number(m.ts);
  if (!id || !isFinite(ts)) return null;
  const name = loungeChars(String(m.name || '').replace(/[\u0000-\u001f]/g, '').trim()).slice(0, 12).join('') || '同學';
  const out = { id, ts, role: m.role === 'vendor' ? 'vendor' : 'student', name, from: String(m.from || '').slice(0, 40) };
  if (m.sticker) {
    if (!STICKERS.some(s => s.id === m.sticker)) return null;
    out.sticker = m.sticker;
  } else {
    const t = loungeChars(String(m.text || '').replace(/[\u0000-\u001f]/g, '').trim());
    if (!t.length || t.length > LOUNGE.maxLen) return null;
    out.text = t.join('');
  }
  return out;
}
function loungeCacheSave() {
  try { localStorage.setItem('savebite_lounge_cache', JSON.stringify({ epoch: lounge.epoch, msgs: lounge.msgs.slice(-LOUNGE.keep) })); } catch (e) { /* 忽略 */ }
}
function loungeOnPage() { return /^#\/(student|vendor)\/lounge/.test(location.hash); }

/* 加入新訊息（去重、排序、只留最近 N 則），在交流廳頁就直接更新畫面 */
function loungeAdd(list, opts) {
  opts = opts || {};
  let added = 0, incoming = 0;
  (list || []).forEach(raw => {
    const m = loungeClean(raw);
    if (!m || lounge.ids.has(m.id) || m.ts < lounge.epoch) return;
    lounge.ids.add(m.id);
    lounge.msgs.push(m);
    added++;
    if (m.from !== LOUNGE_CID) incoming++;
  });
  if (!added) return 0;
  lounge.msgs.sort((a, b) => a.ts - b.ts);
  if (lounge.msgs.length > LOUNGE.keep) {
    lounge.msgs.splice(0, lounge.msgs.length - LOUNGE.keep).forEach(m => lounge.ids.delete(m.id));
  }
  loungeCacheSave();
  if (loungeOnPage()) loungeRenderLog();
  else if (incoming && opts.live) { lounge.unread += incoming; updateLoungeDot(); }
  if (!opts.fromStore && lounge.transport && lounge.transport.persist) lounge.transport.persist();
  return added;
}
/* 清空：epoch 之前的訊息全部不顯示 */
function loungeApplyEpoch(ep) {
  ep = Number(ep) || 0;
  if (ep <= lounge.epoch) return;
  lounge.epoch = ep;
  lounge.msgs = lounge.msgs.filter(m => m.ts >= ep);
  lounge.ids = new Set(lounge.msgs.map(m => m.id));
  loungeCacheSave();
  if (loungeOnPage()) loungeRenderLog();
}
function loungeSetStatus(st) {
  lounge.status = st;
  const el = document.getElementById('lounge-status');
  if (el) { el.className = 'lounge-status ' + st; el.textContent = loungeStatusText(); }
  const box = document.getElementById('lounge-input-box');
  if (box) box.classList.toggle('readonly', st === 'readonly');
}
function loungeStatusText() {
  const n = lounge.online > 1 ? `・${lounge.online} 人在線` : '';
  return {
    connecting: '🟡 連線中…',
    live: (lounge.mode === 'claude' ? '🟢 即時連線（Claude）' : '🟢 即時連線中') + n,
    readonly: '🟡 只能看紀錄：需受邀登入 Claude 才能發言',
    local: '⚪ 未連上即時通道，只同步這台裝置的分頁'
  }[lounge.status] || '';
}
function loungeSetOnline(n) {
  lounge.online = n;
  const el = document.getElementById('lounge-status');
  if (el) el.textContent = loungeStatusText();
}

/* ---------- 送出 ---------- */
function loungeMyName() {
  const s = DATA.session;
  if (!s) return '';
  if (s.role === 'student') return (me() || {}).name || '同學';
  if (s.role === 'vendor') return (restaurantOf(s.restaurantId) || {}).name || '店家';
  return '';
}
function loungeSend(payload) {
  const s = DATA.session;
  if (!s || (s.role !== 'student' && s.role !== 'vendor')) return false;
  if (lounge.status === 'readonly') { toast('這個連結只能看紀錄，需受邀登入 Claude 才能發言', 'warn'); return false; }
  if (Date.now() - lounge.lastSend < LOUNGE.cooldownMs) { toast('慢慢來，等一下再傳 🙂', 'warn'); return false; }
  const m = loungeClean(Object.assign({ id: uid('L'), ts: Date.now(), role: s.role, name: loungeMyName(), from: LOUNGE_CID }, payload));
  if (!m) { toast(`每則最多 ${LOUNGE.maxLen} 個字喔`, 'warn'); return false; }
  lounge.lastSend = Date.now();
  loungeAdd([m]);
  if (lounge.bc) { try { lounge.bc.postMessage({ type: 'chat', m }); } catch (e) { /* 忽略 */ } }
  if (lounge.transport) lounge.transport.send(m);
  return true;
}
function loungeClear() {
  const ep = Date.now();
  loungeApplyEpoch(ep);
  if (lounge.bc) { try { lounge.bc.postMessage({ type: 'clear', epoch: ep }); } catch (e) { /* 忽略 */ } }
  if (lounge.transport) lounge.transport.clear(ep);
  toast('交流廳已清空 🧹', 'success');
}

/* =====================================================================
 * 即時通道 A：Claude 線上版（room + db）
 * ===================================================================== */
async function loungeStartClaude() {
  const use = n => Promise.resolve().then(() => window.claude.use(n)).catch(() => null);
  const [room, db, user] = await Promise.all([use('room'), use('db'), use('user')]);
  if (!room && !db) return null;
  lounge.mode = 'claude';
  if (user) { try { lounge.canClear = !!(await user.canEdit()); } catch (e) { /* 忽略 */ } }
  const t = { send() {}, clear() {}, persist: null };

  if (db) {
    const ref = db.doc('lounge/log');
    ref.onSnapshot(snap => {
      if (!snap || !snap.exists) return;
      const d = snap.data() || {};
      loungeApplyEpoch(d.epoch);
      loungeAdd(Array.isArray(d.msgs) ? d.msgs : [], { fromStore: true });
    }, () => { /* 讀不到就算了，畫面照常 */ });
    // 只有擁有者 / 編輯者會把聊天紀錄存起來（一次只寫一筆、合併 1.5 秒內的變動）
    let timer = null, busy = false, again = false;
    const write = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try { await ref.set({ epoch: lounge.epoch, msgs: lounge.msgs.slice(-LOUNGE.keep) }); } catch (e) { /* 忽略 */ }
      busy = false;
      if (again) { again = false; write(); }
    };
    t.persist = () => { if (!lounge.canClear) return; clearTimeout(timer); timer = setTimeout(write, 1500); };
  }

  if (room) {
    const fit = list => { let out = list.slice(); while (out.length && JSON.stringify(out).length > 3600) out.shift(); return out; };
    let asked = false;
    room.on('chat', msg => loungeAdd([msg.data], { live: true }), () => {});
    room.on('hist', msg => { if (msg.sameTab) return; const d = msg.data || {}; loungeApplyEpoch(d.epoch); loungeAdd(Array.isArray(d.msgs) ? d.msgs : []); }, () => {});
    room.on('histreq', msg => {
      if (msg.sameTab || !lounge.msgs.length) return;
      if (Math.random() > 3 / Math.max(1, lounge.online)) return; // 人多時只派幾個人回覆
      setTimeout(() => room.emit('hist', { epoch: lounge.epoch, msgs: fit(lounge.msgs.slice(-25)) }).catch(() => {}), 200 + Math.random() * 1200);
    }, () => {});
    room.on('clear', msg => loungeApplyEpoch(msg.data && msg.data.epoch), () => {});
    room.onPeers(ch => loungeSetOnline(ch.peers.length), () => {});
    room.onConnection(ok => {
      loungeSetStatus(ok ? 'live' : 'connecting');
      if (ok && !asked) { asked = true; room.emit('histreq', {}).catch(() => {}); }
    }, () => loungeSetStatus(db ? 'readonly' : 'local'));
    t.send = m => room.emit('chat', m).catch(() => {});
    t.clear = ep => { room.emit('clear', { epoch: ep }).catch(() => {}); if (t.persist) t.persist(); };
  } else {
    loungeSetStatus('readonly');
  }
  return t;
}

/* =====================================================================
 * 即時通道 B：公開 MQTT（一般網址用，免金鑰）
 * ===================================================================== */
function loungeLoadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function loungeStartMqtt() {
  try { if (!window.mqtt) await loungeLoadScript(LOUNGE.mqttLib); } catch (e) { return null; }
  if (!window.mqtt || !window.mqtt.connect) return null;
  lounge.mode = 'mqtt';
  lounge.canClear = true; // 一般網址：登入店家端的人可以清空
  const T = LOUNGE.topicBase;
  const seen = new Map(); // 在線人數：60 秒內打過招呼的裝置
  let client = null, idx = 0, opened = false, failTimer = null;
  const pub = (topic, obj, retain) => { if (client && client.connected) client.publish(T + '/' + topic, JSON.stringify(obj), { qos: 0, retain: !!retain }); };
  const publishLog = () => pub('log', { epoch: lounge.epoch, msgs: lounge.msgs.slice(-50) }, true);

  const connect = () => {
    const url = LOUNGE.brokers[idx % LOUNGE.brokers.length];
    opened = false;
    try { client = window.mqtt.connect(url, { clientId: 'sb_' + LOUNGE_CID.slice(-8) + Math.random().toString(16).slice(2, 6), clean: true, keepalive: 30, connectTimeout: 8000, reconnectPeriod: 3000 }); }
    catch (e) { loungeSetStatus('local'); return; }
    clearTimeout(failTimer);
    // 8 秒連不上就換下一個公開通道
    failTimer = setTimeout(() => { if (!opened) { try { client.end(true); } catch (e) { /* 忽略 */ } idx++; if (idx < LOUNGE.brokers.length * 2) connect(); else loungeSetStatus('local'); } }, 9000);
    client.on('connect', () => {
      opened = true;
      loungeSetStatus('live');
      client.subscribe([T + '/chat', T + '/log', T + '/clear', T + '/hello', T + '/order', T + '/orders', T + '/ordclear', T + '/meals/+']);
      if (typeof syncOnConnect === 'function') syncOnConnect();
      pub('hello', { cid: LOUNGE_CID });
    });
    client.on('reconnect', () => loungeSetStatus('connecting'));
    client.on('offline', () => loungeSetStatus('connecting'));
    client.on('message', (topic, payload) => {
      let d = null;
      try { d = JSON.parse(String(payload)); } catch (e) { return; }
      if (!d || typeof d !== 'object') return;
      const k = topic.slice(T.length + 1);
      if (k === 'chat') loungeAdd([d], { live: true });
      else if (k === 'log') { loungeApplyEpoch(d.epoch); loungeAdd(Array.isArray(d.msgs) ? d.msgs : []); }
      else if (k === 'clear') loungeApplyEpoch(d.epoch);
      else if (typeof syncHandle === 'function' && /^(order|orders|ordclear|meals\/.+)$/.test(k)) syncHandle(k, d);
      else if (k === 'hello' && typeof d.cid === 'string') {
        seen.set(d.cid.slice(0, 40), Date.now());
        loungeSetOnline(Array.from(seen.values()).filter(t => Date.now() - t < 60000).length);
      }
    });
  };
  connect();
  lounge.pub = pub; // 給訂單同步用
  setInterval(() => pub('hello', { cid: LOUNGE_CID }), 25000);
  return {
    send(m) { pub('chat', m); publishLog(); },
    clear(ep) { pub('clear', { epoch: ep }); publishLog(); },
    persist: null
  };
}

/* ---------- 啟動交流廳連線 ---------- */
async function loungeBoot() {
  // 先讀本機快取，讓重新整理後還看得到剛剛的對話
  try {
    const c = JSON.parse(localStorage.getItem('savebite_lounge_cache') || 'null');
    if (c) { lounge.epoch = Number(c.epoch) || 0; loungeAdd(c.msgs || [], { fromStore: true }); }
  } catch (e) { /* 忽略 */ }
  // 同一台瀏覽器的分頁互通
  try {
    lounge.bc = new BroadcastChannel('savebite_lounge');
    lounge.bc.onmessage = e => { const d = e.data || {}; if (d.type === 'chat') loungeAdd([d.m], { live: true }); if (d.type === 'clear') loungeApplyEpoch(d.epoch); };
  } catch (e) { lounge.bc = null; }

  syncInit();
  const inClaude = !!(window.claude && typeof window.claude.use === 'function');
  lounge.transport = inClaude ? await loungeStartClaude() : await loungeStartMqtt();
  if (!lounge.transport) { lounge.mode = 'local'; loungeSetStatus('local'); }
  if (loungeOnPage()) render();
}

/* =====================================================================
 * 交流廳頁面
 * ===================================================================== */
function loungeMsgHtml(m) {
  const mine = m.from === LOUNGE_CID;
  const who = m.role === 'vendor' ? '<span class="lrole v">🍳 店家</span>' : '<span class="lrole s">🎓</span>';
  const body = m.sticker ? `<div class="lsticker">${stickerSvg(m.sticker)}</div>` : `<div class="lbubble">${esc(m.text)}</div>`;
  return `<div class="lmsg ${mine ? 'mine' : ''} ${m.role}"><div class="lmeta">${who}<b>${esc(m.name)}</b><span>${hhmm(m.ts)}</span></div>${body}</div>`;
}
function loungeRenderLog() {
  const log = document.getElementById('lounge-log');
  if (!log) return;
  const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
  log.innerHTML = lounge.msgs.length ? lounge.msgs.map(loungeMsgHtml).join('')
    : '<div class="empty lounge-empty"><span class="e">👋</span>還沒有人發言<br>打個招呼或丟個貼圖吧！</div>';
  if (nearBottom || log.dataset.first !== '1') { log.scrollTop = log.scrollHeight; log.dataset.first = '1'; }
}
function loungePageContent(role) {
  return `<div class="lounge-wrap ${role}">
    <div class="lounge-head">
      <div><h2>💬 交流廳</h2><div class="tiny muted">學生和店家都能發言・每則最多 ${LOUNGE.maxLen} 個字</div></div>
      <div class="lounge-tools">
        ${role === 'vendor' ? '<button class="btn ghost sm" data-action="lounge-qr">📱 進場 QR</button>' : ''}
        ${role === 'vendor' && lounge.canClear ? '<button class="btn ghost sm" data-action="lounge-clear">🧹 清空</button>' : ''}
      </div>
    </div>
    <div id="lounge-status" class="lounge-status ${lounge.status}">${loungeStatusText()}</div>
    <div id="lounge-log" class="lounge-log" aria-live="polite"></div>
    <div id="lounge-input-box" class="lounge-input-box ${lounge.status === 'readonly' ? 'readonly' : ''}">
      <div class="sticker-tray" role="group" aria-label="貼圖">
        ${STICKERS.map(s => `<button type="button" class="sticker-btn" data-action="lounge-sticker" data-id="${s.id}" aria-label="傳送貼圖：${s.label}">${stickerSvg(s.id)}</button>`).join('')}
      </div>
      <form id="lounge-form" class="lounge-form" autocomplete="off">
        <input id="lounge-input" type="text" enterkeyhint="send" placeholder="說點什麼（最多 ${LOUNGE.maxLen} 字）" aria-label="輸入訊息" value="${esc(lounge.draft)}">
        <span id="lounge-count" class="lounge-count">${loungeChars(lounge.draft).length}/${LOUNGE.maxLen}</span>
        <button class="btn" type="submit">送出</button>
      </form>
    </div>
  </div>`;
}
function loungeAfter() {
  lounge.unread = 0;
  updateLoungeDot();
  const shell = document.querySelector('.student-shell, .desk-shell');
  if (shell) shell.classList.add('lounge-on');
  loungeRenderLog();
}
function pageStudentLounge() { pageAfter = loungeAfter; return studentLayout(loungePageContent('student'), 'lounge'); }
function pageVendorLounge() { pageAfter = loungeAfter; return deskLayout('vendor', loungePageContent('vendor'), 'lounge'); }

/* 導覽列上的未讀小紅點 */
function updateLoungeDot() {
  const n = lounge.unread;
  document.querySelectorAll('.lounge-dot').forEach(d => { d.textContent = n > 9 ? '9+' : n; d.classList.toggle('hidden', !n); });
}

/* 輸入框：最多 10 個字（中文輸入法選字時先不截斷） */
function loungeTrimInput(inp) {
  const ch = loungeChars(inp.value);
  if (ch.length > LOUNGE.maxLen) inp.value = ch.slice(0, LOUNGE.maxLen).join('');
  lounge.draft = inp.value;
  const c = document.getElementById('lounge-count');
  if (c) { const n = loungeChars(inp.value).length; c.textContent = `${n}/${LOUNGE.maxLen}`; c.classList.toggle('full', n >= LOUNGE.maxLen); }
}
document.addEventListener('input', e => { if (e.target.id === 'lounge-input' && !e.isComposing) loungeTrimInput(e.target); });
document.addEventListener('compositionend', e => { if (e.target.id === 'lounge-input') loungeTrimInput(e.target); });
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'lounge-form') {
    e.preventDefault();
    const inp = document.getElementById('lounge-input');
    loungeTrimInput(inp);
    const text = inp.value.trim();
    if (!text) return;
    if (loungeSend({ text })) { inp.value = ''; loungeTrimInput(inp); inp.focus(); }
  }
  if (f.id === 'nick-form') {
    e.preventDefault();
    const err = joinAsGuest(document.getElementById('nick-input').value);
    if (err) document.getElementById('nick-err').textContent = err;
  }
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'lounge-sticker') loungeSend({ sticker: el.dataset.id });
  if (a === 'lounge-qr') openJoinQR();
  if (a === 'lounge-clear') {
    confirmBox('🧹 清空交流廳', '所有人的畫面上都會清掉目前的訊息，確定嗎？', '清空', loungeClear, true);
  }
});

/* =====================================================================
 * 暱稱快速加入（免帳密）
 * ===================================================================== */
function nickJoinHtml() {
  return `<form id="nick-form" class="nick-join">
      <div class="nick-title">⚡ 輸入暱稱加入</div>
      <p class="tiny muted" style="margin:2px 0 8px">不用帳號密碼，馬上逛惜食餐點、到交流廳聊天</p>
      <div class="nick-row"><input id="nick-input" type="text" maxlength="12" placeholder="例如：愛吃飯的小美" aria-label="暱稱" autocomplete="nickname" enterkeyhint="go" required><button class="btn" type="submit">加入</button></div>
      <div class="error-text" id="nick-err"></div>
    </form>`;
}
function openNickJoin() {
  openLogin('student');
  setTimeout(() => { const i = document.getElementById('nick-input'); if (i) i.focus(); }, 80);
}
function joinAsGuest(raw) {
  const nick = loungeChars(String(raw || '').replace(/[\u0000-\u001f<>]/g, '').trim()).slice(0, 12).join('');
  if (!nick) return '一定要輸入暱稱才能加入喔 🙂';
  let st = DATA.students.find(s => s.isGuest && s.name === nick);
  if (!st) {
    st = {
      id: 'G' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), account: 'guest', name: nick, isGuest: true,
      department: '訪客', grade: 1, points: 100, totalPointsEarned: 100, level: 1, streakDays: 0, badges: ['初心惜食者'],
      favoriteRestaurants: [], preferences: { vegetarian: false, budget: 80, spicy: false, allergens: [] },
      lastSaveDate: null, invites: 0, donations: 0, groupsDone: 0, notifyFavorites: true, ecoDates: []
    };
    DATA.students.push(st);
  }
  DATA.session = { role: 'student', userId: st.id, guest: true };
  ui.chatOpen = false;
  saveState();
  closeModal();
  toast(`歡迎 ${esc(nick)}！送你 100 點見面禮 🎁`, 'success');
  location.hash = '#/student/home';
  return '';
}

/* =====================================================================
 * QR Code 進場
 * ===================================================================== */
function joinUrl() {
  let saved = '';
  try { saved = localStorage.getItem('savebite_join_url') || ''; } catch (e) { /* 忽略 */ }
  if (/^https:\/\//.test(saved)) return saved;
  if (window.claude && typeof window.claude.use === 'function') return LOUNGE.artifactUrl + '#join';
  if (/^https?:$/.test(location.protocol)) return location.origin + location.pathname + '#join';
  return '';
}
function joinStripHtml() {
  return `<div class="join-strip"><button class="btn join-btn" data-action="lounge-qr">📱 掃碼加入</button><span class="small muted">報告現場：同學用手機掃 QR Code，輸入暱稱就能進來逛、到交流廳聊天</span></div>`;
}
function openJoinQR() {
  const url = joinUrl();
  openModal(`<div class="modal-head"><h3>📱 掃碼加入北大惜食平台</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div class="join-qr-box">${url ? `<div class="qr join-qr" data-qr="${esc(url)}" data-size="260"></div>` : '<div class="join-qr-missing">這個檔案是在電腦上直接打開的，手機連不到。<br>請先把網站放到網路上（例如 GitHub Pages），或在下方貼上網址。</div>'}</div>
    <ol class="join-steps"><li>手機相機掃上面的 QR Code</li><li>按「學生」→ 輸入暱稱 →「加入」</li><li>逛餐點、到「💬 交流廳」一起聊</li></ol>
    <details class="join-url"><summary class="small muted">網址：${url ? esc(url) : '尚未設定'}（點這裡修改）</summary>
      <form id="join-url-form" class="nick-row" style="margin-top:8px"><input id="join-url-input" type="url" placeholder="https://…" value="${esc(url)}"><button class="btn sm" type="submit">更新</button></form>
      <p class="tiny muted">放到其他網址時貼上新網址；清空再按更新可回到自動偵測。</p></details>`, { wide: true, noFocus: true });
  document.getElementById('join-url-form').onsubmit = ev => {
    ev.preventDefault();
    const v = document.getElementById('join-url-input').value.trim();
    try { if (/^https:\/\//.test(v)) localStorage.setItem('savebite_join_url', v); else localStorage.removeItem('savebite_join_url'); } catch (e) { /* 忽略 */ }
    openJoinQR();
  };
}

/* ---------- 啟動 ---------- */
window.addEventListener('load', () => {
  if (LOUNGE_JOIN_INTENT && !(DATA.session && DATA.session.role === 'student')) setTimeout(openNickJoin, 150);
  loungeBoot();
});

/* =====================================================================
 * 訂單／餐點即時同步（走跟交流廳同一條公開即時通道）
 * ---------------------------------------------------------------------
 *   學生下單 → 廣播訂單 → 餐廳端即時收到（提示音＋通知）→ 校方端統計跟著更新
 *   餐廳核銷、學生取消、評價 → 廣播訂單狀態
 *   餐廳改庫存／價格／上下架 → 廣播餐點清單（學生端跟著更新）
 *   晚進來的人：從保留的「今日即時訂單」紀錄補齊
 * 只在一般網址（GitHub Pages 等）有效；Claude 線上版與直接開檔案時，訂單只存在自己的裝置。
 * ===================================================================== */
const SYNC = { ready: false, known: new Set(), sigs: new Map(), epoch: 0, mealSig: {}, mealTs: {}, logTimer: null, mealTimer: null, renderTimer: null, applying: false };
const ORDER_STATUS = ['待取餐', '已取餐', '已取消', '逾時未取'];
const PAY_METHODS = ['學生證餘額', '行動支付', '現場付款'];
const MEAL_FIELDS = ['id', 'restaurantId', 'name', 'category', 'originalPrice', 'savePrice', 'discount', 'stockTotal', 'stockLeft', 'isSaveItem', 'calories', 'tags', 'allergens', 'emoji', 'carbSavedKg', 'costPrice', 'avgDailySold', 'sellThrough'];

function syncLsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function syncLsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 忽略 */ } }
function orderSig(o) { return [o.status, o.rating, o.comment, o.relisted ? 1 : 0, o.pickedUpAt, o.reply ? o.reply.text + o.reply.by : ''].join('|'); }
function syncOnline() { return !!lounge.pub; }

function syncInit() {
  SYNC.epoch = Number(syncLsGet('savebite_orders_epoch', 0)) || 0;
  SYNC.mealTs = syncLsGet('savebite_meals_ts', {}) || {};
  DATA.orders.forEach(o => { SYNC.known.add(o.id); if (o.live) SYNC.sigs.set(o.id, orderSig(o)); });
  SYNC.ready = true;
}

/* app.js 每次 saveState() 前會呼叫：找出「這台剛產生／剛改過」的訂單並廣播 */
function syncBeforeSave() {
  if (!SYNC.ready || SYNC.applying) return;
  const now = Date.now();
  const changed = [];
  DATA.orders.forEach(o => {
    if (!SYNC.known.has(o.id)) {
      SYNC.known.add(o.id);
      // 剛在這台建立（5 分鐘內）的訂單 → 標記為即時訂單；示範資料的歷史訂單不算
      const t = new Date(o.createdAt).getTime();
      if (!o.live && now - t < 5 * 60000 && now - t > -60000) { o.live = true; o.ts = now; }
    }
    if (!o.live) return;
    const sig = orderSig(o);
    if (SYNC.sigs.get(o.id) !== sig) { SYNC.sigs.set(o.id, sig); o.rev = now; changed.push(o); }
  });
  if (syncOnline()) {
    changed.forEach(o => lounge.pub('order', packOrder(o)));
    if (changed.length) syncScheduleLog(800);
    syncScheduleMeals();
  }
}
function packOrder(o) {
  const st = studentOf(o.studentId) || {};
  return Object.assign({}, o, { studentName: st.name || '同學', studentDept: st.department || '訪客' });
}
function syncScheduleLog(delay) {
  clearTimeout(SYNC.logTimer);
  SYNC.logTimer = setTimeout(syncPublishLog, delay);
}
function syncLiveOrders() { return DATA.orders.filter(o => o.live && (o.ts || 0) >= SYNC.epoch); }
function syncPublishLog() {
  if (!syncOnline()) return;
  lounge.pub('orders', { epoch: SYNC.epoch, orders: syncLiveOrders().slice(-150).map(packOrder) }, true);
}
/* 餐廳端：餐點有變就廣播（學生端照著更新庫存、價格、上下架） */
function syncScheduleMeals() {
  const s = DATA.session;
  if (!s || s.role !== 'vendor') return;
  clearTimeout(SYNC.mealTimer);
  SYNC.mealTimer = setTimeout(() => {
    const rid = DATA.session && DATA.session.restaurantId;
    if (!rid || !syncOnline()) return;
    const meals = DATA.meals.filter(m => m.restaurantId === rid).map(m => { const x = {}; MEAL_FIELDS.forEach(k => { x[k] = m[k]; }); return x; });
    const sig = JSON.stringify(meals);
    if (SYNC.mealSig[rid] === sig) return;
    SYNC.mealSig[rid] = sig;
    const ts = Date.now();
    SYNC.mealTs[rid] = ts; syncLsSet('savebite_meals_ts', SYNC.mealTs);
    lounge.pub('meals/' + rid, { rid, ts, from: LOUNGE_CID, meals }, true);
  }, 700);
}
function syncOnConnect() {
  // 連上後把自己知道的即時訂單補進紀錄（若別人還沒有）
  setTimeout(() => { if (syncLiveOrders().length) syncPublishLog(); syncScheduleMeals(); }, 2500 + Math.random() * 2000);
}

/* ---------- 收到別人的資料 ---------- */
function syncText(v, max) { return loungeChars(String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '')).slice(0, max).join(''); }
function syncEnsureStudent(id, name, dept) {
  let st = studentOf(id);
  if (!st) {
    st = { id, account: 'guest', name: name || '同學', isGuest: true, remote: true, department: dept || '訪客', grade: 1, points: 0, totalPointsEarned: 0, level: 1, streakDays: 0, badges: [],
      favoriteRestaurants: [], preferences: { vegetarian: false, budget: 80, spicy: false, allergens: [] }, lastSaveDate: null, invites: 0, donations: 0, groupsDone: 0, notifyFavorites: true, ecoDates: [] };
    DATA.students.push(st);
  } else if (st.remote && name) st.name = name;
  return st;
}
function syncCleanOrder(d) {
  if (!d || typeof d !== 'object') return null;
  const id = syncText(d.id, 40), sid = syncText(d.studentId, 40);
  const meal = mealOf(String(d.mealId || ''));
  if (!/^O[0-9a-z]+$/i.test(id) || !sid || !meal || !restaurantOf(meal.restaurantId)) return null;
  const qty = Math.max(1, Math.min(20, parseInt(d.quantity, 10) || 1));
  const num = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
  const created = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(d.createdAt) ? d.createdAt : localISO(new Date());
  return {
    id, studentId: sid, restaurantId: meal.restaurantId, mealId: meal.id, mealName: meal.name, mealEmoji: meal.emoji,
    quantity: qty, isSave: !!d.isSave, paidPrice: num(d.paidPrice, 100000), savedMoney: num(d.savedMoney, 100000),
    pointsEarned: num(d.pointsEarned, 100000), pointsUsed: num(d.pointsUsed, 100000), carbSavedKg: num(d.carbSavedKg, 1000),
    status: ORDER_STATUS.includes(d.status) ? d.status : '待取餐', pickupCode: /^[A-Z0-9]{4}$/.test(d.pickupCode) ? d.pickupCode : 'XXXX',
    createdAt: created, pickedUpAt: d.pickedUpAt && /^\d{4}-\d{2}-\d{2}T/.test(d.pickedUpAt) ? String(d.pickedUpAt).slice(0, 19) : null,
    pickupDeadline: num(d.pickupDeadline, 1e14) || Date.now() + 1800000, paymentMethod: PAY_METHODS.includes(d.paymentMethod) ? d.paymentMethod : '行動支付',
    rating: d.rating ? Math.max(1, Math.min(5, parseInt(d.rating, 10) || 5)) : null, comment: syncText(d.comment, 100), relisted: !!d.relisted,
    reply: d.reply && typeof d.reply === 'object' && d.reply.text ? { text: syncText(d.reply.text, 140), by: d.reply.by === 'ai' ? 'ai' : 'manual', at: num(d.reply.at, 1e14) } : null,
    live: true, ts: num(d.ts, 1e14) || Date.now(), rev: num(d.rev, 1e14)
  };
}
function syncReceiveOrder(d, fromLog) {
  const o = syncCleanOrder(d);
  if (!o || o.ts < SYNC.epoch) return false;
  syncEnsureStudent(o.studentId, syncText(d.studentName, 12), syncText(d.studentDept, 12));
  const local = DATA.orders.find(x => x.id === o.id);
  const s = DATA.session;
  if (!local) {
    DATA.orders.push(o);
    SYNC.known.add(o.id); SYNC.sigs.set(o.id, orderSig(o));
    // 扣庫存（若店家廣播的餐點清單比這筆訂單新，代表已經扣過了）
    if (o.status !== '已取消' && o.ts > (SYNC.mealTs[o.restaurantId] || 0)) { const m = mealOf(o.mealId); if (m) m.stockLeft = Math.max(0, m.stockLeft - o.quantity); }
    if (o.status === '待取餐') {
      notify('vendor:' + o.restaurantId, '新訂單', '🛎️', `新訂單 ${o.pickupCode}：${o.mealName} × ${o.quantity}（${(studentOf(o.studentId) || {}).name || '同學'}）`);
      if (!fromLog && s && s.role === 'vendor' && s.restaurantId === o.restaurantId) { beep(); toast(`🛎️ 新訂單 ${o.pickupCode}：${esc(o.mealName)} × ${o.quantity}`, 'warn'); }
    }
    return true;
  }
  if (!local.live || (o.rev || 0) <= (local.rev || 0)) return false;
  const before = local.status;
  const hadReply = local.reply && local.reply.text;
  ['status', 'pickedUpAt', 'rating', 'comment', 'relisted', 'rev', 'pointsEarned', 'reply'].forEach(k => { local[k] = o[k]; });
  if (!hadReply && local.reply && s && s.role === 'student' && s.userId === local.studentId) {
    notify(local.studentId, '店家回覆', '💬', `店家回覆了你對「${local.mealName}」的評論：${local.reply.text}`);
    toast('💬 店家回覆了你的評論', 'success');
  }
  if (before !== '已取消' && local.status === '已取消') {
    const m = mealOf(local.mealId); if (m) m.stockLeft += local.quantity;
    notify('vendor:' + local.restaurantId, '訂單取消', '↩️', `訂單 ${local.pickupCode}（${local.mealName}）已被取消`);
  }
  if (before === '待取餐' && local.status === '已取餐' && s && s.role === 'student' && s.userId === local.studentId) {
    notify(local.studentId, '取餐完成', '✅', `「${local.mealName}」已取餐，記得給個評價可得 +5 點！`);
    toast(`✅ 店家已核銷：${esc(local.mealName)}`, 'success');
  }
  SYNC.sigs.set(local.id, orderSig(local));
  return true;
}
function syncApplyOrderEpoch(ep) {
  ep = Number(ep) || 0;
  if (ep <= SYNC.epoch) return false;
  SYNC.epoch = ep; syncLsSet('savebite_orders_epoch', ep);
  const before = DATA.orders.length;
  DATA.orders = DATA.orders.filter(o => !(o.live && (o.ts || 0) < ep));
  return DATA.orders.length !== before;
}
function syncApplyMeals(d) {
  const rid = syncText(d.rid, 20);
  if (!restaurantOf(rid) || !Array.isArray(d.meals) || d.from === LOUNGE_CID) return false;
  const ts = Number(d.ts) || 0;
  if (ts <= (SYNC.mealTs[rid] || 0)) return false;
  const s = DATA.session;
  if (s && s.role === 'vendor' && s.restaurantId === rid && ts < Date.now() - 5000) return false; // 店家自己的裝置以本機為準
  SYNC.mealTs[rid] = ts; syncLsSet('savebite_meals_ts', SYNC.mealTs);
  const ids = [];
  d.meals.slice(0, 60).forEach(x => {
    if (!x || typeof x !== 'object') return;
    const id = syncText(x.id, 20);
    if (!/^M[0-9a-z]+$/i.test(id)) return;
    ids.push(id);
    let m = mealOf(id);
    if (!m) { m = { id, restaurantId: rid, deadlineAt: null, availableUntil: '' }; DATA.meals.push(m); }
    const n = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
    Object.assign(m, {
      restaurantId: rid, name: syncText(x.name, 30) || m.name || '餐點', category: syncText(x.category, 12), emoji: syncText(x.emoji, 4) || '🍱',
      originalPrice: n(x.originalPrice, 10000), savePrice: n(x.savePrice, 10000), discount: Math.min(1, n(x.discount, 1)) || 1,
      stockTotal: n(x.stockTotal, 9999), stockLeft: n(x.stockLeft, 9999), isSaveItem: !!x.isSaveItem, calories: n(x.calories, 9999),
      tags: Array.isArray(x.tags) ? x.tags.slice(0, 8).map(t => syncText(t, 8)) : [], allergens: Array.isArray(x.allergens) ? x.allergens.slice(0, 8).map(t => syncText(t, 8)) : [],
      carbSavedKg: n(x.carbSavedKg, 100), costPrice: n(x.costPrice, 10000), avgDailySold: n(x.avgDailySold, 9999), sellThrough: Math.min(1, n(x.sellThrough, 1))
    });
    if (!m.isSaveItem) { m.deadlineAt = null; m.availableUntil = ''; }
  });
  DATA.meals = DATA.meals.filter(m => m.restaurantId !== rid || ids.includes(m.id));
  DATA.cart = DATA.cart.filter(c => mealOf(c.mealId));
  refreshDemoDeadlines();
  return true;
}
function syncHandle(k, d) {
  if (!SYNC.ready) return;
  let changed = false;
  SYNC.applying = true;
  try {
    if (k === 'order') changed = syncReceiveOrder(d, false);
    else if (k === 'ordclear') changed = syncApplyOrderEpoch(d.epoch);
    else if (k === 'orders') {
      changed = syncApplyOrderEpoch(d.epoch);
      const list = Array.isArray(d.orders) ? d.orders : [];
      list.forEach(x => { if (syncReceiveOrder(x, true)) changed = true; });
      // 紀錄裡少了我知道的訂單 → 過一下補發一次完整紀錄
      const inLog = new Set(list.map(x => x && x.id));
      if (syncLiveOrders().some(o => !inLog.has(o.id))) syncScheduleLog(1500 + Math.random() * 2500);
    } else if (k.startsWith('meals/')) changed = syncApplyMeals(d);
  } finally { SYNC.applying = false; }
  if (changed && typeof autoReplyReviews === 'function') autoReplyReviews(); // 餐廳端：AI 自動回覆新評論
  if (changed) { saveState(); syncScheduleRender(); }
}
/* 收到資料後重畫（交流廳頁、正在打字時不重畫） */
function syncScheduleRender() {
  clearTimeout(SYNC.renderTimer);
  SYNC.renderTimer = setTimeout(() => {
    updateBell();
    if (loungeOnPage()) return;
    const a = document.activeElement;
    if (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { syncScheduleRender(); return; }
    if (location.hash.startsWith('#/') && location.hash !== '#/') render();
  }, 500);
}

/* ---------- 餐廳端「訂單與核銷」頁上方：即時狀態＋清空即時訂單 ---------- */
function liveOrdersBarHtml() {
  const n = syncLiveOrders().filter(o => o.restaurantId === myRestaurantId()).length;
  return `<div class="row" style="gap:8px;flex-wrap:wrap"><span class="lounge-status ${syncOnline() && lounge.status === 'live' ? 'live' : 'local'}">${syncOnline() && lounge.status === 'live' ? '🟢 即時接單中' : '⚪ 未連上即時通道（只看得到這台的訂單）'}・今日即時訂單 ${n} 筆</span>
    <button class="btn ghost sm" data-action="orders-clear">🧹 清空即時訂單</button></div>`;
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action="orders-clear"]');
  if (!el) return;
  confirmBox('🧹 清空即時訂單', '會清掉所有裝置上「現場下的訂單」（示範用的歷史資料不受影響），報告前測試完可以用，確定嗎？', '清空', () => {
    const ep = Date.now();
    syncApplyOrderEpoch(ep);
    if (syncOnline()) { lounge.pub('ordclear', { epoch: ep }); lounge.pub('orders', { epoch: ep, orders: [] }, true); }
    saveState(); render(); toast('即時訂單已清空 🧹', 'success');
  }, true);
});
