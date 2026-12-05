/* =====================================================================
 * 北大惜食平台 NTPU SaveBite － app.js（路由、狀態、畫面）
 * ---------------------------------------------------------------------
 * 結構：
 *   A. 狀態保存（localStorage）
 *   B. 共用小工具（格式化、toast、彩帶、彈窗、數字跳動、圖表、QR Code）
 *   C. 統計計算（學生、店家、校方）
 *   D. 遊戲化（積分、等級、徽章、任務、排行榜）
 *   E. 訂單流程（購物車、結帳、取餐核銷、逾時、預約、揪團、捐餐）
 *   F. 路由與版型（首頁、學生端、店家端、校方端）
 *   G. 各頁面
 *   H. 啟動
 * 所有餐廳都從 DATA.restaurants 動態產生，畫面程式沒有寫死任何餐廳名稱。
 * ===================================================================== */

/* =====================================================================
 * A. 狀態保存
 * ===================================================================== */
let storageOK = true;
/* 從 localStorage 載入存檔，覆蓋 DATA（沒有存檔就用 data.js 的初始資料） */
function loadState() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    if (raw) {
      const saved = JSON.parse(raw);
      Object.keys(DATA).forEach(k => { if (!(k in saved)) saved[k] = DATA[k]; });
      Object.assign(DATA, saved);
    }
  } catch (e) { storageOK = false; console.warn('無法讀取 localStorage，改用暫存模式', e); }
}
/* 把 DATA 存回 localStorage（每次資料變動都要呼叫） */
function saveState() {
  if (typeof syncBeforeSave === 'function') syncBeforeSave(); // 訂單／餐點即時同步（lounge.js）
  try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(DATA)); }
  catch (e) { storageOK = false; console.warn('無法寫入 localStorage', e); }
}
/* 重設示範資料：清掉存檔並重建 */
function resetDemoData() {
  const settings = DATA.settings;
  try { localStorage.removeItem(CONFIG.storageKey); } catch (e) { /* 忽略 */ }
  const fresh = buildDemoData();
  Object.keys(DATA).forEach(k => delete DATA[k]);
  Object.assign(DATA, fresh);
  DATA.settings = settings || DATA.settings;
  refreshDemoDeadlines();
  saveState();
  closeModal();
  location.hash = '#/';
  render();
  toast('已重設為初始示範資料 🔄', 'success');
}

/* =====================================================================
 * B. 共用小工具
 * ===================================================================== */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
/* 跳脫 HTML，避免使用者輸入的文字被當成程式碼 */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function num(n) { return Number(n || 0).toLocaleString('zh-TW'); }
function money(n) { return 'NT$ ' + num(Math.round(n || 0)); }
function discountText(d) {
  if (d >= 1) return '原價';
  const v = Math.round(d * 100);
  return (v % 10 === 0 ? v / 10 : (v / 10).toFixed(1).replace('.', '').replace(/0$/, '')) + ' 折';
}
function todayStr() { return ymd(new Date()); }
function daysAgoStr(n) { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); }
function hhmm(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function fmtTime(iso) { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function minutesUntil(ts) { return ts ? Math.round((ts - Date.now()) / 60000) : null; }
function timeAgo(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return '剛剛';
  if (m < 60) return m + ' 分鐘前';
  if (m < 1440) return Math.round(m / 60) + ' 小時前';
  return Math.round(m / 1440) + ' 天前';
}
function uid(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function restaurantOf(id) { return DATA.restaurants.find(r => r.id === id); }
function mealOf(id) { return DATA.meals.find(m => m.id === id); }
function studentOf(id) { return DATA.students.find(s => s.id === id); }
function me() { return DATA.session && DATA.session.role === 'student' ? studentOf(DATA.session.userId) : null; }
function myRestaurantId() { return DATA.session && DATA.session.role === 'vendor' ? DATA.session.restaurantId : null; }
function isLive(m) { return m.isSaveItem && m.stockLeft > 0 && (!m.deadlineAt || m.deadlineAt > Date.now()); }

/* 今天的情境（天氣、活動）：示範用，以日期決定，每天固定 */
function todayContext(date) {
  date = date || new Date();
  const seed = Number(ymd(date).replace(/-/g, ''));
  const r = seededRandom(seed * 7)();
  const weather = r < 0.35 ? '雨' : (r < 0.6 ? '陰' : '晴');
  const inFinals = DATA.campaigns.some(c => c.id === 'C01' && ymd(date) >= c.start && ymd(date) <= c.end);
  const event = inFinals ? '期末考週' : (date.getDay() === 5 ? '連假前' : '');
  return { weather, event };
}

/* 營業狀態：示範模式一律營業中 */
function isOpenNow(r) {
  if (CONFIG.demoMode) return true;
  const [a, b] = r.openHours.split('-');
  const now = hhmm(Date.now());
  return now >= a && now <= b;
}

/* 示範模式：惜食截止時間依目前時間往後推算，過期的自動重新開放 */
function refreshDemoDeadlines() {
  const now = Date.now();
  let i = 0;
  DATA.meals.forEach(m => {
    if (!m.isSaveItem) { m.deadlineAt = null; m.availableUntil = ''; return; }
    if (!m.deadlineAt || m.deadlineAt < now) {
      if (!CONFIG.demoMode) return;
      const mins = (i % 3 === 0) ? 14 + (i * 7) % 16 : 40 + (i * 23) % 110; // 約 1/3 品項 30 分鐘內截止
      m.deadlineAt = Math.ceil((now + mins * 60000) / 60000) * 60000;
    }
    m.availableUntil = hhmm(m.deadlineAt);
    i++;
  });
}

/* ---------- Toast 提示訊息 ---------- */
function toast(msg, type) {
  const el = document.createElement('div');
  el.className = 'toast ' + (type || '');
  el.innerHTML = msg;
  $('#toast-root').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 2800);
}

/* ---------- 彩帶動畫 ---------- */
function confetti(count) {
  const root = $('#confetti-root');
  const colors = ['#3BAA6E', '#FF9F43', '#FFC93C', '#4A90E2', '#E8594A', '#7B61FF'];
  for (let i = 0; i < (count || 90); i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
    c.style.animationDelay = (Math.random() * 0.4) + 's';
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    root.appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}

/* ---------- 彈窗 ---------- */
function openModal(html, opts) {
  opts = opts || {};
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-close-backdrop><div class="modal ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  const first = $('#modal-root input:not([type=hidden]), #modal-root button.btn');
  if (first && !opts.noFocus) setTimeout(() => first.focus(), 50);
  afterRender($('#modal-root'));
}
function closeModal() { $('#modal-root').innerHTML = ''; }
/* 頁內確認框（取代 confirm()，避免被瀏覽器擋掉） */
function confirmBox(title, text, okText, onOk, danger) {
  openModal(`<div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <p>${text}</p><div class="row" style="justify-content:flex-end;margin-top:14px">
    <button class="btn ghost" data-action="close-modal">取消</button><button class="btn ${danger ? 'red' : ''}" id="confirm-ok">${okText}</button></div>`);
  $('#confirm-ok').onclick = () => { closeModal(); onOk(); };
}

/* ---------- 數字跳動動畫 ---------- */
function animateCounts(root) {
  $$('[data-count]', root).forEach(el => {
    const target = parseFloat(el.dataset.count);
    const dec = parseInt(el.dataset.dec || '0', 10);
    const prefix = el.dataset.prefix || '';
    const dur = 1100, t0 = performance.now();
    const step = t => {
      const p = Math.min(1, (t - t0) / dur);
      const v = target * (1 - Math.pow(1 - p, 3));
      el.textContent = prefix + (dec ? v.toFixed(dec) : num(Math.round(v)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/* ---------- 圖表（Chart.js；CDN 載入失敗時顯示提示） ---------- */
let charts = [];
function destroyCharts() { charts.forEach(c => { try { c.destroy(); } catch (e) { /* 忽略 */ } }); charts = []; }
function makeChart(canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  if (typeof Chart === 'undefined') {
    canvas.parentElement.innerHTML = '<div class="chart-fallback">📊 圖表元件（Chart.js）未載入，請確認網路連線後重新整理。</div>';
    return null;
  }
  const dark = DATA.settings.dark;
  Chart.defaults.color = dark ? '#C9D6CF' : '#4A5558';
  Chart.defaults.borderColor = dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)';
  Chart.defaults.font.family = "'Noto Sans TC', sans-serif";
  config.options = Object.assign({ responsive: true, maintainAspectRatio: false, animation: { duration: 700 } }, config.options || {});
  config.options.plugins = Object.assign({ legend: { labels: { boxWidth: 12, usePointStyle: true } } }, config.options.plugins || {});
  const c = new Chart(canvas, config);
  charts.push(c);
  return c;
}

/* ---------- QR Code（qrcode.js；載入失敗時顯示文字） ---------- */
function renderQRCodes(root) {
  $$('[data-qr]', root).forEach(el => {
    if (el.dataset.done) return;
    el.dataset.done = '1';
    const size = parseInt(el.dataset.size || '140', 10);
    try {
      if (typeof QRCode === 'undefined') throw new Error('no qrcode');
      new QRCode(el, { text: el.dataset.qr, width: size, height: size, colorDark: '#2D3436', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
      el.title = '';
    } catch (e) {
      el.innerHTML = `<div style="width:${size}px;height:${size}px;display:grid;place-items:center;color:#2D3436;font-size:12px;text-align:center">QR Code 元件未載入<br>${esc(el.dataset.qr)}</div>`;
    }
  });
}

/* 畫面插入後統一處理：數字跳動、QR Code、倒數計時 */
function afterRender(root) {
  animateCounts(root);
  renderQRCodes(root);
  tickCountdowns();
}

/* ---------- 倒數計時（每秒更新所有 [data-countdown]） ---------- */
function tickCountdowns() {
  $$('[data-countdown]').forEach(el => {
    const ts = parseInt(el.dataset.countdown, 10);
    const diff = ts - Date.now();
    if (diff <= 0) { el.textContent = el.dataset.endText || '已截止'; el.classList.remove('urgent'); return; }
    const h = Math.floor(diff / 3600000), m = Math.floor(diff % 3600000 / 60000), s = Math.floor(diff % 60000 / 1000);
    el.textContent = (el.dataset.prefix || '') + (h ? h + ':' : '') + pad2(m) + ':' + pad2(s);
    el.classList.toggle('urgent', diff < 10 * 60000);
  });
}

/* ---------- 提示音（新訂單） ---------- */
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880; g.gain.value = 0.08;
    o.start(); o.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);
    o.stop(ctx.currentTime + 0.25);
  } catch (e) { /* 瀏覽器不允許就算了 */ }
}

/* ---------- 複製文字（可能被瀏覽器拒絕） ---------- */
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg || '已複製到剪貼簿 📋', 'success'); }
  catch (e) { toast('瀏覽器不允許自動複製，請手動選取文字複製', 'warn'); }
}

/* =====================================================================
 * C. 統計計算
 * ===================================================================== */
const ACTIVE = o => o.status !== '已取消';
/* 篩選訂單：opts = { since:'YYYY-MM-DD', until, restaurantId, studentId, saveOnly } */
function ordersWhere(opts) {
  opts = opts || {};
  return DATA.orders.filter(o => ACTIVE(o)
    && (!opts.since || o.createdAt.slice(0, 10) >= opts.since)
    && (!opts.until || o.createdAt.slice(0, 10) <= opts.until)
    && (!opts.restaurantId || o.restaurantId === opts.restaurantId)
    && (!opts.studentId || o.studentId === opts.studentId)
    && (!opts.saveOnly || o.isSave));
}
const sumQty = list => list.reduce((a, o) => a + o.quantity, 0);
const sumOf = (list, k) => list.reduce((a, o) => a + (o[k] || 0), 0);

/* 學生個人永續統計 */
function studentStats(sid) {
  const list = ordersWhere({ studentId: sid, saveOnly: true });
  return { meals: sumQty(list), saved: sumOf(list, 'savedMoney'), carbon: sumOf(list, 'carbSavedKg'), orders: list.length };
}

/* 今日全校看板 */
function todayBoard() {
  const list = ordersWhere({ since: todayStr(), saveOnly: true });
  return { meals: sumQty(list), carbon: sumOf(list, 'carbSavedKg'), saved: sumOf(list, 'savedMoney') };
}

/* 店家 KPI */
function vendorKpi(rid) {
  const today = ordersWhere({ since: todayStr(), restaurantId: rid });
  const save = today.filter(o => o.isSave);
  const week = ordersWhere({ since: daysAgoStr(6), restaurantId: rid, saveOnly: true });
  const meals = DATA.meals.filter(m => m.restaurantId === rid);
  const stockLeft = meals.reduce((a, m) => a + m.stockLeft, 0);
  const stockTotal = meals.reduce((a, m) => a + m.stockTotal, 0);
  const last7 = DATA.dailyWaste.filter(r => r.restaurantId === rid && r.date >= daysAgoStr(7));
  const wasteRate = last7.length ? sumOf(last7, 'wasted') / Math.max(1, sumOf(last7, 'prepared')) : 0;
  const pending = DATA.orders.filter(o => o.restaurantId === rid && o.status === '待取餐').length;
  return {
    revenue: sumOf(today, 'paidPrice'), saveRevenue: sumOf(save, 'paidPrice'), saveSold: sumQty(save),
    stockLeft, stockTotal, wasteRate, weekCarbon: sumOf(week, 'carbSavedKg'), pending
  };
}

/* 校方統計（近 days 天，可篩選餐廳） */
function campusStats(days, rid) {
  const since = daysAgoStr(days);
  const rows = DATA.dailyWaste.filter(r => r.date >= since && (!rid || r.restaurantId === rid));
  const orders = ordersWhere({ since, saveOnly: true, restaurantId: rid });
  const participants = new Set(orders.map(o => o.studentId)).size;
  const byRestaurant = DATA.restaurants.filter(r => !rid || r.id === rid).map(r => {
    const rr = rows.filter(x => x.restaurantId === r.id);
    const ro = orders.filter(o => o.restaurantId === r.id);
    const ratings = DATA.orders.filter(o => o.restaurantId === r.id && o.rating);
    return {
      id: r.id, name: r.name, emoji: r.emoji, sold: sumOf(rr, 'sold'), saveMeals: sumQty(ro), prepared: sumOf(rr, 'prepared'), wasted: sumOf(rr, 'wasted'),
      wasteRate: sumOf(rr, 'wasted') / Math.max(1, sumOf(rr, 'prepared')), revenue: sumOf(ro, 'paidPrice'),
      rating: ratings.length ? (sumOf(ratings, 'rating') / ratings.length) : r.rating
    };
  });
  const byDepartment = DEPARTMENTS.map(d => {
    const ids = DATA.students.filter(s => s.department === d).map(s => s.id);
    const q = sumQty(orders.filter(o => ids.includes(o.studentId)));
    return { name: d, meals: q, students: ids.length, avg: q / Math.max(1, ids.length) };
  });
  const prepared = sumOf(rows, 'prepared'), wasted = sumOf(rows, 'wasted'), savedPortions = sumOf(rows, 'savedBySaveBite');
  return {
    since, rows, orders, saveMeals: sumQty(orders), carbon: sumOf(orders, 'carbSavedKg'), savedMoney: sumOf(orders, 'savedMoney'),
    sold: sumOf(rows, 'sold'), prepared, wasted, wasteRate: wasted / Math.max(1, prepared), baselineWasteRate: (wasted + savedPortions) / Math.max(1, prepared),
    participants, participationRate: participants / Math.max(1, DATA.students.length), byRestaurant, byDepartment
  };
}

/* 永續等級 A/B/C（依剩食率） */
function sustainGrade(rate) { return rate < 0.08 ? 'A' : (rate < 0.12 ? 'B' : 'C'); }

/* =====================================================================
 * D. 遊戲化
 * ===================================================================== */
function levelOf(total) {
  let lv = LEVELS[0];
  LEVELS.forEach(l => { if (total >= l.min) lv = l; });
  const next = LEVELS.find(l => l.min > total);
  return Object.assign({}, lv, { next, progress: next ? (total - lv.min) / (next.min - lv.min) : 1 });
}
function streakMultiplier(streak) { return streak >= 7 ? 1.5 : (streak >= 3 ? 1.2 : 1); }

/* 加積分（會檢查升級） */
function addPoints(st, pts, reason) {
  const before = levelOf(st.totalPointsEarned).level;
  st.points += pts;
  if (pts > 0) st.totalPointsEarned += pts;
  st.level = levelOf(st.totalPointsEarned).level;
  if (pts !== 0 && reason) notify(st.id, '積分', pts > 0 ? '⭐' : '⚠️', `${reason}：${pts > 0 ? '+' : ''}${pts} 點`);
  if (st.level > before && DATA.session && DATA.session.userId === st.id) {
    const lv = levelOf(st.totalPointsEarned);
    setTimeout(() => {
      confetti(140);
      openModal(`<div class="celebrate"><div class="big">${lv.icon}</div><h2>升級囉！Lv${lv.level}</h2><p>恭喜成為「<b>${lv.title}</b>」</p>
        <p class="muted small">累計 ${num(st.totalPointsEarned)} 點${lv.next ? `，再 ${num(lv.next.min - st.totalPointsEarned)} 點升 Lv${lv.next.level}` : '，已達最高等級！'}</p>
        <button class="btn block" data-action="close-modal">太棒了！</button></div>`);
    }, 900);
  }
}

/* 檢查並頒發徽章，回傳新獲得的徽章 */
function checkBadges(st) {
  const orders = ordersWhere({ studentId: st.id, saveOnly: true });
  const stats = studentStats(st.id);
  const rule = {
    firstOrder: () => orders.length >= 1,
    streak5: () => st.streakDays >= 5,
    streak30: () => st.streakDays >= 30,
    allRestaurants: () => DATA.restaurants.every(r => orders.some(o => o.restaurantId === r.id)),
    night10: () => orders.filter(o => new Date(o.createdAt).getHours() >= 17).length >= 10,
    veg3: () => orders.filter(o => { const m = mealOf(o.mealId); return m && m.tags.includes('素'); }).length >= 3,
    save1000: () => stats.saved >= 1000,
    carbon10: () => stats.carbon >= 10,
    invite3: () => (st.invites || 0) >= 3,
    donate1: () => (st.donations || 0) >= 1,
    group1: () => (st.groupsDone || 0) >= 1
  };
  const got = [];
  DATA.badges.forEach(b => {
    if (!st.badges.includes(b.name) && rule[b.rule] && rule[b.rule]()) { st.badges.push(b.name); got.push(b); }
  });
  got.forEach((b, i) => {
    notify(st.id, '徽章', b.icon, `獲得新徽章「${b.name}」！`);
    if (DATA.session && DATA.session.userId === st.id) setTimeout(() => { toast(`${b.icon} 獲得新徽章「${b.name}」！`, 'success'); confetti(60); }, 700 + i * 600);
  });
  return got;
}

/* 週 / 日的起點 */
function weekStartStr() { return ymd(new Date(DATA.weekStart)); }

/* 任務進度 */
function missionProgress(st, ms) {
  const today = todayStr();
  const week = weekStartStr();
  switch (ms.metric) {
    case 'todaySaveOrders': return ordersWhere({ studentId: st.id, since: today, saveOnly: true }).length;
    case 'todayEco': return (st.ecoDates || []).includes(today) ? 1 : 0;
    case 'weekSaveOrders': return ordersWhere({ studentId: st.id, since: week, saveOnly: true }).length;
    case 'weekMeals': return new Set(ordersWhere({ studentId: st.id, since: week, saveOnly: true }).map(o => o.mealId)).size;
    case 'weekRestaurants': return new Set(ordersWhere({ studentId: st.id, since: week, saveOnly: true }).map(o => o.restaurantId)).size;
    case 'weekInvites': return (st.inviteLog || []).filter(t => t >= DATA.weekStart).length;
    default: return 0;
  }
}
function campaignProgress(st, c) {
  if (c.scope === 'campus') return sumQty(DATA.orders.filter(o => ACTIVE(o) && o.isSave && o.createdAt.slice(0, 10) >= c.start && o.createdAt.slice(0, 10) <= c.end));
  return ordersWhere({ studentId: st.id, since: c.start, until: c.end, saveOnly: true }).length;
}
/* 領取紀錄的 key：每日任務以日期、每週任務以週次、活動以活動 id 區分 */
function claimKey(st, ms) {
  const period = ms.type === 'daily' ? todayStr() : (ms.type === 'weekly' ? 'W' + DATA.weekNo : 'C');
  return `${st.id}|${ms.id}|${period}`;
}
function completedMissions(st) {
  const list = [];
  DATA.missions.forEach(ms => { if (missionProgress(st, ms) >= ms.target && !DATA.missionClaims[claimKey(st, ms)]) list.push(ms); });
  DATA.campaigns.forEach(c => { if (campaignProgress(st, c) >= c.target && !DATA.missionClaims[claimKey(st, c)]) list.push(c); });
  return list;
}

/* 排行榜：period = 'week' | 'month' | 'all' */
function ranking(period) {
  const since = period === 'week' ? weekStartStr() : (period === 'month' ? daysAgoStr(29) : null);
  const list = ordersWhere({ since, saveOnly: true });
  const map = {};
  DATA.students.forEach(s => { map[s.id] = { student: s, meals: 0, carbon: 0 }; });
  list.forEach(o => { if (map[o.studentId]) { map[o.studentId].meals += o.quantity; map[o.studentId].carbon += o.carbSavedKg; } });
  return Object.values(map).sort((a, b) => b.meals - a.meals || b.student.totalPointsEarned - a.student.totalPointsEarned);
}
function deptRanking(period) {
  const r = ranking(period);
  return DEPARTMENTS.map(d => {
    const mem = r.filter(x => x.student.department === d);
    const total = mem.reduce((a, x) => a + x.meals, 0);
    return { name: d, total, count: mem.length, avg: total / Math.max(1, mem.length) };
  }).sort((a, b) => b.avg - a.avg);
}

/* ---------- 通知 ---------- */
function notify(to, type, icon, text) {
  DATA.notifications.unshift({ id: uid('N'), to, type, icon, text, time: Date.now(), read: false });
  if (DATA.notifications.length > 300) DATA.notifications.length = 300;
}
function myNotifKey() {
  const s = DATA.session;
  if (!s) return null;
  return s.role === 'student' ? s.userId : (s.role === 'vendor' ? 'vendor:' + s.restaurantId : 'school');
}
function myNotifications() {
  const k = myNotifKey();
  return DATA.notifications.filter(n => n.to === k);
}
/* 最愛餐廳上架惜食 → 通知收藏的學生 */
function notifyFavorites(meal) {
  const r = restaurantOf(meal.restaurantId);
  DATA.students.forEach(s => {
    if ((s.favoriteRestaurants || []).includes(r.id) && s.notifyFavorites !== false) notify(s.id, '最愛餐廳', '❤️', `你收藏的${r.name} 上架了惜食：${meal.name} ${discountText(meal.discount)}`);
  });
}

/* =====================================================================
 * E. 訂單流程
 * ===================================================================== */
function cartItems() {
  return DATA.cart.map(c => ({ ...c, meal: mealOf(c.mealId) })).filter(c => c.meal);
}
function addToCart(mealId, qty) {
  const m = mealOf(mealId);
  if (!m) return;
  if (m.stockLeft <= 0) return toast('這道餐點已售完 😢', 'warn');
  if (m.isSaveItem && m.deadlineAt && m.deadlineAt < Date.now()) return toast('惜食時段已截止', 'warn');
  const line = DATA.cart.find(c => c.mealId === mealId);
  const cur = line ? line.qty : 0;
  if (cur + (qty || 1) > m.stockLeft) return toast(`只剩 ${m.stockLeft} 份囉`, 'warn');
  if (line) line.qty += qty || 1; else DATA.cart.push({ mealId, qty: qty || 1 });
  saveState();
  toast(`${m.emoji} 已加入購物車：${esc(m.name)}`, 'success');
  updateCartFab(true);
}
/* 購物車金額計算 */
function cartSummary(usePoints) {
  const items = cartItems();
  const st = me();
  let total = 0, saved = 0, carbon = 0, savePaid = 0;
  items.forEach(c => {
    const unit = c.meal.isSaveItem ? c.meal.savePrice : c.meal.originalPrice;
    total += unit * c.qty;
    if (c.meal.isSaveItem) { saved += (c.meal.originalPrice - c.meal.savePrice) * c.qty; carbon += c.meal.carbSavedKg * c.qty; savePaid += unit * c.qty; }
  });
  let pointsUsed = 0, pointDiscount = 0;
  if (usePoints && st) {
    const maxByPoints = Math.floor(st.points / 100) * CONFIG.pointsToMoney;
    pointDiscount = Math.min(maxByPoints, Math.floor(total / CONFIG.pointsToMoney) * CONFIG.pointsToMoney);
    pointsUsed = pointDiscount / CONFIG.pointsToMoney * 100;
  }
  const pay = total - pointDiscount;
  // 積分：惜食消費每 1 元 1 點（扣除積分折抵比例）× 連續天數加成 + 首次餐廳獎勵
  const ratio = total ? pay / total : 0;
  const streakAfter = st ? nextStreak(st) : 0;
  const mult = streakMultiplier(streakAfter);
  const firstRests = st ? [...new Set(items.filter(c => c.meal.isSaveItem).map(c => c.meal.restaurantId))].filter(rid => !ordersWhere({ studentId: st.id, restaurantId: rid, saveOnly: true }).length) : [];
  const basePts = Math.round(savePaid * ratio);
  const points = Math.round(basePts * mult) + firstRests.length * 30;
  return { items, total, saved, carbon, pointsUsed, pointDiscount, pay, points, basePts, mult, streakAfter, firstRests };
}
/* 下單後的連續天數 */
function nextStreak(st) {
  const today = todayStr(), yesterday = daysAgoStr(1);
  if (st.lastSaveDate === today) return st.streakDays;
  if (st.lastSaveDate === yesterday) return st.streakDays + 1;
  return 1;
}

/* 結帳：扣庫存、產生訂單與取餐碼、加積分、檢查任務與徽章 */
function checkout(payMethod, usePoints) {
  const st = me();
  const sum = cartSummary(usePoints);
  if (!sum.items.length) return;
  for (const c of sum.items) {
    if (c.qty > c.meal.stockLeft) return toast(`「${esc(c.meal.name)}」只剩 ${c.meal.stockLeft} 份，請調整數量`, 'error');
  }
  const rankBefore = ranking('week').findIndex(x => x.student.id === st.id) + 1;
  const hadSave = sum.items.some(c => c.meal.isSaveItem);
  if (hadSave) { st.streakDays = sum.streakAfter; st.lastSaveDate = todayStr(); }
  const now = new Date();
  const created = [];
  let discountLeft = sum.pointDiscount;
  sum.items.forEach((c, idx) => {
    const m = c.meal;
    const unit = m.isSaveItem ? m.savePrice : m.originalPrice;
    let paid = unit * c.qty;
    const cut = Math.min(paid, discountLeft); paid -= cut; discountLeft -= cut;
    m.stockLeft -= c.qty;
    const deadline = Math.max(m.deadlineAt || 0, now.getTime()) + 30 * 60000;
    const o = {
      id: 'O' + ymd(now).replace(/-/g, '') + String(now.getTime()).slice(-5) + idx + Math.random().toString(36).slice(2, 5), // 加亂數，避免多支手機同時下單撞號
      studentId: st.id, restaurantId: m.restaurantId, mealId: m.id, mealName: m.name, mealEmoji: m.emoji,
      quantity: c.qty, isSave: m.isSaveItem, paidPrice: paid, savedMoney: m.isSaveItem ? (m.originalPrice - m.savePrice) * c.qty : 0,
      pointsEarned: 0, pointsUsed: idx === 0 ? sum.pointsUsed : 0, carbSavedKg: m.isSaveItem ? +(m.carbSavedKg * c.qty).toFixed(2) : 0,
      status: '待取餐', pickupCode: randomCode(), createdAt: localISO(now), pickedUpAt: null, pickupDeadline: deadline,
      paymentMethod: payMethod, rating: null, comment: ''
    };
    created.push(o);
    DATA.orders.push(o);
    notify('vendor:' + m.restaurantId, '新訂單', '🛎️', `新訂單 ${o.pickupCode}：${m.name} × ${c.qty}`);
  });
  if (sum.pointsUsed) { st.points -= sum.pointsUsed; }
  // 分配積分到各訂單（顯示用）
  if (sum.points) {
    created[0].pointsEarned = sum.points;
    addPoints(st, sum.points, '惜食消費' + (sum.mult > 1 ? `（連續 ${sum.streakAfter} 天 ×${sum.mult}）` : '') + (sum.firstRests.length ? '＋首次餐廳 +30' : ''));
  }
  DATA.cart = [];
  const doneMissions = completedMissions(st);
  doneMissions.forEach(ms => notify(st.id, '任務完成', '🎯', `任務「${ms.title}」已達成，快去領取 ${ms.rewardPoints} 點！`));
  checkBadges(st);
  const rankAfter = ranking('week').findIndex(x => x.student.id === st.id) + 1;
  if (rankAfter < rankBefore) notify(st.id, '排名上升', '📈', `你的本週排名從第 ${rankBefore} 名上升到第 ${rankAfter} 名！`);
  saveState();
  // 成功畫面
  confetti(120);
  openModal(`<div class="celebrate">
    <div class="big">🎉</div><h2>下單成功！</h2>
    <p>本次省下 <b>${money(sum.saved)}</b>、減碳 <b>${sum.carbon.toFixed(1)} kg</b></p>
    <p style="font-size:1.2rem">⭐ 獲得 <b style="color:#C79A00">+${sum.points}</b> 點　目前 ${num(st.points)} 點</p>
    ${doneMissions.length ? `<p class="tag yellow">🎯 完成任務：${doneMissions.map(m => esc(m.title)).join('、')}</p>` : ''}
    <div class="grid" style="margin-top:12px">${created.map(o => `<div class="card"><div class="row between"><b>${o.mealEmoji} ${esc(o.mealName)} × ${o.quantity}</b><span class="muted small">${esc(restaurantOf(o.restaurantId).name)}</span></div>
      <div class="qr-box" data-qr="SAVEBITE:${o.id}:${o.pickupCode}" data-size="130" style="margin:10px auto"></div>
      <div class="pickup-code">${o.pickupCode}</div><div class="small muted">取餐期限 <span data-countdown="${o.pickupDeadline}"></span></div></div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><a class="btn ghost grow" href="#/student/missions" data-action="close-modal">看任務進度</a><a class="btn grow" href="#/student/orders" data-action="close-modal">我的訂單</a></div>
  </div>`);
  render();
}

/* 店家核銷取餐碼 */
function verifyPickup(rid, code) {
  code = (code || '').trim().toUpperCase();
  const o = DATA.orders.find(x => x.restaurantId === rid && x.pickupCode === code && x.status === '待取餐');
  if (!o) {
    const other = DATA.orders.find(x => x.restaurantId === rid && x.pickupCode === code);
    toast(other ? `取餐碼 ${esc(code)} 的訂單狀態為「${other.status}」` : `找不到取餐碼 ${esc(code)} 的待取餐訂單`, 'error');
    return false;
  }
  o.status = '已取餐';
  o.pickedUpAt = localISO(new Date());
  notify(o.studentId, '取餐完成', '✅', `「${o.mealName}」已取餐，記得給個評價可得 +5 點！`);
  saveState();
  toast(`✅ 核銷成功：${esc(o.mealName)} × ${o.quantity}`, 'success');
  confetti(40);
  return true;
}

/* 定期檢查：逾時未取、即將逾時提醒、預約成立、示範截止時間 */
function periodicCheck() {
  const now = Date.now();
  let changed = false;
  DATA.orders.forEach(o => {
    if (o.status !== '待取餐') return;
    if (o.pickupDeadline < now) {
      o.status = '逾時未取';
      const st = studentOf(o.studentId);
      if (st) addPoints(st, -20, `訂單「${o.mealName}」逾時未取`);
      notify('vendor:' + o.restaurantId, '逾時', '⏰', `訂單 ${o.pickupCode}（${o.mealName}）逾時未取，可重新上架`);
      changed = true;
    } else if (!o.warned && o.pickupDeadline - now < 10 * 60000) {
      o.warned = true;
      notify(o.studentId, '即將逾時', '⏰', `「${o.mealName}」10 分鐘內要取餐喔！取餐碼 ${o.pickupCode}`);
      changed = true;
    }
  });
  DATA.reservations.forEach(rv => { if (rv.status === '預約中' && rv.startAt <= now) { fulfilReservation(rv); changed = true; } });
  const before = DATA.meals.map(m => m.deadlineAt).join();
  refreshDemoDeadlines();
  if (before !== DATA.meals.map(m => m.deadlineAt).join()) changed = true;
  if (changed) { saveState(); updateBell(); }
}

/* 預約取餐：時段開始時自動成立訂單 */
function fulfilReservation(rv) {
  const m = mealOf(rv.mealId);
  const st = studentOf(rv.studentId);
  if (!m || !st) { rv.status = '已失效'; return; }
  if (m.stockLeft < rv.qty) { rv.status = '份數不足'; notify(st.id, '預約', '😢', `預約的「${m.name}」份數不足，預約已取消`); return; }
  m.stockLeft -= rv.qty;
  const now = new Date();
  const paid = m.savePrice * rv.qty;
  const o = {
    id: 'O' + ymd(now).replace(/-/g, '') + String(now.getTime()).slice(-5) + 'R', studentId: st.id, restaurantId: m.restaurantId, mealId: m.id,
    mealName: m.name, mealEmoji: m.emoji, quantity: rv.qty, isSave: true, paidPrice: paid, savedMoney: (m.originalPrice - m.savePrice) * rv.qty,
    pointsEarned: paid, pointsUsed: 0, carbSavedKg: +(m.carbSavedKg * rv.qty).toFixed(2), status: '待取餐', pickupCode: randomCode(),
    createdAt: localISO(now), pickedUpAt: null, pickupDeadline: now.getTime() + 60 * 60000, paymentMethod: '行動支付', rating: null, comment: '', isReservation: true
  };
  DATA.orders.push(o);
  rv.status = '已成立'; rv.orderId = o.id;
  st.streakDays = nextStreak(st); st.lastSaveDate = todayStr();
  addPoints(st, paid, '預約訂單成立');
  checkBadges(st);
  notify(st.id, '預約成立', '📅', `預約的「${m.name}」已成立，取餐碼 ${o.pickupCode}`);
  notify('vendor:' + m.restaurantId, '新訂單', '🛎️', `預約訂單成立 ${o.pickupCode}：${m.name} × ${rv.qty}`);
}

/* =====================================================================
 * F. 路由與版型
 * ===================================================================== */
/* 畫面暫存狀態（不需要保存到 localStorage） */
const ui = {
  restFilter: 'all', restSort: 'default', restSearch: '', restView: 'list',
  rankTab: 'personal', rankPeriod: 'week', orderTab: 'pending',
  schoolRange: 30, schoolRest: '', vendorOrderFilter: 'all',
  chatOpen: false, chatLog: { student: [], vendor: [] },
  aiCtx: null, lastRoute: '', simParams: { subsidy: 10, multiplier: 1.5, advance: 20, budget: 30000 }
};
let pageAfter = null; // 每頁畫完後要執行的函式（綁事件、畫圖表）

/* 路由表：路徑樣式 → [頁面函式, 需要的角色] */
const ROUTES = [
  ['/', () => pageHome(), null],
  ['/student/home', () => pageStudentHome(), 'student'],
  ['/student/restaurants', () => pageStudentRestaurants(), 'student'],
  ['/student/restaurant/:id', p => pageStudentRestaurant(p.id), 'student'],
  ['/student/cart', () => pageStudentCart(), 'student'],
  ['/student/orders', () => pageStudentOrders(), 'student'],
  ['/student/missions', () => pageStudentMissions(), 'student'],
  ['/student/ranking', () => pageStudentRanking(), 'student'],
  ['/student/shop', () => pageStudentShop(), 'student'],
  ['/student/profile', () => pageStudentProfile(), 'student'],
  ['/student/groups', () => pageStudentGroups(), 'student'],
  ['/student/lounge', () => pageStudentLounge(), 'student'],   // 交流廳（lounge.js）
  ['/vendor/dashboard', () => pageVendorDashboard(), 'vendor'],
  ['/vendor/meals', () => pageVendorMeals(), 'vendor'],
  ['/vendor/orders', () => pageVendorOrders(), 'vendor'],
  ['/vendor/ai', () => pageVendorAI(), 'vendor'],
  ['/vendor/feedback', () => pageVendorFeedback(), 'vendor'],
  ['/vendor/lounge', () => pageVendorLounge(), 'vendor'],      // 交流廳（lounge.js）
  ['/school/overview', () => pageSchoolOverview(), 'school'],
  ['/school/restaurants', () => pageSchoolRestaurants(), 'school'],
  ['/school/sustainability', () => pageSchoolSustainability(), 'school'],
  ['/school/simulator', () => pageSchoolSimulator(), 'school'],
  ['/school/events', () => pageSchoolEvents(), 'school']
];
const HOME_OF = { student: '#/student/home', vendor: '#/vendor/dashboard', school: '#/school/overview' };

function matchRoute(path) {
  for (const [pattern, fn, role] of ROUTES) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    const m = path.match(re);
    if (m) { const params = {}; keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); return { fn, role, params }; }
  }
  return null;
}

/* 主繪製函式：依 hash 決定要畫哪一頁 */
function render() {
  const path = (location.hash || '#/').slice(1) || '/';
  let route = matchRoute(path);
  if (!route) { location.hash = '#/'; return; }
  if (route.role && (!DATA.session || DATA.session.role !== route.role)) {
    if (DATA.session) { location.hash = HOME_OF[DATA.session.role]; return; }
    location.hash = '#/';
    setTimeout(() => toast('請先登入 🙂', 'warn'), 50);
    return;
  }
  destroyCharts();
  pageAfter = null;
  document.body.classList.toggle('dark', !!DATA.settings.dark);
  document.documentElement.style.setProperty('--font-scale', DATA.settings.fontScale || 1);
  const html = route.fn(route.params);
  $('#app').innerHTML = html;
  if (ui.lastRoute !== path) { window.scrollTo(0, 0); ui.lastRoute = path; }
  if (pageAfter) pageAfter();
  afterRender($('#app'));
  updateBell();
}

/* ---------- 共用頁首按鈕（通知鈴鐺、設定、登出） ---------- */
function headerTools() {
  const unread = myNotifications().filter(n => !n.read).length;
  return `<button class="icon-btn" data-action="toggle-notif" aria-label="通知" id="bell-btn">🔔<span class="dot ${unread ? '' : 'hidden'}" id="bell-dot">${unread}</span></button>
    <button class="icon-btn" data-action="toggle-settings" aria-label="設定">⚙️</button>
    <button class="btn ghost sm logout-btn" data-action="logout">登出</button>
    <div id="dropdown-host"></div>`;
}
function updateBell() {
  if (typeof updateLoungeDot === 'function') updateLoungeDot(); // 交流廳未讀
  const dot = $('#bell-dot');
  if (!dot) return;
  const unread = myNotifications().filter(n => !n.read).length;
  dot.textContent = unread;
  dot.classList.toggle('hidden', !unread);
  const vdot = $('#vendor-order-dot');
  if (vdot && myRestaurantId()) {
    const n = unseenVendorOrders(myRestaurantId()).length;
    vdot.textContent = n; vdot.classList.toggle('hidden', !n);
  }
}
function notifPanel() {
  const list = myNotifications().slice(0, 30);
  return `<div class="dropdown" id="notif-panel"><div class="row between" style="padding:4px 6px 8px"><b>🔔 通知中心</b><button class="btn ghost sm" data-action="read-all">全部已讀</button></div>
    ${list.length ? list.map(n => `<div class="notif-item ${n.read ? '' : 'unread'}"><span class="ico">${n.icon}</span><div class="grow"><div class="small"><b>${esc(n.type)}</b>　<span class="muted tiny">${timeAgo(n.time)}</span></div><div>${esc(n.text)}</div></div></div>`).join('')
      : '<div class="empty"><span class="e">📭</span>目前沒有通知</div>'}</div>`;
}
function settingsPanel() {
  const s = DATA.settings;
  return `<div class="dropdown" id="settings-panel" style="width:300px">
    <b>⚙️ 顯示與無障礙</b>
    <div class="settings-row"><span>🌙 深色模式</span><label class="switch"><input type="checkbox" id="dark-toggle" ${s.dark ? 'checked' : ''}><span></span></label></div>
    <div class="settings-row"><span>🔠 字體大小</span><div class="row"><button class="btn ghost sm" data-action="font" data-v="-1">A−</button><b>${Math.round((s.fontScale || 1) * 100)}%</b><button class="btn ghost sm" data-action="font" data-v="1">A＋</button></div></div>
    <hr style="border:0;border-top:1px solid var(--line)">
    ${DATA.session && DATA.session.role === 'vendor' ? '<button class="btn orange block" data-action="reset-demo">🔄 重設示範資料</button>' : ''}
    <p class="tiny muted" style="margin-top:8px">${storageOK ? '資料已自動儲存在這台瀏覽器（localStorage）。' : '⚠️ 瀏覽器不允許儲存，重新整理後資料會回到初始狀態。'}</p></div>`;
}

/* ---------- 學生端版型（手機優先 + 底部導覽列） ---------- */
function studentLayout(content, active) {
  const st = me();
  const pending = DATA.orders.filter(o => o.studentId === st.id && o.status === '待取餐').length;
  const nav = [['home', '🏠', '首頁', '#/student/home'], ['restaurants', '🗺️', '餐廳', '#/student/restaurants'], ['lounge', '💬', '交流廳', '#/student/lounge'], ['missions', '🎯', '任務', '#/student/missions'], ['ranking', '🏆', '排行榜', '#/student/ranking'], ['profile', '👤', '我的', '#/student/profile']];
  return `<div class="student-shell">
    <header class="topbar"><a class="brand" href="#/student/home"><span class="logo">🌱</span><span>${esc(CONFIG.shortName)}</span></a><span class="role-chip">學生</span><span class="spacer"></span>
      <a class="icon-btn" href="#/student/orders" aria-label="我的訂單" style="display:grid;place-items:center">🧾${pending ? `<span class="dot">${pending}</span>` : ''}</a>${headerTools()}</header>
    <main class="student-main">${content}</main>
    ${cartFabHtml(active)}
    <button class="chat-fab" data-action="toggle-chat" aria-label="AI 小幫手">🤖</button>
    ${ui.chatOpen ? chatPanel('student') : ''}
    <nav class="bottom-nav">${nav.map(n => `<a href="${n[3]}" class="${active === n[0] ? 'active' : ''}"><span class="i">${n[1]}</span>${n[2]}${n[0] === 'lounge' ? '<span class="dot lounge-dot hidden">0</span>' : ''}</a>`).join('')}</nav>
  </div>`;
}
function cartFabHtml(active) {
  if (active === 'cart') return '';
  const items = cartItems();
  if (!items.length) return '<div id="cart-fab-host"></div>';
  const count = items.reduce((a, c) => a + c.qty, 0);
  const total = items.reduce((a, c) => a + (c.meal.isSaveItem ? c.meal.savePrice : c.meal.originalPrice) * c.qty, 0);
  return `<div id="cart-fab-host"><button class="fab-cart" data-action="go" data-href="#/student/cart"><span>🛒 購物車 ${count} 項</span><span>${money(total)}　去結帳 →</span></button></div>`;
}
function updateCartFab(bump) {
  const host = $('#cart-fab-host');
  if (!host) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = cartFabHtml('');
  host.replaceWith(tmp.firstElementChild);
  if (bump) { const f = $('.fab-cart'); if (f) { f.classList.remove('bump'); void f.offsetWidth; f.classList.add('bump'); } }
}

/* ---------- 店家端 / 校方端版型（左側側邊欄） ---------- */
function deskLayout(role, content, active) {
  const vendorNav = [['dashboard', '📊', '店家儀表板'], ['meals', '🍱', '餐點管理'], ['orders', '🧾', '訂單與核銷'], ['ai', '🤖', 'AI 智慧中心'], ['feedback', '💬', '顧客回饋'], ['lounge', '🗨️', '交流廳']];
  const schoolNav = [['overview', '📈', '校園總覽'], ['restaurants', '🏪', '餐廳管理'], ['sustainability', '🌏', '永續報告'], ['simulator', '🎛️', '政策模擬'], ['events', '📢', '活動與公告']];
  const nav = role === 'vendor' ? vendorNav : schoolNav;
  let top = '';
  if (role === 'vendor') {
    const r = restaurantOf(DATA.session.restaurantId);
    top = `<span style="font-size:1.6rem">${r.emoji}</span><div><b>${esc(r.name)}</b><div class="tiny muted">${esc(r.type)}・${esc(r.location)}</div></div>
      <label class="small muted" style="margin-left:10px">切換餐廳
      <select id="vendor-switch" style="min-height:34px;width:auto;padding:4px 8px">${DATA.restaurants.map(x => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  } else {
    top = `<span style="font-size:1.6rem">🏫</span><div><b>${esc(CONFIG.schoolName)}・${esc(CONFIG.campusName)}</b><div class="tiny muted">校方端（課堂作業示範）</div></div>`;
  }
  const unseen = role === 'vendor' ? unseenVendorOrders(DATA.session.restaurantId).length : 0;
  return `<div class="desk-shell ${role}">
    <aside class="sidebar"><a class="brand" href="${HOME_OF[role]}"><span class="logo" style="background:${role === 'vendor' ? 'var(--orange)' : 'var(--blue)'}">${role === 'vendor' ? '🍳' : '🏫'}</span><span class="t">${esc(CONFIG.shortName)}<div class="tiny muted" style="font-weight:500">${role === 'vendor' ? '學餐供應方' : '校方後台'}</div></span></a>
      <nav>${nav.map(n => `<a href="#/${role}/${n[0]}" class="${active === n[0] ? 'active' : ''}"><span class="i">${n[1]}</span>${n[2]}${n[0] === 'orders' ? `<span class="dot ${unseen ? '' : 'hidden'}" id="vendor-order-dot">${unseen}</span>` : ''}${n[0] === 'lounge' ? '<span class="dot lounge-dot hidden">0</span>' : ''}</a>`).join('')}</nav>
      <div class="side-foot">🌱 ${esc(CONFIG.appName)}<br>國立臺北大學 課堂作業示範・示意數據</div></aside>
    <div class="desk-main">
      <header class="topbar">${top}<span class="spacer"></span>${headerTools()}</header>
      <div class="desk-content">${content}</div>
    </div>
    ${role === 'vendor' ? `<button class="chat-fab desk" data-action="toggle-chat" aria-label="AI 小幫手">🤖</button>${ui.chatOpen ? chatPanel('vendor') : ''}` : ''}
  </div>`;
}

/* ---------- AI 小幫手聊天視窗 ---------- */
function chatPanel(role, embed) {
  const log = ui.chatLog[role];
  const hello = role === 'student' ? `嗨 ${esc(me().name)}！我是惜食 AI 小幫手 🤖，可以問我哪裡有便宜的素食、還差幾點換珍奶喔！` : '您好！我是店家 AI 小幫手 🤖，可以問我備餐量、折扣建議、剩食原因。';
  const sugg = role === 'student' ? ['哪裡還有便宜的素食？', '我還差幾點換珍奶？', '推薦我吃什麼', '快截止的惜食'] : (() => {
    const ms = DATA.meals.filter(m => m.restaurantId === myRestaurantId());
    return [`今天該備多少${(ms[0] || { name: '餐點' }).name}？`, `${(ms[1] || ms[0] || { name: '餐點' }).name}建議打幾折？`, '為什麼會有剩食？', '今天營收多少？'];
  })();
  return `<div class="card chat-panel ${embed ? 'chat-embed' : ''}" id="chat-${role}${embed ? '-embed' : ''}">
    <div class="chat-head"><b>🤖 AI 小幫手 <span class="tiny">（🤖 AI 分析・雛形為規則式回覆）</span></b>${embed ? '' : '<button class="icon-btn" data-action="toggle-chat" aria-label="關閉">✕</button>'}</div>
    <div class="chat-log"><div class="bubble bot">${hello}</div>${log.map(m => `<div class="bubble ${m.me ? 'me' : 'bot'}">${m.me ? esc(m.text) : m.text}</div>`).join('')}</div>
    <div class="chat-suggest">${sugg.map(s => `<button class="btn soft sm" data-action="chat-suggest" data-role="${role}" data-text="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <form class="chat-input" data-chat-form="${role}"><input type="text" placeholder="輸入問題…" aria-label="輸入問題" autocomplete="off"><button class="btn" type="submit">送出</button></form>
  </div>`;
}
async function sendChat(role, text) {
  if (!text.trim()) return;
  ui.chatLog[role].push({ me: true, text });
  const ctx = role === 'student' ? { student: me() } : { restaurantId: myRestaurantId() };
  const reply = await AI.chat(role, text, ctx);
  ui.chatLog[role].push({ me: false, text: reply });
  // 只更新聊天紀錄，不整頁重畫
  $$('.chat-log').forEach(logEl => {
    const panel = logEl.closest('.chat-panel');
    if (!panel || !panel.id.startsWith('chat-' + role)) return;
    logEl.insertAdjacentHTML('beforeend', `<div class="bubble me">${esc(text)}</div><div class="bubble bot">${reply}</div>`);
    logEl.scrollTop = logEl.scrollHeight;
  });
}

/* =====================================================================
 * G-1. 首頁與登入
 * ===================================================================== */
function pageHome() {
  const b = todayBoard();
  return `<div class="landing">
    <section class="hero">
      ${DATA.session ? `<div class="row" style="justify-content:flex-end;max-width:980px;margin:-24px auto 8px"><span class="muted small">已登入：${esc(sessionName())}</span><a class="btn sm" href="${HOME_OF[DATA.session.role]}">回到我的頁面</a><button class="btn ghost sm" data-action="logout">登出</button></div>` : ''}
      <div class="big-logo">🌱</div>
      <div class="ntpu-chip">🏫 ${esc(CONFIG.schoolName)}・${esc(CONFIG.campusName)}</div>
      <h1><em>北大</em>惜食平台</h1>
      <p class="slogan">${esc(CONFIG.slogan)}</p>
      <div class="role-cards">
        <button class="role-card student" data-action="login" data-role="student"><span class="emo">🎓</span><b>學生</b><span>找惜食、賺積分、換獎勵</span><span class="go">登入學生端 →</span></button>
        <button class="role-card vendor" data-action="login" data-role="vendor"><span class="emo">🍳</span><b>學餐供應方</b><span>管餐點、看 AI 建議、減剩食</span><span class="go">登入店家端 →</span></button>
        <button class="role-card school" data-action="login" data-role="school"><span class="emo">🏫</span><b>校方</b><span>看數據、訂政策、推永續</span><span class="go">登入校方端 →</span></button>
      </div>
      ${typeof joinStripHtml === 'function' ? joinStripHtml() : ''}
      <div class="live-board">
        <p class="small muted" style="margin-bottom:8px"><span class="live-dot"></span>全校即時惜食看板（今日）</p>
        <div class="stats">
          <div class="live-stat"><div class="small muted">今日已救下</div><div class="n"><span data-count="${b.meals}">0</span></div><div class="small">份餐點 🍱</div></div>
          <div class="live-stat o"><div class="small muted">減少碳排</div><div class="n"><span data-count="${b.carbon.toFixed(1)}" data-dec="1">0</span></div><div class="small">公斤 CO₂e 🌍</div></div>
          <div class="live-stat b"><div class="small muted">學生共省下</div><div class="n"><span data-count="${b.saved}" data-prefix="$">0</span></div><div class="small">元 💰</div></div>
        </div>
      </div>
    </section>
    <section class="landing-info">
      <div class="ntpu-band card">
        <h3>🏫 為北大三峽校區設計</h3>
        <p class="small">中午尖峰過後、晚上收攤前，學餐常有還很好吃的餐點剩下。北大惜食平台讓三峽校區的同學下課順路就能用優惠價接手，店家少丟一點、同學省一點，一起把食物留在肚子裡而不是垃圾桶裡。</p>
        <div class="ntpu-facts"><span>📍 三峽校區 學生餐廳</span><span>🍢 合作店家：A華加湯滷味</span><span>⏰ 惜食時段 13:30、20:00 起</span><span>🌏 呼應 SDGs 12.3 糧食浪費減半</span></div>
      </div>
      <div class="grid grid-3">
        <div class="card"><h3>🤖 AI 三層應用</h3><p class="small muted">店家：剩食預測、動態折扣、備餐建議；學生：個人化推薦、聊天小幫手；校方：政策模擬、自動月報。</p></div>
        <div class="card"><h3>🎮 遊戲化閉環</h3><p class="small muted">消費 → 積分 → 等級與徽章 → 排行榜 → 兌換獎勵，加上連續天數與系所競賽。</p></div>
        <div class="card"><h3>🤝 三贏模式</h3><p class="small muted">學生省錢、店家多一筆收入並減少丟棄成本、校方掌握永續數據。</p></div>
      </div>
    </section>
    <footer class="footer">
      <div class="footer-inner">
        <div><h4>關於我們</h4><p class="small muted">${esc(CONFIG.appName)} 是為國立臺北大學三峽校區構想的惜食平台，串連北大同學、校內學餐與校方，讓即將被浪費的好餐點找到主人。</p></div>
        <div><h4>永續目標</h4><div class="sdg"><div class="sdg-box">12<small>SDGs</small></div><div class="small">負責任的消費與生產<br><span class="muted">目標 12.3：糧食浪費減半</span></div></div></div>
        <div><h4>作業說明</h4><p class="small muted">${esc(CONFIG.disclaimer)}<br>「創意思考」課程作業雛形。所有餐廳、學生、交易與減碳量皆為<b>示意數據</b>（每份惜食餐點減碳 1.0–1.5 kg CO₂e 為假設值）。</p></div>
      </div>
    </footer>
  </div>`;
}
function sessionName() {
  const s = DATA.session;
  if (!s) return '';
  if (s.role === 'student') return studentOf(s.userId).name;
  if (s.role === 'vendor') return restaurantOf(s.restaurantId).name;
  return '校方管理者';
}

/* 登入彈窗（預先填好示範帳號） */
function openLogin(role) {
  // 學生一律輸入暱稱加入（不再提供示範帳號，避免沒填暱稱就變成王小明）
  if (role === 'student' && typeof nickJoinHtml === 'function') {
    openModal(`<div class="modal-head"><div class="row"><span class="role-icon">🎓</span><h3>學生加入</h3></div><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>${nickJoinHtml()}`);
    return;
  }
  const conf = {
    student: { icon: '🎓', title: '學生登入', acc: 'student01', color: '' },
    vendor: { icon: '🍳', title: '學餐供應方登入', acc: '', color: 'orange' },
    school: { icon: '🏫', title: '校方登入', acc: '', color: 'blue' }
  }[role];
  openModal(`<div class="modal-head"><div class="row"><span class="role-icon">${conf.icon}</span><h3>${conf.title}</h3></div><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    ${role === 'student' && typeof nickJoinHtml === 'function' ? nickJoinHtml() : ''}
    ${role === 'student' ? `<div class="demo-hint">💡 已預先填好學生示範帳號，直接按「登入」即可（密碼 ${CONFIG.demoPassword}）</div>` : ''}
    <form id="login-form" data-role="${role}">
      ${role === 'vendor' ? `<label class="field"><span>選擇餐廳</span><select id="login-vendor">${DATA.restaurants.filter(r => r.status !== '暫停合作').map(r => `<option value="${esc(r.id)}">${esc(r.name)}（${esc(r.type)}）</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>帳號</span><input type="text" id="login-acc" value="${esc(conf.acc)}" autocomplete="username" required></label>
      <label class="field"><span>密碼</span><input type="password" id="login-pwd" value="${role === 'student' ? CONFIG.demoPassword : ''}" autocomplete="current-password" required></label>
      <div class="error-text" id="login-err"></div>
      <button class="btn block ${conf.color}" type="submit">登入</button>
      ${role === 'student' ? '<p class="tiny muted" style="margin-top:10px">也可以用 student02 ~ student20 登入其他同學帳號。</p>' : ''}
    </form>`);
  $('#login-form').onsubmit = e => {
    e.preventDefault();
    const acc = $('#login-acc').value.trim();
    const pwd = $('#login-pwd').value;
    const err = $('#login-err');
    if (role === 'student') {
      if (pwd !== CONFIG.demoPassword) { err.textContent = '密碼錯誤，示範密碼為 ' + CONFIG.demoPassword; return; }
      const st = DATA.students.find(s => s.account === acc);
      if (!st) { err.textContent = '查無此學生帳號（示範帳號 student01）'; return; }
      DATA.session = { role, userId: st.id };
    } else if (role === 'vendor') {
      // 帳密不在畫面上提示，避免台下同學亂登入
      if (acc !== CONFIG.vendorLogin.account || pwd !== CONFIG.vendorLogin.password) { err.textContent = '帳號或密碼錯誤'; return; }
      const r = restaurantOf($('#login-vendor').value) || DATA.restaurants[0];
      DATA.session = { role, restaurantId: r.id };
    } else {
      if (acc !== CONFIG.schoolLogin.account || pwd !== CONFIG.schoolLogin.password) { err.textContent = '帳號或密碼錯誤'; return; }
      DATA.session = { role };
    }
    ui.chatOpen = false;
    saveState();
    closeModal();
    toast(`登入成功，歡迎 ${esc(sessionName())}！`, 'success');
    location.hash = HOME_OF[role];
  };
}
function logout() {
  DATA.session = null;
  DATA.cart = [];
  ui.chatOpen = false;
  ui.chatLog = { student: [], vendor: [] };
  saveState();
  location.hash = '#/';
  render();
  toast('已登出，下次見 👋');
}

/* =====================================================================
 * G-2. 學生端
 * ===================================================================== */
/* 餐點卡片（學生端共用） */
function mealCard(m, opts) {
  opts = opts || {};
  const r = restaurantOf(m.restaurantId);
  const live = isLive(m);
  const soldOut = m.stockLeft <= 0;
  const unit = m.isSaveItem ? m.savePrice : m.originalPrice;
  return `<div class="card meal-card">
    <div class="meal-thumb ${m.isSaveItem ? '' : 'green'}">${m.emoji}</div>
    <div class="meal-info">
      <div class="row between"><h4>${esc(m.name)}</h4>${m.isSaveItem ? `<span class="tag discount">${discountText(m.discount)}</span>` : ''}</div>
      ${opts.showRest ? `<div class="small muted">${r.emoji} ${esc(r.name)}・${esc(r.location)}</div>` : ''}
      <div class="price"><span class="now">$${unit}</span>${m.isSaveItem ? `<span class="was">$${m.originalPrice}</span>` : ''}
        ${soldOut ? '<span class="tag gray">已售完</span>' : `<span class="tag left">剩 ${m.stockLeft} 份</span>`}
        ${m.isSaveItem && m.deadlineAt ? `<span class="small">⏰ ${m.availableUntil} 截止（<span class="countdown" data-countdown="${m.deadlineAt}"></span>）</span>` : ''}</div>
      <div class="meal-meta"><span>🔥 ${m.calories} 大卡</span>${m.allergens.length ? `<span>⚠️ 過敏原：${m.allergens.map(esc).join('、')}</span>` : '<span>✅ 無常見過敏原</span>'}${m.isSaveItem ? `<span>🌍 減碳 ${m.carbSavedKg} kg</span>` : ''}${m.tags.map(t => `<span class="tag ${t === '素' ? '' : 'gray'}">${esc(t)}</span>`).join('')}</div>
      ${opts.reason ? `<div class="rec-reason">🤖 ${esc(opts.reason)}</div>` : ''}
      <div class="row" style="margin-top:6px">
        <button class="btn sm ${m.isSaveItem ? 'orange' : ''}" data-action="add-cart" data-id="${m.id}" ${soldOut || (m.isSaveItem && !live) ? 'disabled' : ''}>🛒 加入購物車</button>
        ${m.isSaveItem && opts.extra ? `<button class="btn ghost sm" data-action="reserve" data-id="${m.id}">📅 預約</button><button class="btn ghost sm" data-action="group-create" data-id="${m.id}">🤝 揪團 9 折</button>` : ''}
      </div>
    </div></div>`;
}

/* 6.1 學生首頁 */
function pageStudentHome() {
  const st = me();
  const lv = levelOf(st.totalPointsEarned);
  const recs = AI.recommend(st, 3);
  const live = DATA.meals.filter(isLive).sort((a, b) => a.deadlineAt - b.deadlineAt);
  let soon = live.filter(m => m.deadlineAt - Date.now() <= 30 * 60000);
  const soonTitle = soon.length ? '⏰ 即將截止（30 分鐘內）' : '⏰ 最快截止的惜食';
  if (!soon.length) soon = live.slice(0, 6);
  const daily = DATA.missions.filter(m => m.type === 'daily' || m.type === 'weekly').slice(0, 3);
  const ann = DATA.announcements.filter(a => a.target !== '店家').slice(-1)[0];
  return studentLayout(`
    <div class="card hello-card">
      <div class="row between"><div><div style="font-size:1.1rem;font-weight:700">嗨，${esc(st.name)}！北大人今天也一起惜食吧 🌱</div><div class="small" style="opacity:.9">${esc(st.department)} ${st.grade} 年級</div></div>
      <span class="streak"><span class="fire">🔥</span>連續 ${st.streakDays} 天${streakMultiplier(st.streakDays) > 1 ? `・積分 ×${streakMultiplier(st.streakDays)}` : ''}</span></div>
      <div class="row between" style="margin-top:12px;align-items:flex-end"><div><div class="small" style="opacity:.9">目前積分</div><div class="pts"><span data-count="${st.points}">0</span> <span style="font-size:1rem">點</span></div></div>
      <div class="right"><b>${lv.icon} Lv${lv.level} ${lv.title}</b><div class="tiny" style="opacity:.9">${lv.next ? `再 ${num(lv.next.min - st.totalPointsEarned)} 點升 Lv${lv.next.level}` : '已達最高等級'}</div></div></div>
      <div class="progress" style="margin-top:8px"><i style="width:${Math.round(lv.progress * 100)}%"></i></div>
    </div>
    <div class="quick-links">
      <a href="#/student/shop"><span class="i">🎁</span>兌換商城</a>
      <a href="#/student/groups"><span class="i">🤝</span>惜食揪團</a>
      <a href="#/student/orders"><span class="i">🧾</span>我的訂單</a>
      <a href="#/student/restaurants" data-action="map-view"><span class="i">🗺️</span>惜食地圖</a>
    </div>
    ${ann ? `<div class="card" style="margin-top:14px;background:var(--blue-soft);border:0"><b>📢 ${esc(ann.title)}</b><div class="small">${esc(ann.content)}</div></div>` : ''}
    <div class="section-title"><h3>AI 今日推薦</h3><span class="ai-badge">🤖 AI 分析</span></div>
    <p class="tiny muted" style="margin-top:-6px">依你的偏好（${st.preferences.vegetarian ? '素食' : '不限葷素'}、${st.preferences.spicy ? '愛吃辣' : '不吃辣'}、預算 ${st.preferences.budget} 元）、過去訂單、折扣與距離加權計算</p>
    <div class="stack-gap">${recs.length ? recs.map(r => mealCard(r.meal, { showRest: true, reason: r.reason })).join('') : '<div class="card empty"><span class="e">🍃</span>目前沒有符合偏好的惜食餐點，可以到「我的」調整偏好</div>'}</div>
    <div class="section-title"><h3>${soonTitle}</h3><a class="small" href="#/student/restaurants">看全部 →</a></div>
    <div class="hscroll">${soon.map(m => { const r = restaurantOf(m.restaurantId); return `<a class="card soon-card" href="#/student/restaurant/${r.id}" style="color:inherit">
      <div class="row between"><span class="emoji">${m.emoji}</span><span class="tag discount">${discountText(m.discount)}</span></div>
      <b>${esc(m.name)}</b><div class="small muted">${esc(r.name)}</div>
      <div class="price"><span class="now">$${m.savePrice}</span><span class="was">$${m.originalPrice}</span></div>
      <div class="small">⏰ 剩 <span class="countdown" data-countdown="${m.deadlineAt}"></span>・<span class="tag left">剩 ${m.stockLeft} 份</span></div></a>`; }).join('') || '<div class="card empty">目前沒有惜食餐點</div>'}</div>
    <div class="section-title"><h3>🎯 今日任務</h3><a class="small" href="#/student/missions">任務中心 →</a></div>
    <div class="grid">${daily.map(ms => { const p = Math.min(ms.target, missionProgress(st, ms)); return `<div class="card mission ${p >= ms.target ? 'done' : ''}"><span class="ico">${ms.icon}</span><div class="grow"><div class="row between"><b>${esc(ms.title)}</b><span class="small">${p}/${ms.target}</span></div><div class="progress yellow"><i style="width:${p / ms.target * 100}%"></i></div></div></div>`; }).join('')}</div>
  `, 'home');
}

/* 6.2 餐廳清單 + 惜食地圖 */
function restListData() {
  const q = ui.restSearch.trim();
  let list = DATA.restaurants.filter(r => r.status !== '暫停合作').map(r => {
    const meals = DATA.meals.filter(m => m.restaurantId === r.id);
    const live = meals.filter(isLive);
    return { r, meals, live, minDisc: live.length ? Math.min(...live.map(m => m.discount)) : 1, minPrice: meals.length ? Math.min(...meals.map(m => m.isSaveItem ? m.savePrice : m.originalPrice)) : 0, hasVeg: meals.some(m => m.tags.includes('素')) };
  });
  if (q) list = list.filter(x => x.r.name.includes(q) || x.r.type.includes(q) || x.meals.some(m => m.name.includes(q)));
  if (ui.restFilter === 'save') list = list.filter(x => x.live.length);
  if (ui.restFilter === 'veg') list = list.filter(x => x.hasVeg);
  const sorters = {
    default: () => 0, price: (a, b) => a.minPrice - b.minPrice, discount: (a, b) => a.minDisc - b.minDisc,
    distance: (a, b) => (a.r.distanceM || 999) - (b.r.distanceM || 999), rating: (a, b) => b.r.rating - a.r.rating
  };
  return list.sort(sorters[ui.restSort] || sorters.default);
}
function restListHtml() {
  const list = restListData();
  const q = ui.restSearch.trim();
  if (!list.length) return '<div class="card empty"><span class="e">🔍</span>找不到符合的餐廳或餐點</div>';
  return list.map(x => {
    const hit = q ? x.meals.filter(m => m.name.includes(q)) : [];
    return `<div class="card rest-card" data-action="go" data-href="#/student/restaurant/${x.r.id}" role="link" tabindex="0">
      <div class="rest-emoji">${x.r.emoji}</div>
      <div class="grow"><div class="row between"><b style="font-size:1.05rem">${esc(x.r.name)}</b><span class="small">⭐ ${x.r.rating.toFixed(1)}</span></div>
      <div class="small muted">${esc(x.r.type)}・${esc(x.r.location)}・📍 ${x.r.distanceM || '—'} m</div>
      <div class="row" style="margin-top:6px;gap:6px">
        <span class="tag ${isOpenNow(x.r) ? '' : 'gray'}">${isOpenNow(x.r) ? '營業中' : '休息中'}</span>
        ${x.live.length ? `<span class="tag orange">🔥 惜食 ${x.live.length} 項</span><span class="tag discount">最低 ${discountText(x.minDisc)}</span>` : '<span class="tag gray">目前無惜食</span>'}
        <span class="tag gray">惜食時段 ${esc(x.r.saveTimeStart)}、${esc(x.r.saveTimeStart2)}</span>
      </div>
      ${hit.length ? `<div class="small" style="margin-top:4px">🔍 找到餐點：${hit.map(m => esc(m.name)).join('、')}</div>` : ''}</div></div>`;
  }).join('');
}
/* 校園平面圖（SVG）：餐廳位置 + 惜食數量氣泡 */
function campusMapSvg() {
  const bubbles = DATA.restaurants.filter(r => r.status !== '暫停合作').map(r => {
    const n = DATA.meals.filter(m => m.restaurantId === r.id && isLive(m)).reduce((a, m) => a + m.stockLeft, 0);
    const rad = 16 + Math.min(14, n / 3);
    return `<g class="bubble-g" data-action="go" data-href="#/student/restaurant/${r.id}" role="link" aria-label="${esc(r.name)}">
      <circle cx="${r.mapX}" cy="${r.mapY}" r="${rad}" fill="${n ? '#FF9F43' : '#B9C4BE'}" opacity=".92" stroke="#fff" stroke-width="3"/>
      <text x="${r.mapX}" y="${r.mapY + 6}" text-anchor="middle" font-size="18">${r.emoji}</text>
      <rect x="${r.mapX - 30}" y="${r.mapY + rad + 3}" width="60" height="18" rx="9" fill="#2D3436" opacity=".85"/>
      <text x="${r.mapX}" y="${r.mapY + rad + 16}" text-anchor="middle" font-size="10" fill="#fff" font-weight="700">${esc(r.name)}・${n}份</text></g>`;
  }).join('');
  return `<svg class="campus-map" viewBox="0 0 400 300" role="img" aria-label="校園惜食地圖">
    <rect x="0" y="0" width="400" height="300" fill="none"/>
    <path d="M0 150 H400 M200 0 V300" stroke="#fff" stroke-width="14" opacity=".9"/>
    <path d="M0 150 H400 M200 0 V300" stroke="#D5DED8" stroke-width="1" stroke-dasharray="6 6"/>
    <rect x="20" y="20" width="150" height="100" rx="10" fill="#CFE8D6"/><text x="95" y="40" text-anchor="middle" font-size="11" fill="#4A6B55">第一學生餐廳</text>
    <rect x="230" y="20" width="150" height="100" rx="10" fill="#D9E6F5"/><text x="305" y="112" text-anchor="middle" font-size="11" fill="#4A5F7A">圖書館</text>
    <rect x="230" y="175" width="150" height="105" rx="10" fill="#F5E3CF"/><text x="305" y="272" text-anchor="middle" font-size="11" fill="#7A5E3F">第二學生餐廳</text>
    <rect x="20" y="175" width="150" height="105" rx="10" fill="#E8DDF3"/><text x="95" y="195" text-anchor="middle" font-size="11" fill="#5E4A7A">管理學院</text>
    <circle cx="200" cy="150" r="22" fill="#9BD3AE"/><text x="200" y="154" text-anchor="middle" font-size="10" fill="#2D5A3D">中央廣場</text>
    <circle cx="200" cy="150" r="7" fill="#4A90E2" stroke="#fff" stroke-width="2"><animate attributeName="r" values="6;9;6" dur="1.6s" repeatCount="indefinite"/></circle>
    <text x="200" y="128" text-anchor="middle" font-size="10" fill="#2D3436" font-weight="700">📍 你在這裡</text>
    ${bubbles}</svg>
    <div class="legend" style="margin-top:6px"><span><i style="background:#FF9F43"></i>有惜食（氣泡越大份數越多）</span><span><i style="background:#B9C4BE"></i>目前無惜食</span><span>點氣泡進入餐廳</span></div>`;
}
function pageStudentRestaurants() {
  pageAfter = () => {
    const inp = $('#rest-search');
    inp.oninput = () => { ui.restSearch = inp.value; $('#rest-list').innerHTML = restListHtml(); };
    $('#rest-sort').onchange = e => { ui.restSort = e.target.value; $('#rest-list').innerHTML = restListHtml(); };
  };
  const chip = (k, t) => `<button class="chip ${ui.restFilter === k ? 'active' : ''}" data-action="rest-filter" data-v="${k}">${t}</button>`;
  return studentLayout(`
    <div class="row between"><h2 style="margin:0">🗺️ 找惜食</h2>
      <div class="tabs" style="margin:0;width:auto"><button class="${ui.restView === 'list' ? 'active' : ''}" data-action="rest-view" data-v="list">清單</button><button class="${ui.restView === 'map' ? 'active' : ''}" data-action="rest-view" data-v="map">地圖</button></div></div>
    <input type="search" id="rest-search" placeholder="🔍 搜尋餐廳或餐點名稱（例如：滷味）" value="${esc(ui.restSearch)}" style="margin:12px 0 8px" aria-label="搜尋餐廳或餐點">
    <div class="row between" style="margin-bottom:12px;flex-wrap:nowrap"><div class="chips">${chip('all', '全部')}${chip('save', '🔥 有惜食中')}${chip('veg', '🥦 素食')}</div>
      <select id="rest-sort" style="width:auto;min-height:36px;padding:4px 8px" aria-label="排序">
        ${[['default', '預設排序'], ['discount', '折扣最多'], ['price', '價格低→高'], ['distance', '離我最近'], ['rating', '評分最高']].map(o => `<option value="${o[0]}" ${ui.restSort === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></div>
    ${ui.restView === 'map' ? `<div class="card" style="margin-bottom:14px">${campusMapSvg()}</div>` : ''}
    <div class="stack-gap" id="rest-list">${restListHtml()}</div>
  `, 'restaurants');
}

/* 6.3 餐廳詳細頁 */
function pageStudentRestaurant(id) {
  const r = restaurantOf(id);
  if (!r) return studentLayout('<div class="card empty"><span class="e">🤔</span>找不到這家餐廳 <a href="#/student/restaurants">回餐廳列表</a></div>', 'restaurants');
  const st = me();
  const meals = DATA.meals.filter(m => m.restaurantId === r.id);
  const save = meals.filter(m => m.isSaveItem);
  const normal = meals.filter(m => !m.isSaveItem);
  const fav = st.favoriteRestaurants.includes(r.id);
  const reviews = DATA.orders.filter(o => o.restaurantId === r.id && o.comment).slice(-3).reverse();
  return studentLayout(`
    <a href="#/student/restaurants" class="small">← 回餐廳列表</a>
    <div class="card rest-hero" style="margin-top:8px">
      <div class="row between"><div class="row"><span class="emo">${r.emoji}</span><div><h2 style="margin:0">${esc(r.name)}</h2><div class="small">${esc(r.type)}・⭐ ${r.rating.toFixed(1)}</div></div></div>
      <button class="btn ${fav ? 'red' : 'ghost'} sm" data-action="toggle-fav" data-id="${r.id}">${fav ? '❤️ 已收藏' : '🤍 收藏'}</button></div>
      <div class="small" style="margin-top:8px">📍 ${esc(r.location)}（約 ${r.distanceM || '—'} 公尺）<br>🕒 營業時間 ${esc(r.openHours)}<br>🔥 惜食時段 ${esc(r.saveTimeStart)}–${esc(r.saveTimeEnd)}、${esc(r.saveTimeStart2)}–${esc(r.saveTimeEnd2)}</div>
      ${CONFIG.demoMode ? '<div class="tiny muted" style="margin-top:4px">（示範模式：截止時間依目前時間自動推算）</div>' : ''}
    </div>
    <div class="section-title"><h3>🔥 惜食優惠</h3><span class="small muted">${save.filter(isLive).length} 項供應中</span></div>
    <div class="stack-gap">${save.length ? save.map(m => mealCard(m, { extra: true })).join('') : '<div class="card empty">目前沒有惜食品項</div>'}</div>
    <div class="section-title"><h3>🍽️ 一般餐點</h3></div>
    <div class="stack-gap">${normal.length ? normal.map(m => mealCard(m)).join('') : '<div class="card empty">目前沒有一般餐點</div>'}</div>
    ${reviews.length ? `<div class="section-title"><h3>💬 最新評價</h3></div><div class="card"><ul class="list-plain">${reviews.map(o => `<li><span>${'⭐'.repeat(o.rating || 0)}</span> <span class="small">${esc(o.comment)}</span> <span class="tiny muted">— ${esc(o.mealName)}</span>${replyHtml(o)}</li>`).join('')}</ul></div>` : ''}
    <div style="height:70px"></div>
  `, 'restaurants');
}

/* 6.4 購物車與結帳 */
function pageStudentCart() {
  const st = me();
  const usePts = !!ui.usePoints;
  const s = cartSummary(usePts);
  pageAfter = () => {
    const cb = $('#use-points');
    if (cb) cb.onchange = () => { ui.usePoints = cb.checked; render(); };
    const btn = $('#checkout-btn');
    if (btn) btn.onclick = () => { const pay = ($('input[name=pay]:checked') || {}).value || '學生證餘額'; ui.payMethod = pay; checkout(pay, ui.usePoints); };
  };
  if (!s.items.length) return studentLayout(`<h2>🛒 購物車</h2><div class="card empty"><span class="e">🛒</span>購物車是空的<br><a class="btn" style="margin-top:12px" href="#/student/restaurants">去找惜食</a></div>`, 'cart');
  const pay = ui.payMethod || '學生證餘額';
  return studentLayout(`
    <h2>🛒 購物車與結帳</h2>
    <div class="stack-gap">${s.items.map(c => { const r = restaurantOf(c.meal.restaurantId); const unit = c.meal.isSaveItem ? c.meal.savePrice : c.meal.originalPrice; return `<div class="card row" style="flex-wrap:nowrap">
      <div class="meal-thumb" style="width:56px;height:56px;font-size:1.8rem">${c.meal.emoji}</div>
      <div class="grow"><b>${esc(c.meal.name)}</b>${c.meal.isSaveItem ? ` <span class="tag discount">${discountText(c.meal.discount)}</span>` : ''}<div class="small muted">${esc(r.name)}・$${unit} / 份</div></div>
      <div class="stepper"><button data-action="cart-qty" data-id="${c.mealId}" data-v="-1" aria-label="減少">−</button><b>${c.qty}</b><button data-action="cart-qty" data-id="${c.mealId}" data-v="1" aria-label="增加">＋</button></div>
      <b class="nowrap" style="width:64px;text-align:right">$${unit * c.qty}</b></div>`; }).join('')}</div>
    <div class="card" style="margin-top:14px">
      <div class="row between"><span>小計</span><b>${money(s.total)}</b></div>
      <div class="row between"><span>💰 本次省下</span><b class="up">${money(s.saved)}</b></div>
      <div class="row between"><span>⭐ 本次可得積分</span><b style="color:#C79A00">+${s.points} 點</b></div>
      <div class="tiny muted">惜食消費 ${s.basePts} 點${s.mult > 1 ? ` × 連續 ${s.streakAfter} 天加成 ${s.mult}` : ''}${s.firstRests.length ? `＋首次惜食餐廳 ${s.firstRests.length} 家 × 30 點` : ''}</div>
      <div class="row between"><span>🌍 本次減碳</span><b>${s.carbon.toFixed(1)} kg CO₂e</b></div>
      <hr style="border:0;border-top:1px dashed var(--line)">
      <label class="check"><input type="checkbox" id="use-points" ${usePts ? 'checked' : ''} ${st.points < 100 ? 'disabled' : ''}> 使用積分折抵（100 點 = 10 元，目前 ${num(st.points)} 點）</label>
      ${usePts ? `<div class="row between small"><span>積分折抵（使用 ${num(s.pointsUsed)} 點）</span><b class="down">−${money(s.pointDiscount)}</b></div>` : ''}
      <div class="row between" style="font-size:1.2rem;margin-top:8px"><b>應付金額</b><b style="color:#E8632B">${money(s.pay)}</b></div>
    </div>
    <div class="card" style="margin-top:14px"><b>付款方式（模擬）</b><div style="margin-top:8px">
      ${['學生證餘額', '行動支付', '現場付款'].map(p => `<label class="check" style="display:flex;margin:6px 0"><input type="radio" name="pay" value="${p}" ${pay === p ? 'checked' : ''}> ${p === '學生證餘額' ? '💳' : p === '行動支付' ? '📱' : '💵'} ${p}</label>`).join('')}</div></div>
    <button class="btn orange block" id="checkout-btn" style="margin-top:16px;min-height:52px;font-size:1.1rem">確認下單　${money(s.pay)}</button>
    <p class="tiny muted center" style="margin-top:8px">下單後請於期限內到店出示 QR Code 或取餐碼，逾時未取將扣 20 點。</p>
  `, 'cart');
}

/* 6.5 我的訂單 / 預約取餐 */
function pageStudentOrders() {
  const st = me();
  const mine = DATA.orders.filter(o => o.studentId === st.id).slice().reverse();
  const pending = mine.filter(o => o.status === '待取餐');
  const history = mine.filter(o => o.status !== '待取餐').slice(0, 40);
  const resv = DATA.reservations.filter(r => r.studentId === st.id).slice().reverse();
  const tab = ui.orderTab;
  const statusTag = s => ({ '已取餐': '<span class="tag">已取餐</span>', '已取消': '<span class="tag gray">已取消</span>', '逾時未取': '<span class="tag red">逾時未取</span>', '待取餐': '<span class="tag orange">待取餐</span>' }[s] || s);
  pageAfter = () => {
    $$('[data-rate-form]').forEach(f => {
      f.onsubmit = e => {
        e.preventDefault();
        const o = DATA.orders.find(x => x.id === f.dataset.rateForm);
        const val = parseInt(f.dataset.val || '0', 10);
        if (!val) return toast('請先點選星星評分', 'warn');
        o.rating = val; o.comment = f.querySelector('input').value.trim().slice(0, 60);
        addPoints(st, 5, '給予評價');
        checkBadges(st);
        saveState(); toast('感謝評價！+5 點 ⭐', 'success'); render();
      };
    });
  };
  let body = '';
  if (tab === 'pending') {
    body = pending.length ? pending.map(o => {
      const r = restaurantOf(o.restaurantId);
      const canCancel = o.pickupDeadline - Date.now() > 10 * 60000;
      return `<div class="card center"><div class="row between"><b>${o.mealEmoji} ${esc(o.mealName)} × ${o.quantity}</b>${statusTag(o.status)}</div>
        <div class="small muted" style="text-align:left">${esc(r.name)}・${esc(r.location)}・${fmtTime(o.createdAt)} 下單・${esc(o.paymentMethod)} ${money(o.paidPrice)}</div>
        <div class="qr-box" data-qr="SAVEBITE:${o.id}:${o.pickupCode}" data-size="150" style="margin:12px auto"></div>
        <div class="small muted">取餐碼</div><div class="pickup-code">${o.pickupCode}</div>
        <div style="margin:6px 0">⏳ 取餐期限倒數 <span class="countdown" data-countdown="${o.pickupDeadline}" data-end-text="已逾時"></span></div>
        <button class="btn ghost sm" data-action="cancel-order" data-id="${o.id}" ${canCancel ? '' : 'disabled'}>取消訂單</button>
        ${canCancel ? '' : '<div class="tiny muted">取餐期限前 10 分鐘內無法取消</div>'}</div>`;
    }).join('') : '<div class="card empty"><span class="e">🧾</span>目前沒有待取餐訂單<br><a class="btn" style="margin-top:10px" href="#/student/restaurants">去找惜食</a></div>';
  } else if (tab === 'resv') {
    body = resv.length ? resv.map(rv => { const m = mealOf(rv.mealId); const r = m ? restaurantOf(m.restaurantId) : null; return `<div class="card"><div class="row between"><b>${m ? m.emoji + ' ' + esc(m.name) : '（餐點已下架）'} × ${rv.qty}</b><span class="tag ${rv.status === '預約中' ? 'blue' : rv.status === '已成立' ? '' : 'gray'}">${esc(rv.status)}</span></div>
      <div class="small muted">${r ? esc(r.name) : ''}・惜食時段 ${fmtTime(localISO(new Date(rv.startAt)))} 開始自動成立訂單</div>
      ${rv.status === '預約中' ? `<div class="small">⏳ 距時段開始 <span class="countdown" data-countdown="${rv.startAt}"></span></div><div class="row" style="margin-top:8px"><button class="btn sm" data-action="resv-now" data-id="${rv.id}">⏩ 模擬時段開始（示範）</button><button class="btn ghost sm" data-action="resv-cancel" data-id="${rv.id}">取消預約</button></div>` : ''}</div>`; }).join('')
      : '<div class="card empty"><span class="e">📅</span>還沒有預約。在餐廳頁面的惜食餐點按「📅 預約」，時段開始時會自動成立訂單。</div>';
  } else {
    body = history.length ? history.map(o => `<div class="card"><div class="row between"><b>${o.mealEmoji} ${esc(o.mealName)} × ${o.quantity}</b>${statusTag(o.status)}</div>
      <div class="small muted">${esc((restaurantOf(o.restaurantId) || {}).name || '')}・${fmtTime(o.createdAt)}・${money(o.paidPrice)}${o.savedMoney ? `・省 ${money(o.savedMoney)}` : ''}${o.pointsEarned ? `・+${o.pointsEarned} 點` : ''}</div>
      ${o.status === '已取餐' && !o.rating ? `<form data-rate-form="${o.id}" style="margin-top:8px"><div class="stars" data-stars>${[1, 2, 3, 4, 5].map(i => `<button type="button" data-action="star" data-v="${i}" aria-label="${i} 星">⭐</button>`).join('')}</div>
        <div class="row" style="flex-wrap:nowrap"><input type="text" placeholder="一句話評價（選填）" maxlength="60"><button class="btn sm" type="submit">送出 +5 點</button></div></form>` : ''}
      ${o.rating ? `<div class="small" style="margin-top:4px">${'⭐'.repeat(o.rating)} ${esc(o.comment)}</div>${replyHtml(o)}` : ''}</div>`).join('') : '<div class="card empty">還沒有歷史訂單</div>';
  }
  return studentLayout(`
    <h2>🧾 我的訂單</h2>
    <div class="tabs"><button class="${tab === 'pending' ? 'active' : ''}" data-action="order-tab" data-v="pending">待取餐 ${pending.length ? `(${pending.length})` : ''}</button><button class="${tab === 'resv' ? 'active' : ''}" data-action="order-tab" data-v="resv">預約</button><button class="${tab === 'history' ? 'active' : ''}" data-action="order-tab" data-v="history">歷史訂單</button></div>
    <div class="stack-gap">${body}</div>
  `, 'orders');
}

/* 6.6 任務中心 */
function pageStudentMissions() {
  const st = me();
  const today = todayStr();
  const item = ms => {
    const p = ms.scope ? campaignProgress(st, ms) : missionProgress(st, ms);
    const done = p >= ms.target;
    const claimed = !!DATA.missionClaims[claimKey(st, ms)];
    const pct = Math.min(100, p / ms.target * 100);
    let extra = '';
    if (ms.metric === 'todayEco') extra = `<label class="check small" style="margin-top:6px"><input type="checkbox" data-action="eco-toggle" ${(st.ecoDates || []).includes(today) ? 'checked' : ''}> 我今天有帶環保餐具</label>`;
    if (ms.metric === 'weekInvites') extra = `<button class="btn ghost sm" style="margin-top:6px" data-action="invite">💌 邀請同學</button>`;
    return `<div class="card mission ${done ? 'done' : ''}"><span class="ico">${ms.icon || '🎯'}</span>
      <div class="grow"><div class="row between"><b>${esc(ms.title)}</b><span class="tag yellow">+${ms.rewardPoints} 點</span></div>
      ${ms.desc ? `<div class="small muted">${esc(ms.desc)}</div>` : ''}
      ${ms.scope ? `<div class="tiny muted">${esc(ms.start)} ~ ${esc(ms.end)}${ms.scope === 'campus' ? '・全校共同進度' : ''}</div>` : ''}
      <div class="row" style="flex-wrap:nowrap;margin-top:6px"><div class="progress ${ms.scope === 'campus' ? 'blue lg' : 'yellow'} grow"><i style="width:${pct}%"></i></div><span class="small nowrap">${num(Math.min(p, ms.target))}/${num(ms.target)}</span></div>
      ${extra}</div>
      <button class="btn sm ${claimed ? 'ghost' : 'yellow'}" data-action="claim" data-id="${ms.id}" ${!done || claimed ? 'disabled' : ''}>${claimed ? '已領取' : done ? '領取獎勵' : '進行中'}</button></div>`;
  };
  const activeCampaigns = DATA.campaigns.filter(c => c.end >= today);
  return studentLayout(`
    <div class="row between"><h2 style="margin:0">🎯 任務中心</h2><span class="tag yellow" style="font-size:.9rem">⭐ ${num(st.points)} 點</span></div>
    <div class="section-title"><h3>☀️ 每日任務</h3><span class="tiny muted">每天 00:00 重置</span></div>
    <div class="stack-gap">${DATA.missions.filter(m => m.type === 'daily').map(item).join('')}</div>
    <div class="section-title"><h3>📅 每週任務</h3><button class="btn ghost sm" data-action="next-week">⏭️ 模擬下一週</button></div>
    <p class="tiny muted" style="margin-top:-6px">第 ${DATA.weekNo} 週・自 ${weekStartStr()} 起算（每週一 00:00 重置週榜與週任務）</p>
    <div class="stack-gap">${DATA.missions.filter(m => m.type === 'weekly').map(item).join('')}</div>
    <div class="section-title"><h3>🏅 特殊挑戰 / 校園活動</h3></div>
    <div class="stack-gap">${activeCampaigns.length ? activeCampaigns.map(item).join('') : '<div class="card empty">目前沒有進行中的活動</div>'}</div>
  `, 'missions');
}

/* 6.7 排行榜 */
function pageStudentRanking() {
  const st = me();
  const period = ui.rankPeriod;
  const periodName = { week: '本週', month: '本月', all: '總榜' }[period];
  let body = '';
  if (ui.rankTab === 'personal') {
    const list = ranking(period);
    const myIdx = list.findIndex(x => x.student.id === st.id);
    const top3 = list.slice(0, 3);
    const order = [top3[1], top3[0], top3[2]];
    body = `<div class="podium">${order.map((x, i) => x ? `<div class="p p${[2, 1, 3][i]}"><span class="medal">${['🥈', '🥇', '🥉'][i]}</span><b>${esc(x.student.name)}</b><div class="tiny muted">${esc(x.student.department)}</div><div style="font-weight:900;color:var(--green)">${x.meals} 份</div></div>` : '<div></div>').join('')}</div>
      <div class="card" style="padding:4px 8px">${list.slice(3, 20).map((x, i) => `<div class="rank-row ${x.student.id === st.id ? 'me' : ''}"><span class="no">${i + 4}</span><div class="grow"><b>${esc(x.student.name)}</b> <span class="tiny muted">${esc(x.student.department)}</span></div><span class="small">${x.meals} 份・${x.carbon.toFixed(1)} kg</span></div>`).join('')}</div>
      <div class="card rank-row me my-rank"><span class="no">${myIdx + 1}</span><div class="grow"><b>我（${esc(st.name)}）</b><div class="tiny muted">${periodName}第 ${myIdx + 1} 名${myIdx > 0 ? `，再救 ${list[myIdx - 1].meals - list[myIdx].meals + 1} 份可超越前一名` : '，保持領先！'}</div></div><b>${list[myIdx].meals} 份</b></div>`;
  } else {
    const list = deptRanking(period);
    const myDept = list.findIndex(d => d.name === st.department);
    body = `<p class="tiny muted">以「系所平均每人惜食份數」計算，避免大系占優勢。</p>
      <div class="podium">${[list[1], list[0], list[2]].map((d, i) => d ? `<div class="p p${[2, 1, 3][i]}"><span class="medal">${['🥈', '🥇', '🥉'][i]}</span><b>${esc(d.name)}</b><div style="font-weight:900;color:var(--green)">${d.avg.toFixed(1)} 份/人</div><div class="tiny muted">${d.count} 人共 ${d.total} 份</div></div>` : '<div></div>').join('')}</div>
      <div class="card" style="padding:4px 8px">${list.slice(3).map((d, i) => `<div class="rank-row ${d.name === st.department ? 'me' : ''}"><span class="no">${i + 4}</span><div class="grow"><b>${esc(d.name)}</b></div><span class="small">${d.avg.toFixed(1)} 份/人（${d.total} 份）</span></div>`).join('')}</div>
      <div class="card rank-row me my-rank"><span class="no">${myDept + 1}</span><div class="grow"><b>我的系所：${esc(st.department)}</b></div><b>${list[myDept].avg.toFixed(1)} 份/人</b></div>`;
  }
  return studentLayout(`
    <h2>🏆 排行榜</h2>
    <div class="tabs"><button class="${ui.rankTab === 'personal' ? 'active' : ''}" data-action="rank-tab" data-v="personal">個人榜</button><button class="${ui.rankTab === 'dept' ? 'active' : ''}" data-action="rank-tab" data-v="dept">系所榜</button></div>
    <div class="chips" style="margin-bottom:6px">${[['week', '本週'], ['month', '本月'], ['all', '總榜']].map(p => `<button class="chip ${period === p[0] ? 'active' : ''}" data-action="rank-period" data-v="${p[0]}">${p[1]}</button>`).join('')}</div>
    ${body}
  `, 'ranking');
}

/* 6.8 兌換商城 + 公益捐餐 */
function pageStudentShop() {
  const st = me();
  const vouchers = DATA.vouchers.filter(v => v.studentId === st.id).slice().reverse();
  return studentLayout(`
    <div class="card hello-card"><div class="row between"><div><div class="small">我的積分</div><div class="pts">${num(st.points)} <span style="font-size:1rem">點</span></div></div><span style="font-size:2.6rem">🎁</span></div></div>
    <div class="section-title"><h3>🛍️ 兌換商城</h3><span class="tiny muted">100 點 = 10 元</span></div>
    <div class="grid grid-2">${DATA.rewards.map(rw => {
      const lack = rw.cost - st.points;
      const out = rw.stock <= 0;
      return `<div class="card reward-card"><span class="emo">${rw.emoji}</span><b>${esc(rw.name)}</b><span class="tiny muted">${esc(rw.provider)}・剩 ${rw.stock >= 999 ? '不限' : rw.stock} 份</span><span class="cost">⭐ ${num(rw.cost)} 點</span>
        <button class="btn sm ${rw.isDonation ? 'red' : 'yellow'}" data-action="redeem" data-id="${rw.id}" ${out || lack > 0 ? 'disabled' : ''}>${out ? '已兌換完畢' : lack > 0 ? `還差 ${num(lack)} 點` : rw.isDonation ? '💝 捐出' : '兌換'}</button></div>`;
    }).join('')}</div>
    <div class="section-title"><h3>💝 公益捐餐（待用餐）</h3></div>
    <div class="card"><p class="small">把一份惜食餐點捐給經濟需要協助的同學，由學務處媒合發放。捐贈者可獲得「公益之心」徽章。</p>
      <div class="row"><button class="btn red sm" data-action="donate" data-method="積分" ${st.points < 300 ? 'disabled' : ''}>用 300 點捐 1 份</button><button class="btn ghost sm" data-action="donate" data-method="金額">捐 50 元（模擬付款）</button></div>
      <div class="tiny muted" style="margin-top:6px">全校累計已捐出 ${num(DATA.donations.reduce((a, d) => a + d.meals, 0))} 份待用餐・我捐了 ${st.donations || 0} 份</div></div>
    <div class="section-title"><h3>🎫 我的票券</h3></div>
    <div class="stack-gap">${vouchers.length ? vouchers.map(v => `<div class="card row" style="flex-wrap:nowrap"><div class="qr-box" data-qr="SAVEBITE-VOUCHER:${v.id}:${v.code}" data-size="84"></div>
      <div class="grow"><b>${v.emoji} ${esc(v.name)}</b><div class="small muted">兌換碼 <b style="letter-spacing:.15em">${v.code}</b></div><div class="tiny muted">${fmtTime(v.createdAt)} 兌換・${v.used ? '已使用' : '未使用'}</div></div>
      ${v.used ? '<span class="tag gray">已使用</span>' : `<button class="btn ghost sm" data-action="use-voucher" data-id="${v.id}">標記已使用</button>`}</div>`).join('') : '<div class="card empty"><span class="e">🎫</span>還沒有兌換任何獎勵</div>'}</div>
  `, 'shop');
}

/* 6.9 個人頁 */
function pageStudentProfile() {
  const st = me();
  const lv = levelOf(st.totalPointsEarned);
  const s = studentStats(st.id);
  const p = st.preferences;
  const allAllergens = ['麩質', '大豆', '蛋', '奶類', '魚類', '花生', '芝麻'];
  const groups = DATA.groups.filter(g => g.members.includes(st.id));
  pageAfter = () => {
    $('#pref-form').onsubmit = e => {
      e.preventDefault();
      p.vegetarian = $('#pf-veg').checked;
      p.spicy = $('#pf-spicy').checked;
      p.budget = Math.max(20, parseInt($('#pf-budget').value, 10) || 80);
      p.allergens = $$('[name=pf-allergen]:checked').map(x => x.value);
      st.notifyFavorites = $('#pf-notify').checked;
      saveState();
      toast('偏好已更新，AI 推薦會跟著調整 🤖', 'success');
      render();
    };
    $('#pf-budget').oninput = e => { $('#pf-budget-out').textContent = e.target.value; };
  };
  return studentLayout(`
    <div class="card center">
      <div style="font-size:3.4rem">${lv.icon}</div><h2 style="margin:0">${esc(st.name)}</h2>
      <div class="small muted">${esc(st.department)} ${st.grade} 年級・${esc(st.account)}</div>
      <div style="margin:8px 0"><span class="tag yellow" style="font-size:.95rem">Lv${lv.level} ${lv.title}</span></div>
      <div class="progress yellow lg"><i style="width:${Math.round(lv.progress * 100)}%"></i></div>
      <div class="tiny muted" style="margin-top:4px">累計 ${num(st.totalPointsEarned)} 點${lv.next ? `・距 Lv${lv.next.level}「${lv.next.title}」還差 ${num(lv.next.min - st.totalPointsEarned)} 點` : '・已達最高等級'}</div>
      <div class="row" style="justify-content:center;margin-top:10px"><a class="btn ghost sm" href="#/student/orders">🧾 我的訂單</a><a class="btn ghost sm" href="#/student/shop">🎫 我的票券</a><a class="btn ghost sm" href="#/student/groups">🤝 我的揪團 ${groups.length ? `(${groups.length})` : ''}</a></div>
    </div>
    <div class="section-title"><h3>🌍 我的永續成就</h3></div>
    <div class="card"><div class="impact">
      <div><div class="n"><span data-count="${s.meals}">0</span></div><div class="small muted">救下餐點（份）</div></div>
      <div><div class="n"><span data-count="${s.saved}">0</span></div><div class="small muted">省下金額（元）</div></div>
      <div><div class="n"><span data-count="${s.carbon.toFixed(1)}" data-dec="1">0</span></div><div class="small muted">減少碳排（kg）</div></div></div>
      <div class="equiv"><div>🌳 等於種了 <b>${(s.carbon / CONFIG.treeKgPerYear).toFixed(1)}</b> 棵樹（一年吸碳量）</div><div>🚗 等於少開車 <b>${num(Math.round(s.carbon / CONFIG.carKgPerKm))}</b> 公里</div></div>
      <p class="tiny muted" style="margin:8px 0 0">換算：1 棵樹一年約吸收 12 kg CO₂；汽車每公里約排放 0.2 kg CO₂（示意數據）</p></div>
    <div class="section-title"><h3>🏅 徽章牆</h3><span class="small muted">${st.badges.length}/${DATA.badges.length}</span></div>
    <div class="badge-wall">${DATA.badges.map(b => { const has = st.badges.includes(b.name); return `<div class="badge ${has ? '' : 'locked'}" title="${esc(b.condition)}"><span class="bi">${b.icon}</span><b>${esc(b.name)}</b><small>${has ? '已獲得' : esc(b.condition)}</small></div>`; }).join('')}</div>
    <div class="section-title"><h3>⚙️ 偏好設定</h3><span class="ai-badge">影響 AI 推薦</span></div>
    <form class="card" id="pref-form">
      <label class="check"><input type="checkbox" id="pf-veg" ${p.vegetarian ? 'checked' : ''}> 🥦 我吃素</label>
      <label class="check"><input type="checkbox" id="pf-spicy" ${p.spicy ? 'checked' : ''}> 🌶️ 我喜歡吃辣</label>
      <label class="field" style="margin-top:10px"><span>💰 每餐預算：<b id="pf-budget-out">${p.budget}</b> 元</span><input type="range" id="pf-budget" min="20" max="200" step="5" value="${p.budget}"></label>
      <div class="small" style="margin-bottom:4px">⚠️ 過敏原（推薦時會排除）</div>
      <div>${allAllergens.map(a => `<label class="check small"><input type="checkbox" name="pf-allergen" value="${a}" ${(p.allergens || []).includes(a) ? 'checked' : ''}> ${a}</label>`).join('')}</div>
      <div class="small" style="margin:10px 0 4px">🔔 通知設定</div>
      <label class="check small"><input type="checkbox" id="pf-notify" ${st.notifyFavorites !== false ? 'checked' : ''}> 最愛餐廳上架惜食時通知我</label>
      <div class="small muted" style="margin-top:4px">❤️ 收藏的餐廳：${st.favoriteRestaurants.map(id => restaurantOf(id)).filter(Boolean).map(r => esc(r.name)).join('、') || '尚無'}</div>
      <button class="btn block" type="submit" style="margin-top:12px">儲存偏好</button>
    </form>
    <button class="btn ghost block" data-action="logout" style="margin-top:14px">登出</button>
  `, 'profile');
}

/* 12-2 惜食揪團 */
function pageStudentGroups() {
  const st = me();
  const list = DATA.groups.slice().reverse();
  return studentLayout(`
    <h2>🤝 惜食揪團</h2>
    <div class="card" style="background:var(--orange-soft);border:0"><b>怎麼玩？</b><p class="small" style="margin:4px 0 0">在餐廳頁面的惜食餐點按「🤝 揪團 9 折」發起，湊滿 4 人成團，惜食價再打 9 折，參加者各得 +20 點！</p></div>
    <div class="stack-gap" style="margin-top:14px">${list.length ? list.map(g => {
      const m = mealOf(g.mealId); const r = m ? restaurantOf(m.restaurantId) : null;
      const joined = g.members.includes(st.id);
      return `<div class="card"><div class="row between"><b>${m ? m.emoji + ' ' + esc(m.name) : '餐點'}</b><span class="tag ${g.status === '揪團中' ? 'orange' : ''}">${esc(g.status)}</span></div>
        <div class="small muted">${r ? esc(r.name) : ''}・揪團價 $${m ? Math.round(m.savePrice * 0.9) : '-'}（原惜食價 $${m ? m.savePrice : '-'}）・發起人 ${esc((studentOf(g.creatorId) || {}).name || '')}</div>
        <div class="row" style="margin:8px 0;flex-wrap:nowrap"><div class="progress grow"><i style="width:${g.members.length / g.target * 100}%"></i></div><span class="small">${g.members.length}/${g.target} 人</span></div>
        <div class="small">👥 ${g.members.map(id => esc((studentOf(id) || {}).name || '')).join('、')}</div>
        ${g.status === '揪團中' ? `<div class="row" style="margin-top:8px">
          ${joined ? `<button class="btn ghost sm" data-action="group-share" data-id="${g.id}">📤 分享揪團連結</button><button class="btn sm" data-action="group-sim" data-id="${g.id}">🤖 模擬同學加入</button>` : `<button class="btn sm" data-action="group-join" data-id="${g.id}">加入揪團</button>`}</div>` : ''}</div>`;
    }).join('') : '<div class="card empty"><span class="e">🤝</span>目前沒有揪團，到餐廳頁面發起一個吧！</div>'}</div>
  `, 'groups');
}

/* =====================================================================
 * G-3. 學餐供應方（店家）端
 * ===================================================================== */
function unseenVendorOrders(rid) {
  const seen = DATA.vendorSeen[rid] || [];
  return DATA.orders.filter(o => o.restaurantId === rid && o.status === '待取餐' && !seen.includes(o.id));
}
function kpiCard(cls, icon, label, valueHtml, sub) {
  return `<div class="card kpi ${cls}"><span class="ico">${icon}</span><div class="lab">${label}</div><div class="val">${valueHtml}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}
/* 套用折扣（AI 建議一鍵套用） */
function applyDiscount(meal, d, price) {
  const wasSave = meal.isSaveItem;
  meal.discount = d;
  meal.savePrice = price;
  meal.isSaveItem = true;
  if (!meal.deadlineAt) refreshDemoDeadlines();
  if (!wasSave) notifyFavorites(meal);
  saveState();
}

/* 7.1 店家儀表板 */
function pageVendorDashboard() {
  const rid = myRestaurantId();
  const r = restaurantOf(rid);
  const k = vendorKpi(rid);
  const rows = DATA.dailyWaste.filter(x => x.restaurantId === rid).slice(-7);
  pageAfter = () => {
    makeChart('ch-week', {
      type: 'bar',
      data: {
        labels: rows.map(x => x.date.slice(5) + ' ' + AI.weekdayName[x.dayOfWeek].slice(1)),
        datasets: [
          { type: 'line', label: '備餐量', data: rows.map(x => x.prepared), borderColor: '#2D3436', backgroundColor: '#2D3436', borderDash: [5, 4], pointRadius: 3, tension: .3, order: 0 },
          { label: '一般售出', data: rows.map(x => x.sold), backgroundColor: '#3BAA6E', stack: 's', order: 1 },
          { label: '惜食售出', data: rows.map(x => x.savedBySaveBite), backgroundColor: '#FF9F43', stack: 's', order: 1 },
          { label: '浪費', data: rows.map(x => x.wasted), backgroundColor: '#E8594A', stack: 's', order: 1 }
        ]
      },
      options: { scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, title: { display: true, text: '份' } } } }
    });
    const hours = []; for (let h = 10; h <= 20; h++) hours.push(h);
    const recent = ordersWhere({ restaurantId: rid, since: daysAgoStr(7), saveOnly: true });
    const todayO = ordersWhere({ restaurantId: rid, since: todayStr() });
    makeChart('ch-hour', {
      type: 'line',
      data: {
        labels: hours.map(h => h + ':00'),
        datasets: [
          { label: '近 7 天平均（惜食份數）', data: hours.map(h => +(sumQty(recent.filter(o => new Date(o.createdAt).getHours() === h)) / 7).toFixed(1)), borderColor: '#FF9F43', backgroundColor: 'rgba(255,159,67,.18)', fill: true, tension: .35 },
          { label: '今天', data: hours.map(h => sumQty(todayO.filter(o => new Date(o.createdAt).getHours() === h))), borderColor: '#4A90E2', backgroundColor: '#4A90E2', tension: .35 }
        ]
      },
      options: { scales: { y: { beginAtZero: true } } }
    });
  };
  return deskLayout('vendor', `
    <div class="page-head"><h2>📊 ${esc(r.name)} 儀表板</h2><span class="muted small">${todayStr()}・${AI.weekdayName[new Date().getDay()]}・天氣 ${todayContext().weather}</span></div>
    <div class="grid grid-3">
      ${kpiCard('green', '💰', '今日營收', `<span data-count="${k.revenue}" data-prefix="$">0</span>`, `其中惜食 ${money(k.saveRevenue)}`)}
      ${kpiCard('orange', '🔥', '惜食售出份數', `<span data-count="${k.saveSold}">0</span> 份`, `待取餐 ${k.pending} 筆`)}
      ${kpiCard('blue', '📦', '剩餘庫存', `<span data-count="${k.stockLeft}">0</span> 份`, `今日備餐 ${k.stockTotal} 份`)}
      ${kpiCard(k.wasteRate < 0.08 ? 'green' : 'red', '🗑️', '剩食率（近 7 天）', `<span data-count="${(k.wasteRate * 100).toFixed(1)}" data-dec="1">0</span>%`, `永續評級 ${sustainGrade(k.wasteRate)}`)}
      ${kpiCard('yellow', '✨', '透過平台多賺的收入', `<span data-count="${k.saveRevenue}" data-prefix="$">0</span>`, '原本會被丟掉的餐點變現')}
      ${kpiCard('green', '🌍', '本週減碳量', `<span data-count="${k.weekCarbon.toFixed(1)}" data-dec="1">0</span> kg`, `≈ ${(k.weekCarbon / CONFIG.treeKgPerYear).toFixed(1)} 棵樹一年吸碳量`)}
    </div>
    <div class="card ai-card" style="margin-top:14px"><div class="card-title"><h3>AI 今日小結</h3><span class="ai-badge">🤖 AI 分析</span></div>
      <div class="ai-text">${esc(AI.dailySummary(rid))}</div>
      <div class="row" style="margin-top:10px"><a class="btn sm" href="#/vendor/ai">前往 AI 智慧中心 →</a><a class="btn ghost sm" href="#/vendor/orders">查看訂單（${k.pending} 筆待取餐）</a></div></div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card"><div class="card-title"><h3>近 7 天備餐 / 售出 / 惜食 / 浪費</h3></div>${rows.length ? '<div class="chart-box"><canvas id="ch-week"></canvas></div>' : '<div class="empty">尚無歷史資料（新加入的餐廳累積幾天後就會出現）</div>'}</div>
      <div class="card"><div class="card-title"><h3>時段銷售（惜食）</h3></div><div class="chart-box"><canvas id="ch-hour"></canvas></div></div>
    </div>
  `, 'dashboard');
}

/* 7.2 餐點管理 */
function pageVendorMeals() {
  const rid = myRestaurantId();
  const meals = DATA.meals.filter(m => m.restaurantId === rid);
  return deskLayout('vendor', `
    <div class="page-head"><h2>🍱 餐點管理</h2><div class="row"><button class="btn ghost" data-action="blind-box">🎁 上架驚喜盲盒</button><button class="btn orange" data-action="meal-edit" data-id="">＋ 新增餐點</button></div></div>
    <div class="card table-wrap"><table>
      <thead><tr><th>餐點</th><th class="num">原價</th><th class="num">備餐量</th><th>剩餘（快速調整）</th><th>惜食</th><th class="num">惜食價</th><th>截止</th><th>操作</th></tr></thead>
      <tbody>${meals.map(m => `<tr>
        <td><b>${m.emoji} ${esc(m.name)}</b><div class="tiny muted">${esc(m.category)}・${m.tags.map(esc).join('、')}</div></td>
        <td class="num">$${m.originalPrice}</td>
        <td class="num">${m.stockTotal}</td>
        <td><div class="stepper"><button data-action="stock" data-id="${m.id}" data-v="-1" aria-label="減少">−</button><b>${m.stockLeft}</b><button data-action="stock" data-id="${m.id}" data-v="1" aria-label="增加">＋</button></div></td>
        <td><label class="switch" title="設為惜食品項"><input type="checkbox" data-action="toggle-save" data-id="${m.id}" ${m.isSaveItem ? 'checked' : ''}><span></span></label></td>
        <td class="num">${m.isSaveItem ? `<b style="color:#E8632B">$${m.savePrice}</b> <span class="tag discount">${discountText(m.discount)}</span>` : '—'}</td>
        <td class="nowrap">${m.isSaveItem && m.availableUntil ? esc(m.availableUntil) : '—'}</td>
        <td><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="btn sm" style="background:linear-gradient(135deg,#7B61FF,#4A90E2)" data-action="ai-discount" data-id="${m.id}">🤖 AI 建議折扣</button><button class="btn ghost sm" data-action="meal-edit" data-id="${m.id}">編輯</button><button class="btn ghost sm" data-action="meal-delete" data-id="${m.id}">刪除</button></div></td>
      </tr>`).join('') || '<tr><td colspan="8" class="empty">還沒有餐點，按「新增餐點」開始吧</td></tr>'}</tbody></table></div>
    <p class="tiny muted">💡 打開「惜食」開關即設為惜食品項（預設 5 折），學生端會立即看到，並通知收藏本店的學生。</p>
  `, 'meals');
}
/* 新增 / 編輯餐點表單 */
function openMealForm(id) {
  const rid = myRestaurantId();
  const m = id ? mealOf(id) : { name: '', category: '便當', originalPrice: 80, stockTotal: 20, stockLeft: 20, isSaveItem: false, discount: 0.5, calories: 600, tags: [], allergens: [], emoji: '🍱', carbSavedKg: 1.2 };
  const emojis = ['🍱', '🍛', '🍜', '🥗', '🍞', '🍗', '🍖', '🐟', '🥪', '🌯', '🥐', '🍰', '🍝', '🥟', '🍙', '🍲', '🎁'];
  openModal(`<div class="modal-head"><h3>${id ? '編輯餐點' : '新增餐點'}</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <form id="meal-form">
      <label class="field"><span>餐點名稱</span><input type="text" id="mf-name" value="${esc(m.name)}" required maxlength="20"></label>
      <div class="grid grid-2">
        <label class="field"><span>類別</span><input type="text" id="mf-cat" value="${esc(m.category)}"></label>
        <label class="field"><span>圖示</span><select id="mf-emoji">${emojis.map(e => `<option ${e === m.emoji ? 'selected' : ''}>${e}</option>`).join('')}</select></label>
        <label class="field"><span>原價（元）</span><input type="number" id="mf-price" min="10" value="${m.originalPrice}" required></label>
        <label class="field"><span>備餐量（份）</span><input type="number" id="mf-total" min="0" value="${m.stockTotal}" required></label>
        <label class="field"><span>剩餘份數</span><input type="number" id="mf-left" min="0" value="${m.stockLeft}" required></label>
        <label class="field"><span>熱量（大卡）</span><input type="number" id="mf-cal" min="0" value="${m.calories}"></label>
        <label class="field"><span>標籤（逗號分隔）</span><input type="text" id="mf-tags" value="${esc(m.tags.join(','))}" placeholder="素,辣,熱銷"></label>
        <label class="field"><span>過敏原（逗號分隔）</span><input type="text" id="mf-all" value="${esc(m.allergens.join(','))}" placeholder="麩質,蛋"></label>
        <label class="field"><span>預估減碳（kg）</span><input type="number" id="mf-carb" min="0" step="0.1" value="${m.carbSavedKg}"></label>
        <label class="field"><span>惜食折扣（0.3~0.9）</span><input type="number" id="mf-disc" min="0.3" max="0.9" step="0.1" value="${m.isSaveItem ? m.discount : 0.5}"></label>
      </div>
      <label class="check"><input type="checkbox" id="mf-save" ${m.isSaveItem ? 'checked' : ''}> 設為惜食品項</label>
      <div class="error-text" id="mf-err"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-action="close-modal">取消</button><button class="btn orange" type="submit">儲存</button></div>
    </form>`, { wide: true });
  $('#meal-form').onsubmit = e => {
    e.preventDefault();
    const split = s => s.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
    const price = parseInt($('#mf-price').value, 10), total = parseInt($('#mf-total').value, 10), left = parseInt($('#mf-left').value, 10);
    const disc = Math.min(0.9, Math.max(0.3, parseFloat($('#mf-disc').value) || 0.5));
    if (left > total) { $('#mf-err').textContent = '剩餘份數不能大於備餐量'; return; }
    const target = id ? m : { id: 'M' + String(Date.now()).slice(-6), restaurantId: rid, avgDailySold: Math.max(5, Math.round(total * 0.8)), sellThrough: 0.8, deadlineAt: null, availableUntil: '' };
    const wasSave = !!target.isSaveItem;
    Object.assign(target, {
      name: $('#mf-name').value.trim(), category: $('#mf-cat').value.trim() || '其他', emoji: $('#mf-emoji').value, originalPrice: price,
      stockTotal: total, stockLeft: left, calories: parseInt($('#mf-cal').value, 10) || 0, tags: split($('#mf-tags').value), allergens: split($('#mf-all').value),
      carbSavedKg: parseFloat($('#mf-carb').value) || 1, isSaveItem: $('#mf-save').checked, discount: $('#mf-save').checked ? disc : 1,
      savePrice: $('#mf-save').checked ? Math.round(price * disc) : price, costPrice: Math.round(price * 0.35)
    });
    if (!id) DATA.meals.push(target);
    refreshDemoDeadlines();
    if (target.isSaveItem && !wasSave) notifyFavorites(target);
    saveState(); closeModal(); render();
    toast(id ? '餐點已更新' : '已新增餐點 🎉', 'success');
  };
}
/* AI 建議折扣彈窗 */
function openAIDiscount(id) {
  const m = mealOf(id);
  const s = AI.suggestDiscount(m, minutesUntil(m.deadlineAt));
  openModal(`<div class="modal-head"><h3>🤖 AI 建議折扣</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div class="row"><span style="font-size:2.4rem">${m.emoji}</span><div><b>${esc(m.name)}</b><div class="small muted">原價 $${m.originalPrice}・剩 ${m.stockLeft}/${m.stockTotal} 份・目前 ${m.isSaveItem ? discountText(m.discount) + ' $' + m.savePrice : '未設惜食'}</div></div></div>
    <div class="compare" style="margin:14px 0"><div class="box"><span class="small muted">建議折扣</span><b style="color:#E8632B">${discountText(s.discount)}</b><span class="small">$${s.savePrice}</span></div><div class="box after"><span class="small muted">預估多賣 / 多收</span><b>${s.extraSold} 份</b><span class="small">+${money(s.extraRevenue)}</span></div></div>
    <div class="ai-text small"><span class="ai-badge">🤖 AI 分析</span><br>${esc(s.reason)}</div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-action="close-modal">先不要</button><button class="btn orange" id="apply-ai">✨ 一鍵套用</button></div>`);
  $('#apply-ai').onclick = () => { applyDiscount(m, s.discount, s.savePrice); closeModal(); render(); toast(`已套用 ${discountText(s.discount)}：${esc(m.name)} $${s.savePrice}`, 'success'); confetti(40); };
}

/* 7.3 訂單與取餐核銷 */
function pageVendorOrders() {
  const rid = myRestaurantId();
  const unseen = unseenVendorOrders(rid).map(o => o.id);
  const f = ui.vendorOrderFilter;
  let list = DATA.orders.filter(o => o.restaurantId === rid).slice().reverse();
  if (f !== 'all') list = list.filter(o => o.status === f);
  list = list.slice(0, 60);
  pageAfter = () => {
    if (unseen.length) { beep(); toast(`🛎️ 有 ${unseen.length} 筆新訂單！`, 'warn'); }
    DATA.vendorSeen[rid] = (DATA.vendorSeen[rid] || []).concat(unseen);
    saveState();
    $('#verify-form').onsubmit = e => { e.preventDefault(); if (verifyPickup(rid, $('#verify-code').value)) render(); };
  };
  const counts = s => DATA.orders.filter(o => o.restaurantId === rid && o.status === s).length;
  const statusTag = s => ({ '已取餐': '<span class="tag">已取餐</span>', '已取消': '<span class="tag gray">已取消</span>', '逾時未取': '<span class="tag red">逾時未取</span>', '待取餐': '<span class="tag orange">待取餐</span>' }[s]);
  return deskLayout('vendor', `
    <div class="page-head"><h2>🧾 訂單與取餐核銷</h2>${typeof liveOrdersBarHtml === 'function' ? liveOrdersBarHtml() : ''}</div>
    <div class="card" style="margin-bottom:14px"><div class="card-title"><h3>📷 掃描 QR / 輸入取餐碼核銷</h3><span class="tiny muted">雛形：輸入學生出示的 4 碼取餐碼即可</span></div>
      <form class="verify-box" id="verify-form"><input type="text" id="verify-code" maxlength="4" placeholder="例如 A7K3" aria-label="取餐碼" autocomplete="off"><button class="btn orange" type="submit">✅ 核銷取餐</button></form></div>
    <div class="chips" style="margin-bottom:10px">${[['all', '全部'], ['待取餐', `待取餐 (${counts('待取餐')})`], ['已取餐', '已取餐'], ['逾時未取', `逾時未取 (${counts('逾時未取')})`], ['已取消', '已取消']].map(x => `<button class="chip ${f === x[0] ? 'active' : ''}" data-action="vorder-filter" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>
    <div class="card table-wrap"><table>
      <thead><tr><th>下單時間</th><th>取餐碼</th><th>餐點</th><th class="num">數量</th><th class="num">金額</th><th>學生</th><th>狀態</th><th>操作</th></tr></thead>
      <tbody>${list.map(o => `<tr class="${o.status === '逾時未取' ? 'overdue' : ''} ${unseen.includes(o.id) ? 'flash' : ''}">
        <td class="nowrap">${fmtTime(o.createdAt)}${unseen.includes(o.id) ? ' <span class="tag red">NEW</span>' : ''}</td>
        <td><b style="letter-spacing:.12em">${o.pickupCode}</b></td>
        <td>${o.mealEmoji} ${esc(o.mealName)}${o.isSave ? ' <span class="tag orange">惜食</span>' : ''}</td>
        <td class="num">${o.quantity}</td><td class="num">$${o.paidPrice}</td>
        <td>${esc((studentOf(o.studentId) || {}).name || '')}</td>
        <td>${statusTag(o.status)}${o.status === '待取餐' ? `<div class="tiny countdown" data-countdown="${o.pickupDeadline}" data-end-text="已逾時"></div>` : ''}</td>
        <td>${o.status === '待取餐' ? `<button class="btn sm" data-action="verify-row" data-code="${o.pickupCode}">核銷</button>` : o.status === '逾時未取' ? (o.relisted ? '<span class="tiny muted">已重新上架</span>' : `<button class="btn orange sm" data-action="relist" data-id="${o.id}">重新上架</button>`) : ''}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="empty">沒有符合的訂單</td></tr>'}</tbody></table></div>
  `, 'orders');
}

/* 7.4 AI 智慧中心 */
function pageVendorAI() {
  const rid = myRestaurantId();
  if (!ui.aiCtx || ui.aiCtx.rid !== rid) ui.aiCtx = Object.assign({ rid }, todayContext());
  const ctx = ui.aiCtx;
  const f = AI.forecastWaste(rid, new Date(), ctx);
  const series = AI.forecastSeries(rid, 14);
  const meals = DATA.meals.filter(m => m.restaurantId === rid && m.stockLeft > 0);
  const disc = meals.map(m => ({ m, s: AI.suggestDiscount(m, minutesUntil(m.deadlineAt)) }));
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tctx = todayContext(tomorrow);
  const prep = AI.prepSuggestion(rid, tomorrow, tctx);
  const cause = AI.wasteCauseAnalysis(rid);
  pageAfter = () => {
    $('#ai-weather').onchange = e => { ctx.weather = e.target.value; render(); };
    $('#ai-event').onchange = e => { ctx.event = e.target.value; render(); };
    if (series.labels.length) makeChart('ch-forecast', {
      type: 'line',
      data: { labels: series.labels, datasets: [
        { label: '實際需求（售出＋惜食）', data: series.actual, borderColor: '#3BAA6E', backgroundColor: '#3BAA6E', tension: .3 },
        { label: 'AI 預測', data: series.predicted, borderColor: '#7B61FF', backgroundColor: '#7B61FF', borderDash: [6, 4], tension: .3 }
      ] },
      options: { scales: { y: { beginAtZero: false, title: { display: true, text: '份' } } } }
    });
    if (cause.byWeekday.length) makeChart('ch-weekday', {
      type: 'bar',
      data: { labels: cause.byWeekday.map(x => x.label), datasets: [{ label: '剩食率 %', data: cause.byWeekday.map(x => +(x.rate * 100).toFixed(1)), backgroundColor: cause.byWeekday.map(x => x.rate > cause.avgRate ? '#E8594A' : '#3BAA6E'), borderRadius: 6 }] },
      options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
  };
  return deskLayout('vendor', `
    <div class="page-head"><h2>🤖 AI 智慧中心</h2><span class="ai-badge">🤖 AI 分析・雛形以規則＋統計模擬</span></div>

    <div class="card ai-card"><div class="card-title"><h3>① 剩食預測（今日）</h3>
      <div class="row small">天氣 <select id="ai-weather" style="width:auto;min-height:34px">${['晴', '陰', '雨'].map(w => `<option ${ctx.weather === w ? 'selected' : ''}>${w}</option>`).join('')}</select>
      校園活動 <select id="ai-event" style="width:auto;min-height:34px">${[['', '無'], ['期末考週', '考試週'], ['連假前', '連假前']].map(e => `<option value="${e[0]}" ${ctx.event === e[0] ? 'selected' : ''}>${e[1]}</option>`).join('')}</select></div></div>
      <div class="grid grid-4">
        ${kpiCard('blue', '👥', '預估來客', `${num(f.demand)} 份`, `一般備餐約 ${num(f.prepared)} 份`)}
        ${kpiCard(f.wasteRate < 0.08 ? 'green' : 'red', '🗑️', '預估剩食率', `${(f.wasteRate * 100).toFixed(1)}%`, `約 ${f.waste} 份`)}
        ${kpiCard('yellow', '🎯', '信心度', `${Math.round(f.confidence * 100)}%`, series.labels.length ? `近 14 天平均誤差 ${(series.mape * 100).toFixed(1)}%` : '資料累積中')}
        ${kpiCard('orange', '📦', '目前剩餘', `${num(meals.reduce((a, m) => a + m.stockLeft, 0))} 份`, `${meals.length} 道餐點`)}
      </div>
      <div class="ai-text small" style="margin-top:12px">📝 ${esc(f.reason)}（公式：同星期移動平均 × 天氣係數〔雨 0.88、晴 1.0〕× 活動係數〔考試週 1.1、連假前 0.7〕）</div>
      <div class="grid grid-2" style="margin-top:12px">
        <div><b class="small">各餐點預估惜食時段結束時剩餘</b><table style="margin-top:6px"><thead><tr><th>餐點</th><th class="num">目前剩餘</th><th class="num">預估剩餘</th></tr></thead><tbody>${f.perMeal.map(x => `<tr><td>${x.meal.emoji} ${esc(x.meal.name)}</td><td class="num">${x.meal.stockLeft}</td><td class="num ${x.left > 3 ? 'down' : 'up'}">${x.left}</td></tr>`).join('')}</tbody></table></div>
        <div><b class="small">預測 vs 實際（近 14 天）</b>${series.labels.length ? '<div class="chart-box sm"><canvas id="ch-forecast"></canvas></div>' : '<div class="empty">累積歷史資料後顯示</div>'}</div>
      </div></div>

    <div class="card ai-card" style="margin-top:14px"><div class="card-title"><h3>② 動態折扣建議</h3><button class="btn orange sm" data-action="apply-all-discount">✨ 全部一鍵套用</button></div>
      <p class="tiny muted">規則：剩 &gt;50% 且距截止 &lt;60 分鐘 → 5 折；剩 &gt;50% → 6 折；剩 30–50% → 7 折；&lt;30% → 8 折；歷史售完率高者放淺一級；最低不低於成本價。</p>
      <div class="table-wrap"><table><thead><tr><th>餐點</th><th class="num">剩餘</th><th class="num">距截止</th><th>目前</th><th>AI 建議</th><th class="num">預估多賣</th><th class="num">預估多收</th><th>理由</th><th></th></tr></thead>
      <tbody>${disc.map(x => { const mins = minutesUntil(x.m.deadlineAt); const same = x.m.isSaveItem && Math.abs(x.m.discount - x.s.discount) < 0.001; return `<tr>
        <td><b>${x.m.emoji} ${esc(x.m.name)}</b></td><td class="num">${x.m.stockLeft}/${x.m.stockTotal}</td><td class="num">${mins != null ? mins + ' 分' : '—'}</td>
        <td>${x.m.isSaveItem ? `${discountText(x.m.discount)} $${x.m.savePrice}` : '原價'}</td>
        <td><span class="tag discount">${discountText(x.s.discount)}</span> <b>$${x.s.savePrice}</b></td>
        <td class="num">${x.s.extraSold} 份</td><td class="num">+$${num(x.s.extraRevenue)}</td>
        <td class="tiny" style="max-width:280px">${esc(x.s.reason)}</td>
        <td>${same ? '<span class="tag">已套用</span>' : `<button class="btn sm orange" data-action="apply-discount" data-id="${x.m.id}">一鍵套用</button>`}</td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">目前沒有剩餘餐點</td></tr>'}</tbody></table></div></div>

    <div class="grid grid-2" style="margin-top:14px">
      <div class="card ai-card"><div class="card-title"><h3>③ 明日備餐量建議</h3><span class="tag blue">${AI.weekdayName[tomorrow.getDay()]}・預報 ${tctx.weather}${tctx.event ? '・' + tctx.event : ''}</span></div>
        <table><thead><tr><th>餐點</th><th class="num">今日備餐</th><th class="num">明日建議</th><th class="num">差異</th></tr></thead>
        <tbody>${prep.rows.map(x => `<tr><td>${x.meal.emoji} ${esc(x.meal.name)}</td><td class="num">${x.today}</td><td class="num"><b>${x.suggest}</b></td><td class="num ${x.diff > 0 ? 'up' : x.diff < 0 ? 'down' : ''}">${x.diff > 0 ? '↑' : x.diff < 0 ? '↓' : '－'} ${Math.abs(x.diff)}</td></tr>`).join('')}</tbody></table>
        <div class="ai-text tiny" style="margin-top:10px">${esc(prep.reason)}</div>
        <button class="btn sm" style="margin-top:10px" data-action="apply-prep">套用為明日備餐量</button></div>
      <div class="card ai-card"><div class="card-title"><h3>④ 剩食原因分析</h3><span class="tag gray">平均剩食率 ${(cause.avgRate * 100).toFixed(1)}%</span></div>
        ${cause.byWeekday.length ? '<div class="chart-box sm"><canvas id="ch-weekday"></canvas></div>' : ''}
        <div class="ai-text small" style="margin-top:10px">${cause.findings.map(x => '・' + esc(x)).join('<br>')}</div>
        <b class="small" style="display:block;margin-top:10px">💡 改善建議</b><ol class="small ai-list">${cause.suggestions.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>
    </div>

    <div class="card ai-card" style="margin-top:14px"><div class="card-title"><h3>⑤ AI 小幫手</h3><span class="tiny muted">可問「今天該備多少雞腿排便當？」這類問題</span></div>
      ${chatPanel('vendor', true)}</div>
  `, 'ai');
}

/* 7.5 顧客回饋 */
function pageVendorFeedback() {
  const rid = myRestaurantId();
  const reviews = DATA.orders.filter(o => o.restaurantId === rid && o.rating).slice().reverse();
  const withText = reviews.filter(o => o.comment);
  const s = AI.sentiment(withText.map(o => o.comment));
  const avg = reviews.length ? sumOf(reviews, 'rating') / reviews.length : 0;
  const dist = [5, 4, 3, 2, 1].map(n => reviews.filter(o => o.rating === n).length);
  const maxKw = Math.max(1, ...s.keywords.map(k => k.count));
  pageAfter = () => {
    if (withText.length) makeChart('ch-senti', {
      type: 'doughnut',
      data: { labels: ['正面', '中立', '負面'], datasets: [{ data: [s.counts.pos, s.counts.neu, s.counts.neg], backgroundColor: ['#3BAA6E', '#FFC93C', '#E8594A'] }] },
      options: { cutout: '60%', plugins: { legend: { position: 'bottom' } } }
    });
  };
  return deskLayout('vendor', `
    <div class="page-head"><h2>💬 顧客回饋</h2></div>
    <div class="grid grid-3">
      <div class="card center"><div class="muted small">平均評分</div><div style="font-size:2.6rem;font-weight:900;color:#C79A00">${avg.toFixed(2)}</div><div>${'⭐'.repeat(Math.round(avg))}</div><div class="tiny muted">${reviews.length} 則評分</div>
        <div style="margin-top:10px">${dist.map((c, i) => `<div class="row small" style="flex-wrap:nowrap"><span class="nowrap">${5 - i} 星</span><div class="progress yellow grow"><i style="width:${c / Math.max(1, reviews.length) * 100}%"></i></div><span style="width:28px" class="right">${c}</span></div>`).join('')}</div></div>
      <div class="card ai-card"><div class="card-title"><h3>情緒分析</h3><span class="ai-badge">🤖 AI 分析</span></div>
        ${withText.length ? `<div class="senti-bar"><div style="width:${s.pos * 100}%;background:#3BAA6E">${Math.round(s.pos * 100)}%</div><div style="width:${s.neu * 100}%;background:#E0B21E">${Math.round(s.neu * 100)}%</div><div style="width:${s.neg * 100}%;background:#E8594A">${Math.round(s.neg * 100)}%</div></div>
        <div class="chart-box sm" style="margin-top:8px"><canvas id="ch-senti"></canvas></div>` : '<div class="empty">尚無文字評論</div>'}</div>
      <div class="card ai-card"><div class="card-title"><h3>關鍵字雲</h3><span class="legend"><span><i style="background:#3BAA6E"></i>正面</span><span><i style="background:#E8594A"></i>負面</span></span></div>
        <div class="word-cloud">${s.keywords.length ? s.keywords.map(k => `<span class="${k.sentiment}" style="font-size:${0.85 + k.count / maxKw * 1.4}rem" title="出現 ${k.count} 次">${esc(k.word)}</span>`).join('') : '<span class="muted">尚無關鍵字</span>'}</div>
        <p class="tiny muted">以正負面詞庫比對評論文字（雛形）；之後可改用 callAI() 交給大型語言模型分析。</p></div>
    </div>
    ${replyModeCard(rid)}
    <div class="card" style="margin-top:14px"><div class="card-title"><h3>評論列表</h3><span class="tiny muted">最新 40 則</span></div>
      <ul class="list-plain">${withText.slice(0, 40).map((o, i) => `<li class="row" style="flex-wrap:nowrap"><span class="tag ${s.labels[i] === 'pos' ? '' : s.labels[i] === 'neg' ? 'red' : 'yellow'}">${s.labels[i] === 'pos' ? '正面' : s.labels[i] === 'neg' ? '負面' : '中立'}</span>
        <div class="grow"><span>${'⭐'.repeat(o.rating)}</span> ${esc(o.comment)}<div class="tiny muted">${o.mealEmoji} ${esc(o.mealName)}・${esc((studentOf(o.studentId) || {}).name || '匿名')}・${fmtTime(o.createdAt)}</div>${o.reply ? replyHtml(o, true) : replyFormHtml(o)}</div></li>`).join('') || '<li class="empty">尚無評論</li>'}</ul></div>
  `, 'feedback');
}

/* ---------- 評論回覆（人工／AI 嗆辣店長） ---------- */
function replyHtml(o, vendorView) {
  if (!o.reply || !o.reply.text) return '';
  return `<div class="review-reply ${o.reply.by === 'ai' ? 'ai' : ''}"><b>🍳 店家回覆${o.reply.by === 'ai' ? '（🤖 AI 嗆辣店長・示範語氣）' : ''}</b>：${esc(o.reply.text)}${vendorView ? ` <button class="btn ghost sm" data-action="reply-del" data-id="${o.id}">刪除回覆</button>` : ''}</div>`;
}
function replyFormHtml(o) {
  return `<form class="reply-form" data-reply-form="${o.id}"><input type="text" maxlength="80" placeholder="輸入人工回覆…" aria-label="回覆評論"><button class="btn sm" type="submit">回覆</button><button class="btn orange sm" type="button" data-action="reply-ai" data-id="${o.id}">🤖 AI 回覆</button></form>`;
}
function replyMode(rid) { return (DATA.replyMode || {})[rid] || 'manual'; }
function replyModeCard(rid) {
  const mode = replyMode(rid);
  return `<div class="card reply-mode" style="margin-top:14px"><div class="card-title"><h3>💬 評論回覆設定</h3><span class="ai-badge">🌶️ 示範語氣</span></div>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="chip ${mode === 'manual' ? 'active' : ''}" data-action="reply-mode" data-v="manual">✍️ 人工回覆</button>
      <button class="chip ${mode === 'ai' ? 'active' : ''}" data-action="reply-mode" data-v="ai">🤖 AI 自動回覆（嗆辣店長）</button></div>
    <p class="tiny muted" style="margin-top:8px">AI 自動回覆會幫還沒回覆的評論自動回一句，新評論進來也會自動回。AI 會讀評論內容（太鹹、太貴、份量少、等太久、冷掉、態度…）挑重點回覆：1～2 星直接回嗆（例如「你愛來不來」），3 星以上誠懇回應。這是課堂報告的示範語氣，不是真的對顧客這樣講。回覆會顯示在學生端。</p></div>`;
}
function setReply(o, text, by) {
  o.reply = { text: String(text).slice(0, 140), by, at: Date.now() };
}
/* 餐廳端開啟 AI 自動回覆時：幫還沒回覆的評論補上回覆 */
function autoReplyReviews() {
  const s = DATA.session;
  if (!s || s.role !== 'vendor' || replyMode(s.restaurantId) !== 'ai') return 0;
  let n = 0;
  DATA.orders.forEach(o => { if (o.restaurantId === s.restaurantId && o.rating && !o.reply) { setReply(o, AI.reviewReply(o), 'ai'); n++; } });
  if (n) saveState();
  return n;
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || !DATA.session || DATA.session.role !== 'vendor') return;
  const a = el.dataset.action;
  if (a === 'reply-mode') {
    DATA.replyMode = DATA.replyMode || {};
    DATA.replyMode[DATA.session.restaurantId] = el.dataset.v;
    saveState();
    const n = autoReplyReviews();
    render();
    toast(el.dataset.v === 'ai' ? `🤖 已開啟 AI 自動回覆${n ? `，幫 ${n} 則評論回覆了` : ''}` : '✍️ 已改為人工回覆', 'success');
  }
  if (a === 'reply-ai') { const o = DATA.orders.find(x => x.id === el.dataset.id); if (o) { setReply(o, AI.reviewReply(o), 'ai'); saveState(); render(); toast('🤖 AI 已回覆', 'success'); } }
  if (a === 'reply-del') { const o = DATA.orders.find(x => x.id === el.dataset.id); if (o) { o.reply = null; saveState(); render(); } }
});
document.addEventListener('submit', e => {
  const f = e.target;
  if (!f.dataset || !f.dataset.replyForm) return;
  e.preventDefault();
  const text = f.querySelector('input').value.replace(/[<>]/g, '').trim();
  if (!text) return toast('請輸入回覆內容', 'warn');
  const o = DATA.orders.find(x => x.id === f.dataset.replyForm);
  if (o) { setReply(o, text, 'manual'); saveState(); render(); toast('✅ 已回覆，學生端看得到', 'success'); }
});

/* =====================================================================
 * G-4. 校方端
 * ===================================================================== */
/* 8.1 校園總覽 */
function pageSchoolOverview() {
  const days = ui.schoolRange, rid = ui.schoolRest || null;
  const s = campusStats(days, rid);
  const todayMeals = sumQty(ordersWhere({ since: todayStr(), saveOnly: true, restaurantId: rid }));
  const allCarbon = sumOf(ordersWhere({ saveOnly: true, restaurantId: rid }), 'carbSavedKg');
  const dates = [...new Set(s.rows.map(r => r.date))].sort();
  const wasteRank = s.byRestaurant.slice().sort((a, b) => a.wasteRate - b.wasteRate);
  // 熱力圖：星期 × 時段 的惜食訂單量
  const hours = []; for (let h = 11; h <= 20; h++) hours.push(h);
  const dows = [1, 2, 3, 4, 5, 6, 0];
  const heat = {}; let heatMax = 1;
  s.orders.forEach(o => { const d = new Date(o.createdAt); const k = d.getDay() + '-' + d.getHours(); heat[k] = (heat[k] || 0) + o.quantity; heatMax = Math.max(heatMax, heat[k]); });
  const donated = DATA.donations.reduce((a, d) => a + d.meals, 0);
  pageAfter = () => {
    $('#f-range').onchange = e => { ui.schoolRange = parseInt(e.target.value, 10); render(); };
    $('#f-rest').onchange = e => { ui.schoolRest = e.target.value; render(); };
    makeChart('ch-sales', {
      type: 'bar',
      data: { labels: s.byRestaurant.map(r => r.name), datasets: [
        { label: '一般餐點售出', data: s.byRestaurant.map(r => r.sold), backgroundColor: '#4A90E2', borderRadius: 6 },
        { label: '惜食餐點售出', data: s.byRestaurant.map(r => r.saveMeals), backgroundColor: '#FF9F43', borderRadius: 6 }
      ] },
      options: { scales: { y: { beginAtZero: true, title: { display: true, text: '份' } } } }
    });
    makeChart('ch-trend', {
      type: 'line',
      data: { labels: dates.map(d => d.slice(5)), datasets: [
        { label: '若無平台（推估剩食）', data: dates.map(d => s.rows.filter(r => r.date === d).reduce((a, r) => a + r.wasted + r.savedBySaveBite, 0)), borderColor: '#B9C4BE', backgroundColor: 'rgba(185,196,190,.2)', fill: true, borderDash: [5, 4], tension: .3 },
        { label: '導入平台後實際剩食', data: dates.map(d => s.rows.filter(r => r.date === d).reduce((a, r) => a + r.wasted, 0)), borderColor: '#3BAA6E', backgroundColor: 'rgba(59,170,110,.2)', fill: true, tension: .3 }
      ] },
      options: { scales: { y: { beginAtZero: true, title: { display: true, text: '份' } } } }
    });
    makeChart('ch-wasterank', {
      type: 'bar',
      data: { labels: wasteRank.map(r => r.name), datasets: [{ label: '剩食率 %', data: wasteRank.map(r => +(r.wasteRate * 100).toFixed(1)), backgroundColor: wasteRank.map(r => ({ A: '#3BAA6E', B: '#FFC93C', C: '#E8594A' }[sustainGrade(r.wasteRate)])), borderRadius: 6 }] },
      options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } }
    });
    makeChart('ch-dept', {
      type: 'pie',
      data: { labels: s.byDepartment.map(d => d.name), datasets: [{ data: s.byDepartment.map(d => d.meals), backgroundColor: ['#3BAA6E', '#FF9F43', '#4A90E2', '#FFC93C', '#E8594A', '#7B61FF'] }] },
      options: { plugins: { legend: { position: 'right' } } }
    });
  };
  return deskLayout('school', `
    <div class="ntpu-note">🏫 ${esc(CONFIG.schoolName)} ${esc(CONFIG.campusName)}・學餐惜食概況（課堂作業示意數據，非學校官方統計）</div>
    <div class="page-head"><h2>📈 校園總覽</h2>
      <div class="row small">期間 <select id="f-range" style="width:auto;min-height:36px">${[7, 14, 30].map(d => `<option value="${d}" ${days === d ? 'selected' : ''}>近 ${d} 天</option>`).join('')}</select>
      餐廳 <select id="f-rest" style="width:auto;min-height:36px"><option value="">全部餐廳</option>${DATA.restaurants.map(r => `<option value="${r.id}" ${rid === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      <button class="btn blue sm" data-action="export-csv">⬇️ 匯出 CSV</button></div></div>
    <div class="grid grid-4">
      ${kpiCard('green', '🍱', '今日惜食份數', `<span data-count="${todayMeals}">0</span> 份`, `近 ${days} 天共 ${num(s.saveMeals)} 份`)}
      ${kpiCard('blue', '🏪', '各餐廳總售出', `<span data-count="${s.sold + s.saveMeals}">0</span> 份`, `惜食占 ${((s.saveMeals / Math.max(1, s.sold + s.saveMeals)) * 100).toFixed(1)}%`)}
      ${kpiCard(s.wasteRate < 0.08 ? 'green' : 'red', '🗑️', '平均剩食率', `<span data-count="${(s.wasteRate * 100).toFixed(1)}" data-dec="1">0</span>%`, `導入前推估 ${(s.baselineWasteRate * 100).toFixed(1)}%`)}
      ${kpiCard('green', '🌍', '累計減碳量', `<span data-count="${allCarbon.toFixed(0)}">0</span> kg`, `≈ ${num(Math.round(allCarbon / CONFIG.treeKgPerYear))} 棵樹一年吸碳量`)}
      ${kpiCard('orange', '🎓', '參與學生', `<span data-count="${s.participants}">0</span> 人`, `參與率 ${(s.participationRate * 100).toFixed(0)}%`)}
      ${kpiCard('yellow', '💰', '學生累計省下', `<span data-count="${s.savedMoney}" data-prefix="$">0</span>`, `近 ${days} 天`)}
      ${kpiCard('blue', '🧾', '惜食訂單數', `<span data-count="${s.orders.length}">0</span> 筆`, `平均每筆 ${(s.saveMeals / Math.max(1, s.orders.length)).toFixed(2)} 份`)}
      ${kpiCard('red', '💝', '公益捐餐', `<span data-count="${donated}">0</span> 份`, `${DATA.donations.length} 次捐贈`)}
    </div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card"><div class="card-title"><h3>各餐廳售出量比較</h3><span class="tiny muted">一般 vs 惜食</span></div><div class="chart-box"><canvas id="ch-sales"></canvas></div></div>
      <div class="card"><div class="card-title"><h3>全校剩食趨勢</h3><span class="tiny muted">導入平台前後對比</span></div><div class="chart-box"><canvas id="ch-trend"></canvas></div></div>
      <div class="card"><div class="card-title"><h3>各餐廳剩食率排名</h3><span class="legend"><span><i style="background:#3BAA6E"></i>A &lt;8%</span><span><i style="background:#FFC93C"></i>B &lt;12%</span><span><i style="background:#E8594A"></i>C</span></span></div><div class="chart-box"><canvas id="ch-wasterank"></canvas></div></div>
      <div class="card"><div class="card-title"><h3>各系所參與度</h3><span class="tiny muted">惜食份數占比</span></div><div class="chart-box"><canvas id="ch-dept"></canvas></div></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="card-title"><h3>🔥 時段熱力圖（星期 × 時段的惜食訂單量）</h3><span class="tiny muted">顏色越深代表越多</span></div>
      <div class="table-wrap"><div class="heatmap" style="grid-template-columns:44px repeat(${hours.length}, minmax(34px,1fr));min-width:480px">
        <div></div>${hours.map(h => `<div class="h">${h}時</div>`).join('')}
        ${dows.map(d => `<div class="h">${AI.weekdayName[d]}</div>${hours.map(h => { const v = heat[d + '-' + h] || 0; const a = v / heatMax; return `<div class="c" style="background:rgba(59,170,110,${(0.08 + a * 0.92).toFixed(2)});color:${a > 0.45 ? '#fff' : 'var(--ink)'}" title="${AI.weekdayName[d]} ${h}時：${v} 份">${v || ''}</div>`; }).join('')}`).join('')}
      </div></div></div>
  `, 'overview');
}
/* 匯出 CSV（瀏覽器若擋下載，可改用複製） */
function exportCSV() {
  const s = campusStats(ui.schoolRange, ui.schoolRest || null);
  const head = '日期,餐廳,備餐量,一般售出,惜食售出,浪費,剩食率,天氣,星期,活動';
  const lines = s.rows.map(r => [r.date, (restaurantOf(r.restaurantId) || {}).name, r.prepared, r.sold, r.savedBySaveBite, r.wasted, (r.wasted / Math.max(1, r.prepared) * 100).toFixed(1) + '%', r.weather, AI.weekdayName[r.dayOfWeek], r.event || '無'].join(','));
  const csv = '﻿' + [head].concat(lines).join('\n');
  openModal(`<div class="modal-head"><h3>⬇️ 匯出 CSV</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <p class="small muted">共 ${lines.length} 筆（近 ${ui.schoolRange} 天${ui.schoolRest ? '・' + esc(restaurantOf(ui.schoolRest).name) : ''}）。如果瀏覽器沒有開始下載，請按「複製」後貼到 Excel。</p>
    <textarea id="csv-text" style="height:200px;font-size:12px" readonly>${esc(csv.slice(1))}</textarea>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" id="csv-copy">📋 複製</button><button class="btn blue" id="csv-dl">⬇️ 下載檔案</button></div>`, { wide: true });
  $('#csv-copy').onclick = () => copyText(csv.slice(1), 'CSV 已複製，可直接貼到 Excel 📋');
  $('#csv-dl').onclick = () => {
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `savebite_${todayStr()}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      toast('已開始下載 CSV', 'success');
    } catch (e) { toast('此環境不允許下載，請改用「複製」', 'warn'); }
  };
}

/* 8.2 餐廳管理（含新增餐廳表單） */
function pageSchoolRestaurants() {
  const s = campusStats(30);
  const star = s.byRestaurant.slice().sort((a, b) => b.saveMeals - a.saveMeals)[0];
  pageAfter = () => { $('#rest-form').onsubmit = e => { e.preventDefault(); addRestaurant(); }; };
  const emojis = ['🍱', '🍛', '🍜', '🥗', '🍞', '🍣', '🍔', '🌮', '🥘', '🍲', '☕', '🧋'];
  return deskLayout('school', `
    <div class="page-head"><h2>🏪 餐廳管理</h2><span class="muted small">共 ${DATA.restaurants.length} 家合作餐廳</span></div>
    ${star ? `<div class="card" style="background:linear-gradient(135deg,var(--yellow-soft),var(--card));margin-bottom:14px"><div class="row"><span style="font-size:2.6rem">🌟</span><div><b>本月「惜食之星」：${star.emoji} ${esc(star.name)}</b><div class="small muted">近 30 天惜食售出 ${num(star.saveMeals)} 份、剩食率 ${(star.wasteRate * 100).toFixed(1)}%，頒發月度表揚！</div></div></div></div>` : ''}
    <div class="card table-wrap"><table>
      <thead><tr><th>餐廳</th><th>類型 / 位置</th><th>惜食時段</th><th>合作狀態</th><th class="num">本月惜食</th><th class="num">本月營收</th><th class="num">剩食率</th><th>永續評級</th><th class="num">評分</th></tr></thead>
      <tbody>${DATA.restaurants.map(r => { const b = s.byRestaurant.find(x => x.id === r.id) || {}; const hasData = b.prepared > 0; return `<tr>
        <td><b>${r.emoji} ${esc(r.name)}</b>${star && star.id === r.id ? ' <span class="tag yellow">🌟 惜食之星</span>' : ''}</td>
        <td class="small">${esc(r.type)}<div class="tiny muted">${esc(r.location)}</div></td>
        <td class="small nowrap">${esc(r.saveTimeStart)}–${esc(r.saveTimeEnd)}<br>${esc(r.saveTimeStart2)}–${esc(r.saveTimeEnd2)}</td>
        <td><button class="btn sm ${r.status === '合作中' ? 'soft' : 'ghost'}" data-action="toggle-rest" data-id="${r.id}">${r.status === '合作中' ? '✅ 合作中' : '⏸️ 暫停合作'}</button></td>
        <td class="num">${num(b.saveMeals || 0)}</td><td class="num">$${num(b.revenue || 0)}</td>
        <td class="num">${hasData ? (b.wasteRate * 100).toFixed(1) + '%' : '—'}</td>
        <td>${hasData ? `<span class="grade ${sustainGrade(b.wasteRate)}">${sustainGrade(b.wasteRate)}</span>` : '<span class="tag gray">新加入</span>'}</td>
        <td class="num">⭐ ${(b.rating || r.rating).toFixed(1)}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="card" style="margin-top:14px"><div class="card-title"><h3>＋ 新增合作餐廳</h3><span class="tiny muted">新增後會寫入 DATA.restaurants 與 localStorage，學生端立即看得到</span></div>
      <form id="rest-form"><div class="grid grid-3">
        <label class="field"><span>餐廳名稱 *</span><input type="text" id="rf-name" placeholder="例如：餐廳F" required maxlength="20"></label>
        <label class="field"><span>類型 *</span><input type="text" id="rf-type" placeholder="例如：日式丼飯" required maxlength="12"></label>
        <label class="field"><span>位置 *</span><input type="text" id="rf-loc" placeholder="例如：第二學生餐廳 2F" required maxlength="20"></label>
        <label class="field"><span>營業開始</span><input type="time" id="rf-open1" value="10:30"></label>
        <label class="field"><span>營業結束</span><input type="time" id="rf-open2" value="19:30"></label>
        <label class="field"><span>圖示</span><select id="rf-emoji">${emojis.map(e => `<option>${e}</option>`).join('')}</select></label>
        <label class="field"><span>午間惜食時段開始</span><input type="time" id="rf-s1" value="13:30"></label>
        <label class="field"><span>午間惜食時段結束</span><input type="time" id="rf-e1" value="14:30"></label>
        <label class="field"><span>晚間惜食時段開始</span><input type="time" id="rf-s2" value="19:00"></label>
        <label class="field"><span>晚間惜食時段結束</span><input type="time" id="rf-e2" value="19:30"></label>
      </div>
      <label class="check"><input type="checkbox" id="rf-meals" checked> 同時建立 3 道示範餐點（含 2 道惜食），方便立即展示</label>
      <div class="error-text" id="rf-err"></div>
      <button class="btn blue" type="submit">新增餐廳</button></form></div>
  `, 'restaurants');
}
function addRestaurant() {
  const name = $('#rf-name').value.trim();
  if (DATA.restaurants.some(r => r.name === name)) { $('#rf-err').textContent = '已有同名餐廳'; return; }
  const n = DATA.restaurants.length + 1;
  const letter = String.fromCharCode(64 + Math.min(26, n));
  let acc = 'vendor' + letter; // 內部代號；店家一律用共用帳號登入後選餐廳
  if (DATA.restaurants.some(r => r.vendorAccount === acc)) acc = acc + n;
  let id = 'R' + String(n).padStart(3, '0');
  while (restaurantOf(id)) id = 'R' + String(parseInt(id.slice(1), 10) + 1).padStart(3, '0');
  const spots = [[200, 245], [340, 140], [60, 150], [250, 140], [150, 30], [360, 260], [30, 60]];
  const spot = spots[(n - 6 + spots.length * 10) % spots.length];
  const r = {
    id, name, type: $('#rf-type').value.trim(), location: $('#rf-loc').value.trim(), openHours: `${$('#rf-open1').value}-${$('#rf-open2').value}`,
    saveTimeStart: $('#rf-s1').value, saveTimeEnd: $('#rf-e1').value, saveTimeStart2: $('#rf-s2').value, saveTimeEnd2: $('#rf-e2').value,
    rating: 4.5, emoji: $('#rf-emoji').value, vendorAccount: acc, distanceM: 150 + (n * 67) % 350, mapX: spot[0], mapY: spot[1], status: '合作中', joinedAt: todayStr()
  };
  DATA.restaurants.push(r);
  if ($('#rf-meals').checked) {
    const tpl = [
      { name: `${r.type}招牌餐`, category: '主餐', originalPrice: 100, discount: 0.5, isSaveItem: true, tags: ['葷', '熱銷'], allergens: ['麩質'], emoji: r.emoji, calories: 750, carbSavedKg: 1.3 },
      { name: '今日蔬食特餐', category: '主餐', originalPrice: 80, discount: 0.6, isSaveItem: true, tags: ['素', '健康'], allergens: ['大豆'], emoji: '🥗', calories: 560, carbSavedKg: 1.0 },
      { name: '人氣小菜拼盤', category: '小菜', originalPrice: 50, discount: 1, isSaveItem: false, tags: ['素'], allergens: [], emoji: '🥢', calories: 300, carbSavedKg: 1.0 }
    ];
    tpl.forEach((t, i) => DATA.meals.push(Object.assign({
      id: id.replace('R', 'M') + (i + 1), restaurantId: id, savePrice: Math.round(t.originalPrice * t.discount), stockTotal: 20, stockLeft: 12 - i * 2,
      costPrice: Math.round(t.originalPrice * 0.35), avgDailySold: 15 - i * 3, sellThrough: 0.8, deadlineAt: null, availableUntil: ''
    }, t)));
    refreshDemoDeadlines();
  }
  DATA.announcements.push({ id: uid('A'), title: `新餐廳加入：${name}`, content: `${name}（${r.type}）已加入惜食校園，位置在${r.location}，歡迎同學嚐鮮！`, target: '全部', createdAt: localISO(new Date()) });
  DATA.students.forEach(st => notify(st.id, '新餐廳', r.emoji, `新合作餐廳「${name}」加入了！快去看看有什麼惜食`));
  saveState();
  render();
  confetti(80);
  toast(`🎉 已新增「${esc(name)}」，學生端立即看得到！店家登入時可選這家餐廳`, 'success');
}

/* 8.3 永續報告 */
function pageSchoolSustainability() {
  const all = ordersWhere({ saveOnly: true }).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const totalMeals = sumQty(all), totalCarbon = sumOf(all, 'carbSavedKg'), totalSaved = sumOf(all, 'savedMoney');
  const s30 = campusStats(30);
  // 里程碑：累計份數達到門檻的日期
  const thresholds = [100, 500, 1000, 2000, 3000, 5000, 10000];
  const reached = {}; let acc = 0;
  all.forEach(o => { acc += o.quantity; thresholds.forEach(t => { if (!reached[t] && acc >= t) reached[t] = o.createdAt; }); });
  const firstDate = all.length ? all[0].createdAt : localISO(new Date());
  const donated = DATA.donations.reduce((a, d) => a + d.meals, 0);
  const timeline = [{ date: firstDate, text: `🚀 ${CONFIG.appName} 上線，第一筆惜食訂單誕生`, done: true }]
    .concat(thresholds.map(t => ({ date: reached[t], text: `🏁 全校累計救下第 ${num(t)} 份餐點`, done: !!reached[t], t })))
    .concat(DATA.restaurants.filter(r => r.joinedAt > firstDate.slice(0, 10)).map(r => ({ date: r.joinedAt + 'T09:00:00', text: `${r.emoji} ${r.name} 加入合作`, done: true })))
    .filter(x => x.done).sort((a, b) => a.date.localeCompare(b.date));
  const next = thresholds.find(t => !reached[t]);
  return deskLayout('school', `
    <div class="ntpu-note">🌏 北大惜食 × SDGs 12「負責任的消費與生產」：以三峽校區學餐為起點，示範如何追蹤剩食與減碳（示意數據）</div>
    <div class="page-head"><h2>🌏 永續報告</h2><span class="muted small">數據自 ${firstDate.slice(0, 10)} 起累計（示意數據）</span></div>
    <div class="grid grid-4">
      ${kpiCard('green', '🍱', '累計救下餐點', `<span data-count="${totalMeals}">0</span> 份`, `≈ ${num(Math.round(totalMeals * CONFIG.wasteKgPerPortion))} 公斤食物`)}
      ${kpiCard('green', '🌍', '累計減碳', `<span data-count="${totalCarbon.toFixed(0)}">0</span> kg`, `≈ ${num(Math.round(totalCarbon / CONFIG.treeKgPerYear))} 棵樹・少開車 ${num(Math.round(totalCarbon / CONFIG.carKgPerKm))} 公里`)}
      ${kpiCard('yellow', '💰', '學生累計省下', `<span data-count="${totalSaved}" data-prefix="$">0</span>`, '')}
      ${kpiCard('red', '💝', '公益捐餐', `<span data-count="${donated}">0</span> 份`, '待用餐媒合發放')}
    </div>
    <div class="section-title"><h3>🎯 對應 SDGs 指標</h3></div>
    <div class="grid grid-3">
      <div class="card"><div class="row"><div class="sdg-box">12<small>SDGs</small></div><div><b>12.3 糧食浪費減半</b><div class="small muted">剩食率由推估 ${(s30.baselineWasteRate * 100).toFixed(1)}% 降至 ${(s30.wasteRate * 100).toFixed(1)}%</div></div></div>
        <div class="progress" style="margin-top:10px"><i style="width:${Math.min(100, (1 - s30.wasteRate / Math.max(0.001, s30.baselineWasteRate)) / 0.5 * 100)}%"></i></div><div class="tiny muted">減半目標達成度 ${Math.round(Math.min(100, (1 - s30.wasteRate / Math.max(0.001, s30.baselineWasteRate)) / 0.5 * 100))}%</div></div>
      <div class="card"><div class="row"><div class="sdg-box">12<small>SDGs</small></div><div><b>12.5 減少廢棄物產生</b><div class="small muted">近 30 天少丟 ${num(Math.round(s30.saveMeals * CONFIG.wasteKgPerPortion))} 公斤廚餘</div></div></div></div>
      <div class="card"><div class="row"><div class="sdg-box" style="background:#3F7E44">13<small>SDGs</small></div><div><b>13 氣候行動</b><div class="small muted">近 30 天減碳 ${num(Math.round(s30.carbon))} kg CO₂e</div></div></div></div>
    </div>
    <div class="section-title"><h3>🏆 惜食成就牆</h3>${next ? `<span class="small muted">下一個里程碑：${num(next)} 份（還差 ${num(next - totalMeals)} 份）</span>` : ''}</div>
    <div class="milestones">${thresholds.map(t => `<div class="milestone ${reached[t] ? '' : 'locked'}"><div class="mi">${reached[t] ? '🏅' : '🔒'}</div><b>第 ${num(t)} 份</b><div class="tiny muted">${reached[t] ? reached[t].slice(0, 10) + ' 達成' : '尚未達成'}</div></div>`).join('')}</div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card"><div class="card-title"><h3>📅 里程碑時間軸</h3></div><div class="timeline">${timeline.map(x => `<div class="tl-item done"><div class="tiny muted">${x.date.slice(0, 10)}</div><div>${esc(x.text)}</div></div>`).join('')}
        ${next ? `<div class="tl-item"><div class="tiny muted">即將到來</div><div>🎯 第 ${num(next)} 份</div></div>` : ''}</div></div>
      <div class="card ai-card"><div class="card-title"><h3>📰 AI 月報</h3><span class="ai-badge">🤖 AI 分析</span></div>
        <p class="small muted">一鍵產生本月惜食成果摘要，可直接貼進校刊或簡報。</p>
        <button class="btn blue" data-action="gen-report">✨ 一鍵產生 AI 月報</button>
        <div id="report-box" style="margin-top:12px"></div></div>
    </div>
  `, 'sustainability');
}

/* 8.4 政策模擬 */
function pageSchoolSimulator() {
  const p = ui.simParams;
  const base = campusStats(30);
  pageAfter = () => {
    const update = () => {
      ['subsidy', 'multiplier', 'advance', 'budget'].forEach(k => { p[k] = parseFloat($('#sim-' + k).value); $('#out-' + k).textContent = k === 'budget' ? num(p[k]) : p[k]; });
      drawSim();
    };
    $$('#sim-form input[type=range]').forEach(i => { i.oninput = update; });
    drawSim();
  };
  return deskLayout('school', `
    <div class="page-head"><h2>🎛️ 政策模擬儀表板</h2><span class="ai-badge">🤖 AI 即時預估</span></div>
    <div class="grid grid-2">
      <form class="card" id="sim-form"><h3>調整政策參數</h3>
        <div class="slider-row"><div class="row"><span>💵 校方補貼惜食每份</span><output id="out-subsidy">${p.subsidy}</output></div><input type="range" id="sim-subsidy" min="0" max="30" step="1" value="${p.subsidy}"><div class="tiny muted">元／份</div></div>
        <div class="slider-row"><div class="row"><span>⭐ 積分倍率</span><output id="out-multiplier">${p.multiplier}</output></div><input type="range" id="sim-multiplier" min="1" max="3" step="0.5" value="${p.multiplier}"><div class="tiny muted">倍</div></div>
        <div class="slider-row"><div class="row"><span>⏰ 惜食時段提前</span><output id="out-advance">${p.advance}</output></div><input type="range" id="sim-advance" min="0" max="60" step="5" value="${p.advance}"><div class="tiny muted">分鐘</div></div>
        <div class="slider-row"><div class="row"><span>🎁 獎勵預算（每月）</span><output id="out-budget">${num(p.budget)}</output></div><input type="range" id="sim-budget" min="0" max="100000" step="5000" value="${p.budget}"><div class="tiny muted">元（0 = 不設上限）</div></div>
        <p class="tiny muted">基準：近 30 天惜食 ${num(base.saveMeals)} 份、剩食 ${num(base.wasted)} 份（約 ${num(Math.round(base.wasted * CONFIG.wasteKgPerPortion))} kg）、減碳 ${num(Math.round(base.carbon))} kg。</p></form>
      <div class="card ai-card"><h3>AI 預估結果（每月）</h3><div id="sim-result"></div></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="card-title"><h3>目前 vs 模擬後</h3></div><div class="chart-box"><canvas id="ch-sim"></canvas></div></div>
  `, 'simulator');
}
let simChart = null;
function drawSim() {
  const base = campusStats(30);
  const r = AI.simulatePolicy(ui.simParams, base);
  const baseWasteKg = base.wasted * CONFIG.wasteKgPerPortion;
  $('#sim-result').innerHTML = `<div class="grid grid-2">
      ${kpiCard('green', '🍱', '預計增加惜食', `+${num(r.addMeals)} 份`, `${num(base.saveMeals)} → ${num(r.after.saveMeals)}`)}
      ${kpiCard('green', '🗑️', '減少剩食', `${r.wasteKgReduced.toFixed(1)} kg`, `${baseWasteKg.toFixed(0)} → ${r.after.wasteKg.toFixed(0)} kg`)}
      ${kpiCard('blue', '🌍', '額外減碳', `${r.carbonReduced.toFixed(1)} kg`, `≈ ${(r.carbonReduced / CONFIG.treeKgPerYear).toFixed(1)} 棵樹`)}
      ${kpiCard('orange', '💵', '需要預算', money(r.cost), r.costPerKg ? `每減少 1 kg 剩食成本 ${money(r.costPerKg)}` : '—')}
    </div>
    <div class="ai-text small" style="margin-top:10px">📝 模型：補貼每 1 元提升 1.8%、積分倍率每 +1 倍提升 12%、每提前 10 分鐘提升 4%，上限為原本會被丟掉的剩食量。${r.notes.map(n => '<br>⚠️ ' + esc(n)).join('')}</div>`;
  const data = {
    labels: ['惜食份數', '剩食（kg）', '減碳（kg）'],
    datasets: [
      { label: '目前', data: [base.saveMeals, +baseWasteKg.toFixed(1), +base.carbon.toFixed(1)], backgroundColor: '#B9C4BE', borderRadius: 6 },
      { label: '模擬後', data: [r.after.saveMeals, +r.after.wasteKg.toFixed(1), +r.after.carbon.toFixed(1)], backgroundColor: '#4A90E2', borderRadius: 6 }
    ]
  };
  if (simChart && charts.includes(simChart)) { simChart.data = data; simChart.update(); }
  else simChart = makeChart('ch-sim', { type: 'bar', data, options: { scales: { y: { beginAtZero: true } } } });
}

/* 8.5 活動與公告 */
function pageSchoolEvents() {
  pageAfter = () => {
    $('#camp-form').onsubmit = e => {
      e.preventDefault();
      const c = { id: uid('C'), title: $('#cf-title').value.trim(), desc: $('#cf-desc').value.trim(), scope: $('#cf-scope').value, target: parseInt($('#cf-target').value, 10) || 10, start: $('#cf-start').value, end: $('#cf-end').value, rewardPoints: parseInt($('#cf-reward').value, 10) || 50, icon: '🏁' };
      if (c.end < c.start) return toast('結束日期不能早於開始日期', 'error');
      DATA.campaigns.push(c);
      DATA.students.forEach(st => notify(st.id, '校園活動', '🏁', `新挑戰「${c.title}」開跑！完成可得 ${c.rewardPoints} 點`));
      saveState(); render(); toast('已發布活動，學生端任務中心會出現 🎉', 'success'); confetti(50);
    };
    $('#ann-form').onsubmit = e => {
      e.preventDefault();
      const a = { id: uid('A'), title: $('#af-title').value.trim(), content: $('#af-content').value.trim(), target: $('#af-target').value, createdAt: localISO(new Date()) };
      DATA.announcements.push(a);
      if (a.target !== '店家') DATA.students.forEach(st => notify(st.id, '校方公告', '📢', a.title + '：' + a.content));
      if (a.target !== '學生') DATA.restaurants.forEach(r => notify('vendor:' + r.id, '校方公告', '📢', a.title + '：' + a.content));
      saveState(); render(); toast('公告已推播 📢', 'success');
    };
  };
  const today = todayStr();
  const end = new Date(); end.setDate(end.getDate() + 14);
  return deskLayout('school', `
    <div class="page-head"><h2>📢 活動與公告</h2></div>
    <div class="grid grid-2">
      <form class="card" id="camp-form"><h3>🏁 發布全校惜食挑戰</h3>
        <label class="field"><span>活動名稱</span><input type="text" id="cf-title" required maxlength="30" placeholder="例如：聖誕惜食週"></label>
        <label class="field"><span>說明</span><input type="text" id="cf-desc" maxlength="60" placeholder="例如：聖誕週惜食 3 次送限定徽章"></label>
        <div class="grid grid-2">
          <label class="field"><span>類型</span><select id="cf-scope"><option value="personal">個人挑戰（每人各自計算）</option><option value="campus">全校共同目標</option></select></label>
          <label class="field"><span>目標份數 / 次數</span><input type="number" id="cf-target" min="1" value="3" required></label>
          <label class="field"><span>開始日期</span><input type="date" id="cf-start" value="${today}" required></label>
          <label class="field"><span>結束日期</span><input type="date" id="cf-end" value="${ymd(end)}" required></label>
          <label class="field"><span>獎勵積分</span><input type="number" id="cf-reward" min="0" value="80"></label>
        </div>
        <button class="btn blue" type="submit">發布活動</button></form>
      <form class="card" id="ann-form"><h3>📢 發布公告（推播）</h3>
        <label class="field"><span>標題</span><input type="text" id="af-title" required maxlength="30" placeholder="例如：本週五惜食時段提前"></label>
        <label class="field"><span>內容</span><textarea id="af-content" required maxlength="200" placeholder="公告內容"></textarea></label>
        <label class="field"><span>推播對象</span><select id="af-target"><option>全部</option><option>學生</option><option>店家</option></select></label>
        <button class="btn blue" type="submit">發布並推播</button></form>
    </div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card"><h3>進行中與歷史活動</h3><ul class="list-plain">${DATA.campaigns.slice().reverse().map(c => { const p = campaignProgress(me() || DATA.students[0], c); return `<li><div class="row between"><b>${c.icon || '🏁'} ${esc(c.title)}</b><span class="tag ${c.end >= today ? '' : 'gray'}">${c.end >= today ? '進行中' : '已結束'}</span></div>
        <div class="small muted">${esc(c.start)} ~ ${esc(c.end)}・${c.scope === 'campus' ? '全校共同目標' : '個人挑戰'}・目標 ${num(c.target)}・獎勵 ${c.rewardPoints} 點</div>
        ${c.scope === 'campus' ? `<div class="row" style="flex-wrap:nowrap"><div class="progress blue grow"><i style="width:${Math.min(100, p / c.target * 100)}%"></i></div><span class="small">${num(p)}/${num(c.target)}</span></div>` : ''}</li>`; }).join('')}</ul></div>
      <div class="card"><h3>公告紀錄</h3><ul class="list-plain">${DATA.announcements.slice().reverse().map(a => `<li><div class="row between"><b>${esc(a.title)}</b><span class="tag blue">${esc(a.target)}</span></div><div class="small">${esc(a.content)}</div><div class="tiny muted">${fmtTime(a.createdAt)}</div></li>`).join('')}</ul></div>
    </div>
  `, 'events');
}

/* =====================================================================
 * G-5. 各種動作（預約、揪團、捐餐、兌換、任務…）
 * ===================================================================== */
/* 下一個惜食時段開始時間 */
function nextWindowStart(r) {
  const now = new Date();
  const at = (d, t) => { const [h, m] = t.split(':').map(Number); const x = new Date(d); x.setHours(h, m, 0, 0); return x.getTime(); };
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
  const cands = [at(now, r.saveTimeStart), at(now, r.saveTimeStart2), at(tomorrow, r.saveTimeStart)];
  return cands.find(t => t > now.getTime() + 60000);
}
function openReserve(id) {
  const m = mealOf(id), r = restaurantOf(m.restaurantId);
  const start = nextWindowStart(r);
  openModal(`<div class="modal-head"><h3>📅 預約取餐</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <p><b>${m.emoji} ${esc(m.name)}</b>（${esc(r.name)}）惜食價 $${m.savePrice}</p>
    <p class="small">下一個惜食時段 <b>${fmtTime(localISO(new Date(start)))}</b> 開始時，系統會自動幫你成立訂單並產生取餐 QR Code。</p>
    <label class="field"><span>預約份數</span><input type="number" id="rv-qty" min="1" max="3" value="1"></label>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-action="close-modal">取消</button><button class="btn" id="rv-ok">確認預約</button></div>`);
  $('#rv-ok').onclick = () => {
    const qty = Math.max(1, Math.min(3, parseInt($('#rv-qty').value, 10) || 1));
    DATA.reservations.push({ id: uid('RV'), studentId: me().id, mealId: m.id, qty, startAt: start, status: '預約中', createdAt: Date.now() });
    saveState(); closeModal(); ui.orderTab = 'resv';
    toast('📅 預約成功！時段開始時自動成立訂單', 'success');
    location.hash = '#/student/orders';
  };
}
/* 揪團 */
function createGroup(id) {
  const m = mealOf(id);
  openModal(`<div class="modal-head"><h3>🤝 發起惜食揪團</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <p><b>${m.emoji} ${esc(m.name)}</b></p><p class="small">湊滿 <b>4 人</b>成團，惜食價 $${m.savePrice} 再打 9 折 → <b style="color:#E8632B">$${Math.round(m.savePrice * 0.9)}</b>，參加者各得 +20 點！</p>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-action="close-modal">取消</button><button class="btn orange" id="gp-ok">發起揪團</button></div>`);
  $('#gp-ok').onclick = () => {
    DATA.groups.push({ id: uid('G'), mealId: m.id, creatorId: me().id, members: [me().id], target: 4, status: '揪團中', createdAt: Date.now() });
    saveState(); closeModal(); toast('🤝 揪團已發起，分享給同學吧！', 'success');
    location.hash = '#/student/groups';
  };
}
function completeGroup(g) {
  const m = mealOf(g.mealId);
  if (!m || m.stockLeft < g.members.length) { g.status = '份數不足'; toast('份數不足，揪團未成立 😢', 'error'); return; }
  const price = Math.round(m.savePrice * 0.9);
  g.status = '已成團';
  g.members.forEach(sid => {
    const st = studentOf(sid);
    m.stockLeft -= 1;
    const now = new Date();
    const o = {
      id: 'O' + ymd(now).replace(/-/g, '') + String(now.getTime()).slice(-5) + sid.slice(-2), studentId: sid, restaurantId: m.restaurantId, mealId: m.id,
      mealName: m.name + '（揪團）', mealEmoji: m.emoji, quantity: 1, isSave: true, paidPrice: price, savedMoney: m.originalPrice - price,
      pointsEarned: price + 20, pointsUsed: 0, carbSavedKg: m.carbSavedKg, status: '待取餐', pickupCode: randomCode(), createdAt: localISO(now), pickedUpAt: null,
      pickupDeadline: Math.max(m.deadlineAt || 0, now.getTime()) + 30 * 60000, paymentMethod: '行動支付', rating: null, comment: '', isGroup: true
    };
    DATA.orders.push(o);
    st.groupsDone = (st.groupsDone || 0) + 1;
    st.streakDays = nextStreak(st); st.lastSaveDate = todayStr();
    addPoints(st, price + 20, '揪團成功（含揪團獎勵 +20）');
    checkBadges(st);
    notify(sid, '揪團成功', '🤝', `「${m.name}」揪團成功！取餐碼 ${o.pickupCode}`);
  });
  notify('vendor:' + m.restaurantId, '新訂單', '🛎️', `揪團訂單成立：${m.name} × ${g.members.length}`);
  confetti(140);
  toast('🎉 揪團成功！訂單已成立，每人 +20 點', 'success');
}
/* 公益捐餐 */
function donate(method) {
  const st = me();
  const doIt = () => {
    if (method === '積分') { if (st.points < 300) return toast('積分不足', 'error'); st.points -= 300; }
    DATA.donations.push({ id: uid('D'), studentId: st.id, method, amount: method === '積分' ? 300 : 50, meals: 1, createdAt: localISO(new Date()) });
    st.donations = (st.donations || 0) + 1;
    checkBadges(st);
    notify('school', '公益捐餐', '💝', `${st.name} 捐出 1 份待用餐`);
    saveState(); render(); confetti(80); toast('💝 感謝你的愛心！已捐出 1 份待用餐', 'success');
  };
  confirmBox('💝 公益捐餐', method === '積分' ? '確定用 <b>300 點</b>捐出 1 份待用餐嗎？' : '確定捐出 <b>50 元</b>（模擬付款）作為 1 份待用餐嗎？', '確定捐出', doIt);
}
/* 兌換獎勵 */
function redeem(id) {
  const st = me();
  const rw = DATA.rewards.find(x => x.id === id);
  if (rw.isDonation) return donate('積分');
  confirmBox(`${rw.emoji} 兌換 ${esc(rw.name)}`, `將扣除 <b>${num(rw.cost)} 點</b>（目前 ${num(st.points)} 點 → ${num(st.points - rw.cost)} 點），確定兌換嗎？`, '確定兌換', () => {
    if (st.points < rw.cost || rw.stock <= 0) return toast('積分不足或已兌換完畢', 'error');
    st.points -= rw.cost;
    rw.stock -= 1;
    const v = { id: uid('V'), studentId: st.id, rewardId: rw.id, name: rw.name, emoji: rw.emoji, code: randomCode() + randomCode(), createdAt: localISO(new Date()), used: false };
    DATA.vouchers.push(v);
    notify(st.id, '兌換成功', rw.emoji, `已兌換「${rw.name}」，扣除 ${rw.cost} 點`);
    saveState(); render(); confetti(90);
    openModal(`<div class="celebrate"><div class="big">${rw.emoji}</div><h2>兌換成功！</h2><p>${esc(rw.name)}・扣除 ${num(rw.cost)} 點，剩餘 <b>${num(st.points)}</b> 點</p>
      <div class="qr-box" data-qr="SAVEBITE-VOUCHER:${v.id}:${v.code}" data-size="140" style="margin:10px auto"></div><div class="pickup-code" style="font-size:1.3rem">${v.code}</div>
      <p class="small muted">請至「${esc(rw.provider)}」出示此兌換券</p><button class="btn block" data-action="close-modal">好的</button></div>`);
  });
}
/* 邀請同學 */
function openInvite() {
  const st = me();
  const text = `我在用「${CONFIG.appName}」買學餐惜食，5 折就能吃飽還能換飲料！用我的邀請碼 ${st.account.toUpperCase()} 註冊一起惜食 🌱`;
  openModal(`<div class="modal-head"><h3>💌 邀請同學</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div class="report-text small">${esc(text)}</div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" id="inv-copy">📋 複製邀請文字</button><button class="btn" id="inv-sim">🤖 模擬同學完成註冊</button></div>
    <p class="tiny muted" style="margin-top:8px">雛形沒有真的寄送；按「模擬」代表同學已用你的邀請碼註冊成功（+50 點）。</p>`);
  $('#inv-copy').onclick = () => copyText(text, '邀請文字已複製 📋');
  $('#inv-sim').onclick = () => {
    st.invites = (st.invites || 0) + 1;
    st.inviteLog = (st.inviteLog || []).concat(Date.now());
    addPoints(st, 50, '邀請同學成功');
    checkBadges(st);
    completedMissions(st).forEach(ms => notify(st.id, '任務完成', '🎯', `任務「${ms.title}」已達成，快去領取！`));
    saveState(); closeModal(); render(); confetti(60); toast('🎉 同學註冊成功！+50 點', 'success');
  };
}
/* 領取任務獎勵 */
function claimMission(id) {
  const st = me();
  const ms = DATA.missions.find(x => x.id === id) || DATA.campaigns.find(x => x.id === id);
  const p = ms.scope ? campaignProgress(st, ms) : missionProgress(st, ms);
  const key = claimKey(st, ms);
  if (p < ms.target || DATA.missionClaims[key]) return;
  DATA.missionClaims[key] = true;
  addPoints(st, ms.rewardPoints, `完成任務「${ms.title}」`);
  checkBadges(st);
  saveState(); render(); confetti(100);
  toast(`🎯 領取成功！+${ms.rewardPoints} 點`, 'success');
}
/* 取消訂單 */
function cancelOrder(id) {
  const o = DATA.orders.find(x => x.id === id);
  confirmBox('取消訂單', `確定取消「${esc(o.mealName)} × ${o.quantity}」嗎？已使用的積分會退回，本筆獲得的積分會收回。`, '確定取消', () => {
    if (o.status !== '待取餐') return;
    o.status = '已取消';
    const m = mealOf(o.mealId); if (m) m.stockLeft += o.quantity;
    const st = studentOf(o.studentId);
    st.points += (o.pointsUsed || 0) - (o.pointsEarned || 0);
    st.totalPointsEarned = Math.max(0, st.totalPointsEarned - (o.pointsEarned || 0));
    notify('vendor:' + o.restaurantId, '訂單取消', '↩️', `訂單 ${o.pickupCode}（${o.mealName}）已被取消`);
    saveState(); render(); toast('訂單已取消，庫存已釋出', 'success');
  }, true);
}
/* 店家上架驚喜盲盒 */
function openBlindBox() {
  const rid = myRestaurantId();
  openModal(`<div class="modal-head"><h3>🎁 上架驚喜盲盒</h3><button class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <p class="small">把當天剩餘的餐點隨機組合成「驚喜盲盒」，以固定低價出售，增加趣味性。</p>
    <div class="grid grid-2"><label class="field"><span>盲盒原價值（元）</span><input type="number" id="bb-orig" value="120" min="30"></label><label class="field"><span>盲盒售價（元）</span><input type="number" id="bb-price" value="49" min="10"></label>
    <label class="field"><span>份數</span><input type="number" id="bb-qty" value="5" min="1"></label></div>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-action="close-modal">取消</button><button class="btn orange" id="bb-ok">上架</button></div>`);
  $('#bb-ok').onclick = () => {
    const orig = parseInt($('#bb-orig').value, 10) || 120, price = parseInt($('#bb-price').value, 10) || 49, qty = parseInt($('#bb-qty').value, 10) || 5;
    const meal = { id: 'M' + String(Date.now()).slice(-6), restaurantId: rid, name: '驚喜盲盒', category: '盲盒', originalPrice: orig, savePrice: price, discount: +(price / orig).toFixed(2), stockTotal: qty, stockLeft: qty, isSaveItem: true, calories: 700, tags: ['驚喜'], allergens: ['依內容而定'], emoji: '🎁', carbSavedKg: 1.5, costPrice: Math.round(orig * 0.3), avgDailySold: qty, sellThrough: 0.9, deadlineAt: null, availableUntil: '' };
    DATA.meals.push(meal);
    refreshDemoDeadlines();
    notifyFavorites(meal);
    saveState(); closeModal(); render(); confetti(50); toast('🎁 驚喜盲盒已上架！', 'success');
  };
}
/* AI 月報（打字效果） */
function genReport() {
  const text = AI.monthlyReport(campusStats(30));
  const box = $('#report-box');
  box.innerHTML = `<div class="report-text" id="report-text"></div><div class="row" style="margin-top:8px"><button class="btn ghost sm" id="report-copy">📋 複製全文</button><span class="tiny muted">${text.length} 字</span></div>`;
  $('#report-copy').onclick = () => copyText(text, '月報已複製，可直接貼進校刊或簡報 📋');
  const el = $('#report-text');
  let i = 0;
  const timer = setInterval(() => { i += 4; el.textContent = text.slice(0, i); if (i >= text.length) clearInterval(timer); }, 16);
}

/* =====================================================================
 * 事件委派：所有 data-action 按鈕都在這裡處理
 * ===================================================================== */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  // 點擊下拉面板以外的地方 → 關閉面板
  if (!e.target.closest('.dropdown') && !(el && /toggle-(notif|settings)/.test(el.dataset.action))) { const host = $('#dropdown-host'); if (host) host.innerHTML = ''; }
  if (e.target.matches('[data-close-backdrop]')) { closeModal(); return; }
  if (!el) return;
  const a = el.dataset.action, id = el.dataset.id, v = el.dataset.v;
  const st = me();
  switch (a) {
    case 'close-modal': closeModal(); break;
    case 'login': openLogin(el.dataset.role); break;
    case 'logout': logout(); break;
    case 'reset-demo': if (!DATA.session || DATA.session.role !== 'vendor') break; confirmBox('🔄 重設示範資料', '將清除所有交易、積分、新增的餐廳等變更，回到初始示範狀態，確定嗎？', '確定重設', resetDemoData, true); break;
    case 'go': if (el.tagName !== 'A') location.hash = el.dataset.href; break;
    case 'map-view': ui.restView = 'map'; break;
    case 'toggle-notif': {
      const host = $('#dropdown-host');
      if ($('#notif-panel')) { host.innerHTML = ''; break; }
      host.innerHTML = notifPanel();
      myNotifications().forEach(n => { n.read = true; });
      saveState(); updateBell();
      break;
    }
    case 'toggle-settings': { const host = $('#dropdown-host'); host.innerHTML = $('#settings-panel') ? '' : settingsPanel(); break; }
    case 'read-all': myNotifications().forEach(n => { n.read = true; }); saveState(); updateBell(); $('#dropdown-host').innerHTML = notifPanel(); break;
    case 'font': DATA.settings.fontScale = Math.max(0.85, Math.min(1.3, +((DATA.settings.fontScale || 1) + v * 0.1).toFixed(2))); saveState(); document.documentElement.style.setProperty('--font-scale', DATA.settings.fontScale); $('#dropdown-host').innerHTML = settingsPanel(); break;
    // ---- 學生端 ----
    case 'add-cart': addToCart(id, 1); break;
    case 'reserve': openReserve(id); break;
    case 'group-create': createGroup(id); break;
    case 'group-share': { const g = DATA.groups.find(x => x.id === id); const m = mealOf(g.mealId); copyText(`一起來揪「${m.name}」惜食團！湊滿 4 人只要 $${Math.round(m.savePrice * 0.9)}，還各得 20 點 👉 ${CONFIG.appName} #/student/groups`, '揪團連結已複製（模擬分享）📤'); break; }
    case 'group-sim': {
      const g = DATA.groups.find(x => x.id === id);
      const cand = DATA.students.filter(s => !g.members.includes(s.id));
      const pick = cand[Math.floor(Math.random() * cand.length)];
      g.members.push(pick.id);
      toast(`👋 ${esc(pick.name)} 加入了揪團（${g.members.length}/${g.target}）`);
      if (g.members.length >= g.target) completeGroup(g);
      saveState(); render(); break;
    }
    case 'group-join': { const g = DATA.groups.find(x => x.id === id); if (!g.members.includes(st.id)) g.members.push(st.id); if (g.members.length >= g.target) completeGroup(g); saveState(); render(); break; }
    case 'rest-filter': ui.restFilter = v; render(); break;
    case 'rest-view': ui.restView = v; render(); break;
    case 'toggle-fav': {
      const i = st.favoriteRestaurants.indexOf(id);
      if (i >= 0) st.favoriteRestaurants.splice(i, 1); else st.favoriteRestaurants.push(id);
      saveState(); render(); toast(i >= 0 ? '已取消收藏' : '❤️ 已收藏，上架惜食時會通知你'); break;
    }
    case 'cart-qty': {
      const line = DATA.cart.find(c => c.mealId === id); const m = mealOf(id);
      line.qty += parseInt(v, 10);
      if (line.qty > m.stockLeft) { line.qty = m.stockLeft; toast(`只剩 ${m.stockLeft} 份`, 'warn'); }
      if (line.qty <= 0) DATA.cart = DATA.cart.filter(c => c.mealId !== id);
      saveState(); render(); break;
    }
    case 'order-tab': ui.orderTab = v; render(); break;
    case 'cancel-order': cancelOrder(id); break;
    case 'resv-now': { const rv = DATA.reservations.find(x => x.id === id); fulfilReservation(rv); saveState(); ui.orderTab = 'pending'; render(); if (rv.status === '已成立') { confetti(80); toast('📅 預約訂單已成立！', 'success'); } break; }
    case 'resv-cancel': { const rv = DATA.reservations.find(x => x.id === id); rv.status = '已取消'; saveState(); render(); break; }
    case 'star': { const form = el.closest('form'); form.dataset.val = v; $$('[data-action=star]', form).forEach(b => b.classList.toggle('on', parseInt(b.dataset.v, 10) <= parseInt(v, 10))); break; }
    case 'claim': claimMission(id); break;
    case 'invite': openInvite(); break;
    case 'next-week': confirmBox('⏭️ 模擬下一週', '週榜與週任務將重置（模擬每週一 00:00），確定嗎？', '進入下一週', () => { DATA.weekStart = Date.now(); DATA.weekNo += 1; notify(st.id, '新的一週', '📅', '新的一週開始了！週任務已重置'); saveState(); render(); toast('📅 已進入新的一週', 'success'); }); break;
    case 'rank-tab': ui.rankTab = v; render(); break;
    case 'rank-period': ui.rankPeriod = v; render(); break;
    case 'redeem': redeem(id); break;
    case 'donate': donate(el.dataset.method); break;
    case 'use-voucher': { const vc = DATA.vouchers.find(x => x.id === id); vc.used = true; saveState(); render(); break; }
    case 'toggle-chat': ui.chatOpen = !ui.chatOpen; render(); if (ui.chatOpen) { const inp = $('.chat-panel:not(.chat-embed) .chat-input input'); if (inp) inp.focus(); } break;
    case 'chat-suggest': sendChat(el.dataset.role, el.dataset.text); break;
    // ---- 店家端 ----
    case 'stock': { const m = mealOf(id); m.stockLeft = Math.max(0, Math.min(m.stockTotal + 50, m.stockLeft + parseInt(v, 10))); if (m.stockLeft > m.stockTotal) m.stockTotal = m.stockLeft; saveState(); render(); break; }
    case 'ai-discount': openAIDiscount(id); break;
    case 'meal-edit': openMealForm(id || null); break;
    case 'meal-delete': { const m = mealOf(id); confirmBox('刪除餐點', `確定刪除「${esc(m.name)}」嗎？`, '刪除', () => { DATA.meals = DATA.meals.filter(x => x.id !== id); DATA.cart = DATA.cart.filter(c => c.mealId !== id); saveState(); render(); toast('已刪除餐點'); }, true); break; }
    case 'blind-box': openBlindBox(); break;
    case 'verify-row': if (verifyPickup(myRestaurantId(), el.dataset.code)) render(); break;
    case 'relist': { const o = DATA.orders.find(x => x.id === id); const m = mealOf(o.mealId); if (m) m.stockLeft += o.quantity; o.relisted = true; saveState(); render(); toast(`已重新上架 ${o.quantity} 份「${esc(o.mealName)}」`, 'success'); break; }
    case 'vorder-filter': ui.vendorOrderFilter = v; render(); break;
    case 'apply-discount': { const m = mealOf(id); const s = AI.suggestDiscount(m, minutesUntil(m.deadlineAt)); applyDiscount(m, s.discount, s.savePrice); render(); toast(`✨ 已套用 ${discountText(s.discount)}：${esc(m.name)} $${s.savePrice}`, 'success'); confetti(40); break; }
    case 'apply-all-discount': {
      const list = DATA.meals.filter(m => m.restaurantId === myRestaurantId() && m.stockLeft > 0);
      list.forEach(m => { const s = AI.suggestDiscount(m, minutesUntil(m.deadlineAt)); applyDiscount(m, s.discount, s.savePrice); });
      render(); confetti(80); toast(`✨ 已一鍵套用 ${list.length} 道餐點的 AI 建議折扣`, 'success'); break;
    }
    case 'apply-prep': {
      const t = new Date(); t.setDate(t.getDate() + 1);
      AI.prepSuggestion(myRestaurantId(), t, todayContext(t)).rows.forEach(x => { x.meal.plannedTomorrow = x.suggest; });
      saveState(); toast('✅ 已存為明日備餐計畫', 'success'); break;
    }
    // ---- 校方端 ----
    case 'export-csv': exportCSV(); break;
    case 'toggle-rest': { const r = restaurantOf(id); r.status = r.status === '合作中' ? '暫停合作' : '合作中'; saveState(); render(); toast(`${esc(r.name)}：${r.status}`); break; }
    case 'gen-report': genReport(); break;
  }
});

/* 開關類（checkbox / select）的變更事件 */
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'dark-toggle') { DATA.settings.dark = el.checked; saveState(); document.body.classList.toggle('dark', el.checked); destroyCharts(); render(); return; }
  if (el.id === 'vendor-switch') {
    DATA.session.restaurantId = el.value; ui.aiCtx = null; ui.chatLog.vendor = [];
    saveState(); render(); toast(`已切換到 ${esc(restaurantOf(el.value).name)}`, 'success'); return;
  }
  if (el.dataset.action === 'toggle-save') {
    const m = mealOf(el.dataset.id);
    m.isSaveItem = el.checked;
    if (m.isSaveItem) { if (!m.discount || m.discount >= 1) m.discount = 0.5; m.savePrice = Math.round(m.originalPrice * m.discount); refreshDemoDeadlines(); notifyFavorites(m); toast(`🔥 「${esc(m.name)}」已設為惜食品項（${discountText(m.discount)}）`, 'success'); }
    else { m.discount = 1; m.savePrice = m.originalPrice; m.deadlineAt = null; m.availableUntil = ''; toast(`「${esc(m.name)}」已改回一般餐點`); }
    saveState(); render(); return;
  }
  if (el.dataset.action === 'eco-toggle') {
    const st = me(); const t = todayStr();
    st.ecoDates = st.ecoDates || [];
    if (el.checked) { if (!st.ecoDates.includes(t)) st.ecoDates.push(t); toast('🥢 讚！帶環保餐具，記得領取任務獎勵', 'success'); }
    else st.ecoDates = st.ecoDates.filter(d => d !== t);
    saveState(); render();
  }
});

/* 表單送出（聊天、評價等） */
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.dataset.chatForm) {
    e.preventDefault();
    const inp = f.querySelector('input');
    const text = inp.value;
    inp.value = '';
    sendChat(f.dataset.chatForm, text);
  }
});

/* 鍵盤操作：卡片可用 Enter 進入；Esc 關閉彈窗 */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); const host = $('#dropdown-host'); if (host) host.innerHTML = ''; }
  if (e.key === 'Enter' && e.target.matches('[data-action=go]')) location.hash = e.target.dataset.href;
});

/* =====================================================================
 * H. 啟動
 * ===================================================================== */
loadState();
refreshDemoDeadlines();
periodicCheck();
saveState();
window.addEventListener('hashchange', () => { closeModal(); render(); });
// 其他分頁（例如另一個分頁開店家端）改了資料 → 同步
window.addEventListener('storage', e => { if (e.key === CONFIG.storageKey) { loadState(); render(); } });
setInterval(tickCountdowns, 1000);
setInterval(periodicCheck, 20000);
render();
