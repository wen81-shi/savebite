/* =====================================================================
 * 北大惜食平台 NTPU SaveBite － ai.js（AI 模擬邏輯）
 * ---------------------------------------------------------------------
 * 雛形階段用「規則 + 簡單統計」在前端模擬 AI。
 * 每個函式都寫明 輸入 / 處理 / 輸出，並回傳「可讀的理由說明」。
 * 之後要改接真正的大型語言模型，只要改寫 AI.callAI() 即可（見下方註解）。
 * ===================================================================== */

const AI = {

  /* -------------------------------------------------------------------
   * callAI(prompt)：預留給真正 LLM 的介面
   * 輸入：prompt（字串）
   * 輸出：Promise<string>
   * 之後可改成：
   *   const res = await fetch('https://你的後端/api/chat', {
   *     method: 'POST', headers: { 'Content-Type': 'application/json' },
   *     body: JSON.stringify({ prompt })
   *   });
   *   return (await res.json()).text;
   * ※ 金鑰請放在後端，不要寫在前端程式裡。
   * ------------------------------------------------------------------- */
  async callAI(prompt) {
    // 雛形：直接回傳 null，由呼叫端改用規則式回覆
    return null;
  },

  /* 天氣、活動係數（剩食預測用） */
  weatherCoef: { '晴': 1.0, '陰': 0.97, '雨': 0.88 },
  eventCoef: { '': 1.0, '無': 1.0, '期中考週': 1.1, '期末考週': 1.1, '考試週': 1.1, '連假前': 0.7 },
  weekdayName: ['週日', '週一', '週二', '週三', '週四', '週五', '週六'],

  /* 取某餐廳歷史紀錄（beforeDate 之前，依日期排序） */
  _history(restaurantId, beforeDate) {
    return DATA.dailyWaste
      .filter(r => (restaurantId === 'all' || r.restaurantId === restaurantId) && (!beforeDate || r.date < beforeDate))
      .sort((a, b) => a.date.localeCompare(b.date));
  },
  _avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; },
  _std(arr) { const m = this._avg(arr); return arr.length ? Math.sqrt(this._avg(arr.map(x => (x - m) ** 2))) : 0; },

  /* -------------------------------------------------------------------
   * 1. 剩食預測 forecastWaste
   * 輸入：restaurantId、date（Date 物件）、ctx = { weather, event }
   * 處理：同星期幾最近 4 週的移動平均 × 天氣係數（雨 0.88）× 活動係數（考試週 1.1、連假前 0.7）
   * 輸出：{ demand 預估來客, prepared 預估備餐, waste 預估剩食份數, wasteRate, confidence, perMeal[], reason }
   * ------------------------------------------------------------------- */
  forecastWaste(restaurantId, date, ctx) {
    ctx = ctx || {};
    const dateStr = ymd(date);
    const dow = date.getDay();
    const hist = this._history(restaurantId, dateStr);
    let same = hist.filter(r => r.dayOfWeek === dow).slice(-4);
    if (same.length === 0) same = hist.slice(-7);
    const meals = DATA.meals.filter(m => m.restaurantId === restaurantId);
    // 沒有歷史資料（新加入的餐廳）→ 用餐點的平均銷量推估
    if (same.length === 0) {
      const base = meals.reduce((a, m) => a + (m.avgDailySold || 15), 0) || 60;
      return {
        demand: Math.round(base), prepared: Math.round(base * 1.1), waste: Math.round(base * 0.05), wasteRate: 0.05, confidence: 0.55,
        perMeal: meals.filter(m => m.isSaveItem).map(m => ({ meal: m, left: Math.max(0, Math.round(m.stockLeft * 0.3)) })),
        reason: '此餐廳剛加入平台，尚無歷史資料，先以餐點平均銷量推估，信心度較低。'
      };
    }
    // 移除舊資料中的天氣/活動影響，得到「純粹的星期基準」
    const normDemand = same.map(r => (r.sold + r.savedBySaveBite) / ((this.weatherCoef[r.weather] || 1) * (this.eventCoef[r.event] || 1)));
    const ma = this._avg(normDemand);
    const wC = this.weatherCoef[ctx.weather] || 1;
    const eC = this.eventCoef[ctx.event || ''] || 1;
    const demand = ma * wC * eC;
    const prepared = this._avg(same.map(r => r.prepared));
    // 預估剩食 = 平常備餐量 − 預估需求（需求已含惜食售出）
    const waste = Math.max(0, Math.round(prepared - demand));
    const cv = this._std(normDemand) / Math.max(1, ma);
    const confidence = Math.max(0.6, Math.min(0.95, 1 - cv * 2 - (same.length < 4 ? 0.1 : 0)));
    // 各惜食餐點預估剩餘：依目前剩餘量 × 需求變化
    const totalSold = meals.reduce((a, m) => a + (m.avgDailySold || 10), 0) || 1;
    const perMeal = meals.filter(m => m.isSaveItem || m.stockLeft > 0).map(m => {
      const share = (m.avgDailySold || 10) / totalSold;
      const expectedMore = Math.round(share * demand * 0.15); // 惜食時段後段約再賣出 15% 的需求
      return { meal: m, left: Math.max(0, m.stockLeft - expectedMore) };
    });
    const reasonParts = [
      `以近 ${same.length} 個${this.weekdayName[dow]}的平均來客 ${Math.round(ma)} 份為基準`,
      wC !== 1 ? `${ctx.weather}天係數 ×${wC}` : '天氣正常',
      eC !== 1 ? `${ctx.event}係數 ×${eC}` : '無特殊活動'
    ];
    return {
      demand: Math.round(demand), prepared: Math.round(prepared), waste, wasteRate: waste / Math.max(1, prepared),
      confidence, perMeal, reason: reasonParts.join('，') + `，預估今日來客 ${Math.round(demand)} 份。`
    };
  },

  /* -------------------------------------------------------------------
   * 1-b. 預測 vs 實際（畫折線圖用）
   * 輸入：restaurantId、days（往回幾天）
   * 處理：對每一天只用「那天以前」的資料預測，再與實際剩餘（未售出）比較
   * 輸出：{ labels[], predicted[], actual[], mape }
   * ------------------------------------------------------------------- */
  forecastSeries(restaurantId, days) {
    const rows = this._history(restaurantId).slice(-days);
    const labels = [], predicted = [], actual = [];
    rows.forEach(r => {
      const d = new Date(r.date + 'T12:00:00');
      const f = this.forecastWaste(restaurantId, d, { weather: r.weather, event: r.event });
      labels.push(r.date.slice(5));
      predicted.push(f.demand);
      actual.push(r.sold + r.savedBySaveBite);
    });
    const errs = actual.map((a, i) => Math.abs(a - predicted[i]) / Math.max(1, a));
    return { labels, predicted, actual, mape: this._avg(errs) };
  },

  /* -------------------------------------------------------------------
   * 2. 動態折扣建議 suggestDiscount
   * 輸入：meal（餐點物件）、minutesLeft（距截止分鐘數）
   * 處理：剩餘比例 >50% 且 <60 分鐘 → 5 折；>50% 時間充裕 → 6 折；30–50% → 7 折；<30% → 8 折；
   *       歷史售完率高（>0.88）則折扣放淺一級；最低不低於成本價
   * 輸出：{ discount, savePrice, extraSold, extraRevenue, reason }
   * ------------------------------------------------------------------- */
  suggestDiscount(meal, minutesLeft) {
    const ratio = meal.stockLeft / Math.max(1, meal.stockTotal);
    if (minutesLeft == null || isNaN(minutesLeft)) minutesLeft = 90;
    let d, rule;
    if (ratio > 0.5 && minutesLeft < 60) { d = 0.5; rule = `剩餘 ${Math.round(ratio * 100)}%（超過一半）且距截止不到 60 分鐘`; }
    else if (ratio > 0.5) { d = 0.6; rule = `剩餘 ${Math.round(ratio * 100)}%（超過一半），還有 ${minutesLeft} 分鐘`; }
    else if (ratio >= 0.3) { d = 0.7; rule = `剩餘 ${Math.round(ratio * 100)}%（30–50%）`; }
    else { d = 0.8; rule = `剩餘僅 ${Math.round(ratio * 100)}%（低於 30%）`; }
    let extra = '';
    if ((meal.sellThrough || 0) > 0.88 && d < 0.8) { d = +(d + 0.1).toFixed(1); extra = `，且歷史售完率 ${Math.round(meal.sellThrough * 100)}% 很高，折扣可放淺一級`; }
    let price = Math.round(meal.originalPrice * d);
    const floor = meal.costPrice || Math.round(meal.originalPrice * 0.35);
    let floorNote = '';
    if (price < floor) { price = floor; d = +(floor / meal.originalPrice).toFixed(2); floorNote = `（已調整為不低於成本價 ${floor} 元）`; }
    // 簡單價格彈性：折扣越深，剩餘份數賣出機率越高
    const sellProb = disc => Math.min(0.98, 0.35 + (1 - disc) * 1.2);
    const curDisc = meal.isSaveItem ? meal.discount : 1;
    const extraSold = Math.max(0, Math.round(meal.stockLeft * (sellProb(d) - sellProb(curDisc))));
    const extraRevenue = Math.round(extraSold * price);
    let note = '';
    if (meal.isSaveItem && curDisc < d) note = `目前 ${discountText(curDisc)}已經偏深，剩餘量不多，可把折扣調淺、每份多收 ${price - meal.savePrice} 元，`;
    return {
      discount: d, savePrice: price, extraSold, extraRevenue: note ? Math.round(Math.min(meal.stockLeft, meal.stockLeft * sellProb(d)) * (price - meal.savePrice)) : extraRevenue,
      reason: `${rule}${extra}，${note}建議 ${discountText(d)}${floorNote}，預估可多賣 ${extraSold} 份、多收 ${extraRevenue} 元，同時少丟 ${extraSold} 份剩食。`
    };
  },

  /* -------------------------------------------------------------------
   * 3. 備餐量建議 prepSuggestion
   * 輸入：restaurantId、date（明天）、ctx = { weather, event }
   * 處理：預測需求 × 各餐點歷史銷量占比 × 1.05 安全係數
   * 輸出：[{ meal, today, suggest, diff }]、說明文字
   * ------------------------------------------------------------------- */
  prepSuggestion(restaurantId, date, ctx) {
    const f = this.forecastWaste(restaurantId, date, ctx);
    const meals = DATA.meals.filter(m => m.restaurantId === restaurantId);
    const totalSold = meals.reduce((a, m) => a + (m.avgDailySold || 10), 0) || 1;
    const hist = this._history(restaurantId).slice(-28);
    const avgDemand = this._avg(hist.map(r => r.sold + r.savedBySaveBite)) || f.demand;
    const scale = f.demand / Math.max(1, avgDemand);
    const rows = meals.map(m => {
      const suggest = Math.max(5, Math.round((m.avgDailySold || 10) * scale * 1.05 + 0.5));
      return { meal: m, today: m.stockTotal, suggest, diff: suggest - m.stockTotal };
    });
    return {
      rows, demand: f.demand,
      reason: `${this.weekdayName[date.getDay()]}預估需求為平日平均的 ${Math.round(scale * 100)}%（${f.reason.replace(/。$/, '')}），各餐點依歷史銷量占比分配，再乘上 1.05 安全係數。`
    };
  },

  /* -------------------------------------------------------------------
   * 4. 剩食原因分析 wasteCauseAnalysis
   * 輸入：restaurantId（或 'all'）
   * 處理：依星期、天氣、活動分組計算剩食率，找出高於平均最多的組別；再看負評關鍵字
   * 輸出：{ avgRate, findings[]（文字）, suggestions[3], byWeekday[] }
   * ------------------------------------------------------------------- */
  wasteCauseAnalysis(restaurantId) {
    const rows = this._history(restaurantId);
    if (!rows.length) return { avgRate: 0, findings: ['資料不足，累積 7 天以上的紀錄後即可分析。'], suggestions: ['先開始記錄每日備餐與剩食量', '設定惜食時段並上架 2–3 道惜食品項', '鼓勵學生留下評價'], byWeekday: [] };
    const rate = r => r.wasted / Math.max(1, r.prepared);
    const avgRate = this._avg(rows.map(rate));
    const group = keyFn => {
      const g = {};
      rows.forEach(r => { const k = keyFn(r); if (k === '' || k == null) return; (g[k] = g[k] || []).push(rate(r)); });
      return Object.entries(g).map(([k, v]) => ({ key: k, rate: this._avg(v), n: v.length }));
    };
    const byWeekday = group(r => r.dayOfWeek).map(x => ({ ...x, label: this.weekdayName[x.key] }));
    const byWeather = group(r => r.weather);
    const byEvent = group(r => r.event);
    const findings = [];
    const worstDay = byWeekday.slice().sort((a, b) => b.rate - a.rate)[0];
    const reasonOfDay = { 5: '學生週五下午陸續返鄉，但備餐量沒有跟著調降', 6: '週末留校學生少', 0: '週日晚上返校前用餐人數少', 1: '週一上午課多、用餐時間分散' };
    if (worstDay && worstDay.rate > avgRate) findings.push(`${worstDay.label}剩食率 ${(worstDay.rate * 100).toFixed(1)}%，高出平均 ${Math.round((worstDay.rate / Math.max(0.001, avgRate) - 1) * 100)}%，可能原因：${reasonOfDay[worstDay.key] || '來客數波動大'}。`);
    const rain = byWeather.find(x => x.key === '雨');
    if (rain && rain.rate > avgRate * 1.05) findings.push(`雨天剩食率 ${(rain.rate * 100).toFixed(1)}%，比平均高 ${Math.round((rain.rate / avgRate - 1) * 100)}%，下雨時學生較少出門用餐。`);
    const holiday = byEvent.find(x => x.key === '連假前');
    if (holiday) findings.push(`連假前剩食率 ${(holiday.rate * 100).toFixed(1)}%，需提前減少備餐。`);
    const exam = byEvent.find(x => x.key === '期末考週' || x.key === '期中考週');
    if (exam) findings.push(`考試週剩食率 ${(exam.rate * 100).toFixed(1)}%，來客增加但時段集中，${exam.rate < avgRate ? '表現優於平均' : '尖峰後剩餘偏多'}。`);
    // 評論中的負面關鍵字
    const reviews = DATA.orders.filter(o => o.comment && (restaurantId === 'all' || o.restaurantId === restaurantId));
    const s = this.sentiment(reviews.map(o => o.comment));
    const negWords = s.keywords.filter(k => k.sentiment === 'neg').slice(0, 2).map(k => `「${k.word}」`);
    if (negWords.length) findings.push(`顧客評論中出現 ${negWords.join('、')} 等負評，口味問題也可能讓餐點賣不完。`);
    const suggestions = [
      worstDay ? `${worstDay.label}備餐量下調 ${Math.min(25, Math.max(8, Math.round((worstDay.rate - avgRate) * 200)))}%，並提早 30 分鐘啟動惜食。` : '依星期調整備餐量。',
      '雨天自動套用 AI 動態折扣，並推播給收藏本店的學生。',
      negWords.length ? `針對 ${negWords.join('、')} 調整口味，並觀察一週評價變化。` : '惜食品項輪替，避免同一道菜連續剩下。'
    ];
    return { avgRate, findings, suggestions, byWeekday };
  },

  /* -------------------------------------------------------------------
   * 5. 個人化推薦 recommend
   * 輸入：student（學生物件）、limit（幾道）
   * 處理：加權分數 = 偏好符合 40% + 折扣 30% + 距離 15% + 新鮮度 15%
   *       吃素者排除葷食、排除含過敏原的餐點
   * 輸出：[{ meal, restaurant, score, reason }]
   * ------------------------------------------------------------------- */
  recommend(student, limit) {
    limit = limit || 3;
    const p = student.preferences || {};
    const pastMeals = DATA.orders.filter(o => o.studentId === student.id && o.status !== '已取消').map(o => DATA.meals.find(m => m.id === o.mealId)).filter(Boolean);
    const pastCats = new Set(pastMeals.map(m => m.category));
    const maxDist = Math.max(...DATA.restaurants.map(r => r.distanceM || 300), 1);
    const now = Date.now();
    const list = DATA.meals.filter(m => m.isSaveItem && m.stockLeft > 0 && (!m.deadlineAt || m.deadlineAt > now)).map(m => {
      const r = DATA.restaurants.find(x => x.id === m.restaurantId);
      if (!r || r.status === '暫停合作') return null;
      if (p.vegetarian && !m.tags.includes('素')) return null;
      if ((p.allergens || []).some(a => m.allergens.includes(a))) return null;
      const why = [];
      let pref = 0.3;
      if (p.spicy && m.tags.includes('辣')) { pref += 0.3; why.push('你喜歡辣'); }
      if (!p.spicy && m.tags.includes('辣')) pref -= 0.2;
      if (m.savePrice <= (p.budget || 80)) { pref += 0.25; why.push(`預算 ${p.budget || 80} 內`); }
      if ((student.favoriteRestaurants || []).includes(r.id)) { pref += 0.15; why.push(`是你收藏的${r.name}`); }
      if (pastCats.has(m.category)) { pref += 0.1; why.push(`你常吃${m.category}`); }
      if (p.vegetarian) why.push('符合素食');
      const discScore = 1 - m.discount;
      const distScore = 1 - (r.distanceM || 300) / maxDist;
      const minsLeft = m.deadlineAt ? (m.deadlineAt - now) / 60000 : 90;
      const fresh = Math.max(0, Math.min(1, minsLeft / 120));
      const score = Math.min(1, pref) * 0.4 + discScore * 2 * 0.3 + distScore * 0.15 + fresh * 0.15;
      const reason = `${why.length ? why.join('、') : '今日熱門惜食'}，這道${m.name} ${discountText(m.discount)}只要 ${m.savePrice} 元（省 ${m.originalPrice - m.savePrice} 元），距離約 ${r.distanceM || 300} 公尺。`;
      return { meal: m, restaurant: r, score, reason };
    }).filter(Boolean);
    return list.sort((a, b) => b.score - a.score).slice(0, limit);
  },

  /* -------------------------------------------------------------------
   * 6. AI 小幫手 chat（關鍵字比對；預留 callAI）
   * 輸入：role（'student' | 'vendor'）、text（使用者輸入）、ctx（{ student } 或 { restaurantId }）
   * 處理：先嘗試 callAI，沒有回覆就用關鍵字規則
   * 輸出：Promise<string>（回覆文字，可含簡單 HTML）
   * ------------------------------------------------------------------- */
  async chat(role, text, ctx) {
    const llm = await this.callAI(`[${role}] ${text}`);
    if (llm) return llm;
    const t = text.trim();
    const live = DATA.meals.filter(m => m.isSaveItem && m.stockLeft > 0 && (!m.deadlineAt || m.deadlineAt > Date.now()));
    const rName = id => (DATA.restaurants.find(r => r.id === id) || {}).name || '';
    if (role === 'student') {
      const st = ctx.student;
      if (/素/.test(t)) {
        const veg = live.filter(m => m.tags.includes('素')).sort((a, b) => a.savePrice - b.savePrice).slice(0, 3);
        if (!veg.length) return '目前沒有素食惜食餐點，我會在有新的素食惜食時通知你 🌱';
        return '目前便宜的素食惜食有：<br>' + veg.map(m => `・${rName(m.restaurantId)}「${m.name}」${m.savePrice} 元（${discountText(m.discount)}，剩 ${m.stockLeft} 份）`).join('<br>');
      }
      if (/便宜|省錢|最低|划算/.test(t)) {
        const c = live.slice().sort((a, b) => a.savePrice - b.savePrice).slice(0, 3);
        return '最便宜的惜食前三名：<br>' + c.map(m => `・${rName(m.restaurantId)}「${m.name}」只要 ${m.savePrice} 元`).join('<br>');
      }
      const rw = DATA.rewards.find(r => t.includes(r.name) || (r.name.includes('珍珠奶茶') && /珍奶/.test(t)) || (r.name.includes('紅茶') && /紅茶/.test(t)) || (r.name.includes('咖啡') && /咖啡/.test(t)));
      if (rw && /差|幾點|多少|換/.test(t)) {
        const diff = rw.cost - st.points;
        return diff > 0 ? `換「${rw.name}」需要 ${rw.cost} 點，你目前有 ${st.points} 點，還差 <b>${diff}</b> 點。大約再惜食 ${Math.ceil(diff / 45)} 次就夠囉！` : `你有 ${st.points} 點，已經可以換「${rw.name}」（${rw.cost} 點）了！到兌換商城看看 🎁`;
      }
      if (/積分|點數|幾點/.test(t)) return `你目前有 ${st.points} 點，累計獲得 ${st.totalPointsEarned} 點，等級 Lv${levelOf(st.totalPointsEarned).level}「${levelOf(st.totalPointsEarned).title}」。`;
      if (/推薦|吃什麼|吃啥|午餐|晚餐/.test(t)) {
        const rec = this.recommend(st, 3);
        return rec.length ? '根據你的偏好，推薦：<br>' + rec.map(r => `・${r.reason}`).join('<br>') : '目前沒有符合你偏好的惜食餐點，晚點再來看看！';
      }
      if (/截止|快結束|趕快/.test(t)) {
        const soon = live.filter(m => m.deadlineAt).sort((a, b) => a.deadlineAt - b.deadlineAt).slice(0, 3);
        return '最快截止的惜食：<br>' + soon.map(m => `・${rName(m.restaurantId)}「${m.name}」${m.availableUntil} 截止`).join('<br>');
      }
      if (/碳|環保|樹/.test(t)) {
        const s = studentStats(st.id);
        return `你已經救下 ${s.meals} 份餐點、減碳 ${s.carbon.toFixed(1)} 公斤，等於 ${(s.carbon / CONFIG.treeKgPerYear).toFixed(1)} 棵樹一年的吸碳量 🌳`;
      }
      if (/取餐|訂單/.test(t)) {
        const pending = DATA.orders.filter(o => o.studentId === st.id && o.status === '待取餐');
        return pending.length ? `你有 ${pending.length} 筆待取餐訂單，取餐碼：${pending.map(o => `<b>${o.pickupCode}</b>`).join('、')}，記得在期限內取餐喔！` : '你目前沒有待取餐的訂單。';
      }
      return '我可以幫你：找「便宜的素食」、查「還差幾點換珍奶」、「推薦」今天吃什麼、看「快截止」的惜食、查「減碳」成果 😊';
    }
    // ---- 店家端 ----
    const rid = ctx.restaurantId;
    const myMeals = DATA.meals.filter(m => m.restaurantId === rid);
    const meal = myMeals.find(m => t.includes(m.name) || t.includes(m.name.replace(/便當|飯|麵$/, '')));
    if (meal && /備|準備|做多少|多少/.test(t)) {
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
      const p = this.prepSuggestion(rid, tomorrow, todayContext(tomorrow));
      const row = p.rows.find(r => r.meal.id === meal.id);
      return `「${meal.name}」明天建議備 <b>${row.suggest}</b> 份（今天備 ${row.today} 份，${row.diff >= 0 ? '多' : '少'} ${Math.abs(row.diff)} 份）。${p.reason}`;
    }
    if (meal && /折|價|便宜/.test(t)) {
      const s = this.suggestDiscount(meal, minutesUntil(meal.deadlineAt));
      return `「${meal.name}」${s.reason}`;
    }
    if (/備|準備/.test(t)) {
      const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
      const p = this.prepSuggestion(rid, tomorrow, todayContext(tomorrow));
      return '明天各餐點建議備餐量：<br>' + p.rows.map(r => `・${r.meal.name}：${r.suggest} 份（${r.diff >= 0 ? '↑' : '↓'}${Math.abs(r.diff)}）`).join('<br>');
    }
    if (/剩食|浪費|原因/.test(t)) {
      const a = this.wasteCauseAnalysis(rid);
      return a.findings.slice(0, 2).join('<br>') + '<br>建議：' + a.suggestions[0];
    }
    if (/營收|收入|賺/.test(t)) {
      const k = vendorKpi(rid);
      return `今天營收 ${money(k.revenue)}，其中惜食收入 ${money(k.saveRevenue)}，惜食售出 ${k.saveSold} 份。`;
    }
    if (/折扣|打折/.test(t)) {
      const list = myMeals.filter(m => m.stockLeft > 0).map(m => ({ m, s: this.suggestDiscount(m, minutesUntil(m.deadlineAt)) }));
      return '各餐點建議折扣：<br>' + list.map(x => `・${x.m.name}：${discountText(x.s.discount)}（${x.s.savePrice} 元）`).join('<br>');
    }
    return `可以問我：「今天該備多少${(myMeals[0] || {}).name || '餐點'}？」、「${(myMeals[1] || myMeals[0] || {}).name || '餐點'}建議打幾折？」、「為什麼會有剩食？」、「今天營收多少？」`;
  },

  /* -------------------------------------------------------------------
   * 7. 評論情緒分析 sentiment
   * 輸入：comments（字串陣列）
   * 處理：正負面詞庫比對（含否定詞「不」的簡單處理）
   * 輸出：{ pos, neu, neg（比例 0~1）, counts, keywords:[{word, count, sentiment}], labels[] }
   * ------------------------------------------------------------------- */
  posWords: ['好吃', '划算', '新鮮', '份量足', '親切', '很快', 'CP 值', '便宜', '推', '濃郁', 'Q', '有意義', '熱騰騰', '環保', '省下'],
  negWords: ['太鹹', '冷掉', '份量比平常少', '太久', '油膩', '乾', '難吃', '貴', '排隊'],
  sentiment(comments) {
    const counts = { pos: 0, neu: 0, neg: 0 };
    const kw = {};
    const labels = comments.map(c => {
      let score = 0;
      this.posWords.forEach(w => { if (c.includes(w) && !c.includes('不' + w)) { score++; kw[w] = kw[w] || { word: w, count: 0, sentiment: 'pos' }; kw[w].count++; } });
      this.negWords.forEach(w => { if (c.includes(w)) { score -= 1.2; kw[w] = kw[w] || { word: w, count: 0, sentiment: 'neg' }; kw[w].count++; } });
      const lab = score > 0.5 ? 'pos' : (score < -0.5 ? 'neg' : 'neu');
      counts[lab]++;
      return lab;
    });
    const total = Math.max(1, comments.length);
    return { pos: counts.pos / total, neu: counts.neu / total, neg: counts.neg / total, counts, labels, keywords: Object.values(kw).sort((a, b) => b.count - a.count) };
  },

  /* -------------------------------------------------------------------
   * 7-1. 評論 AI 回覆 reviewReply（🌶️ 嗆辣店長模式・示範語氣）
   * 輸入：一筆有評分的訂單（星等、評論文字、餐點、實付金額）
   * 處理：先從評論找出重點（太鹹、太貴、份量少、等太久、冷掉、油膩、不新鮮、態度…），
   *       1～2 星依重點直接回嗆，同一個重點有多種說法隨機挑；3 星誠懇回應問題；4～5 星依稱讚內容道謝
   *       （只針對評價內容，不罵髒話、不攻擊外貌或身分；之後可改用 callAI() 交給大型語言模型）
   * 輸出：一句回覆文字
   * ------------------------------------------------------------------- */
  reviewReply(o) {
    const meal = o.mealName || '滷味';
    const c = String(o.comment || '').trim();
    const m = typeof mealOf === 'function' ? mealOf(o.mealId) : null;
    const paid = Math.round((o.paidPrice || 0) / Math.max(1, o.quantity || 1));
    const orig = m ? m.originalPrice : 0;
    const rnd = list => list[Math.floor(Math.random() * list.length)];
    const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const fill = t => t.replace(/\{meal\}/g, meal).replace(/\{paid\}/g, paid).replace(/\{orig\}/g, orig || '原價');
    // 依評論內容找出抱怨／稱讚的重點（可同時命中多個）
    const TOPICS = [
      { key: 'salty', words: ['鹹', '鹽'], harsh: ['嫌鹹？滷味本來就是鹹的，想吃白水煮麵請去別家。', '「加湯」滷味，湯就在旁邊，鹹不會自己加湯？', '口味重是我們的招牌，吃不慣就別點，沒人逼你。', '{meal}的滷汁比例幾年沒變過，鹹不鹹是你的舌頭說了算，不是我們。'], fix: '口味偏鹹的部分我們會再調整滷汁比例，也歡迎取餐時說一聲「少鹹」。', good: '' },
      { key: 'bland', words: ['淡', '沒味', '普通', '中規中矩', '還可以', '一般'], harsh: ['普通？你吃過幾家滷味敢說普通？', '說沒味道之前先想想是不是自己口味太重。', '「普通」兩個字最省事，有本事說說哪裡普通。'], fix: '謝謝你說真話，我們會想辦法讓{meal}更有記憶點。', good: '' },
      { key: 'price', words: ['貴', '價格', '不值', 'CP'], harsh: ['{paid} 元買原價 {orig} 元的{meal}還嫌貴？你去外面買買看。', '惜食價已經打到見骨，還嫌貴就別買，等原價再來比。', '嫌貴可以，但別把惜食的心意講得像在坑你。'], fix: '價格的意見我們收到了，會再評估惜食折扣。', good: '划算' },
      { key: 'portion', words: ['少', '份量', '不夠', '吃不飽'], harsh: ['惜食是當天剩下的好料，想吃到撐請付原價。', '份量不夠就多點一份，評論區不會幫你加料。', '{paid} 元想吃到撐？算盤打得比我們還精。'], fix: '份量的部分我們會盡量裝足，謝謝提醒。', good: '份量足' },
      { key: 'wait', words: ['久', '排隊', '慢', '等很'], harsh: ['排隊就是因為好吃，嫌久就去沒人排的店。', '等不了就早點來，店員不是你的私人廚師。', '尖峰時段一鍋滷味要現煮，你要快的請去買泡麵。'], fix: '讓你久等了，尖峰時段我們會再加快出餐。', good: '很快' },
      { key: 'cold', words: ['冷', '涼', '不熱'], harsh: ['冷掉？取餐時限寫得清清楚楚，是你自己晚到。', '滷味出鍋是燙的，放到涼是你的事。', '下次準時來拿，熱度我們保證，耐心你自己準備。'], fix: '餐點溫度我們會注意，也建議取餐後趁熱吃。', good: '熱騰騰' },
      { key: 'greasy', words: ['油', '膩'], harsh: ['嫌油？滷味不是沙拉，想吃清淡的別點大腸。', '油香就是滷味的靈魂，吃不習慣不代表我們做錯。'], fix: '油膩的意見收到，我們會把浮油再撈乾淨一點。', good: '' },
      { key: 'dry', words: ['乾', '硬'], harsh: ['乾？加湯滷味，湯就在你手邊，自己舀。', '口感硬是你放太久，剛起鍋的時候你沒在。'], fix: '口感偏乾的部分我們會檢查火候，謝謝你。', good: '' },
      { key: 'fresh', words: ['不新鮮', '壞', '臭', '怪味', '酸掉', '過期'], harsh: ['惜食是當天剩餘不是過期，別亂扣帽子。', '說不新鮮請拿出證據，不要一句話抹黑整間店。', '食材每天進貨，你吃到的是今天的，不是你想像的。'], fix: '食材新鮮度我們非常重視，會立刻檢查當天的備料，謝謝告知。', good: '新鮮' },
      { key: 'attitude', words: ['態度', '兇', '不理', '服務', '臉臭'], harsh: ['尖峰時段一個人顧一鍋，你要的是滷味還是陪聊？', '店員忙到沒空對你笑，不代表態度差。', '態度要互相，你怎麼點餐，我們就怎麼回。'], fix: '服務態度的部分我們會檢討，謝謝你願意說出來。', good: '親切' },
      { key: 'yuck', words: ['難吃', '不好吃', '很爛', '雷'], harsh: ['難吃？{meal}一天賣幾十份，就你吃不下去，問題在誰你自己想。', '說難吃很容易，具體哪裡難吃講不出來就別亂評。', '覺得雷就別再點，我們不缺這一單。'], fix: '口味沒讓你滿意很抱歉，可以告訴我們哪裡不合口味嗎？', good: '' },
      { key: 'tasty', words: ['好吃', '美味', '入味', '湯頭', '好喝', '推'], harsh: [], fix: '', good: '好吃' }
    ];
    const hits = TOPICS.filter(t => t.words.some(w => c.includes(w)));
    const quote = c ? `「${c.length > 18 ? c.slice(0, 18) + '…' : c}」` : '';

    if (o.rating <= 2) {
      const lines = [];
      if (quote && Math.random() < 0.7) lines.push(rnd([`${quote}？`, `看到你說${quote}，`, `${quote}，這就是你的評價？`]));
      const bad = hits.filter(t => t.harsh.length);
      if (bad.length) shuffle(bad).slice(0, 2).forEach(t => lines.push(fill(rnd(t.harsh))));
      else if (!c) lines.push(rnd(['一個字都不寫就丟' + (o.rating === 1 ? '一' : '兩') + '顆星，連理由都說不出來？', '不寫原因只給星星，這種評分我們只能當作沒看到。', '默默給低分最簡單，有意見就講清楚。']));
      else lines.push(fill(rnd(o.rating === 1
        ? ['一顆星？{meal}每天現滷，你吃三分鐘就判死刑。', '給一星很簡單，換你煮一鍋看看。', '一顆星就是你全部的意見？那也不必再來了。']
        : ['兩顆星，記住了。滷汁照樣滾，不會為你改味道。', '兩顆星的理由講得這麼含糊，我們也只能回這麼多。', '{meal}賣了這麼久，你是少數不滿意的，請自便。'])));
      lines.push(rnd(['你愛來不來。', '門在那邊，不送。', '滾去別家比比看，比完再回來說話。', '下次想清楚再點。', '愛吃就來，不愛就滾。', '我們的鍋不會為一則負評改味道。', '不滿意就別再點了，位子留給懂吃的人。']));
      return lines.join('');
    }
    if (o.rating === 3) {
      const fixes = hits.filter(t => t.fix).map(t => fill(t.fix));
      const head = quote ? rnd([`謝謝你的回饋${quote}。`, `收到你說的${quote}。`]) : rnd(['謝謝你的三顆星。', '收到你的評分。']);
      return head + (fixes.length ? fixes.slice(0, 2).join('') : fill(rnd(['我們會把{meal}再調整得更好，下次讓你給五星。', '還有進步空間，我們會繼續努力。'])));
    }
    const goods = hits.map(t => t.good).filter(Boolean);
    const praise = goods.length ? `聽到你覺得「${goods[0]}」真的很開心！` : '';
    return (quote && Math.random() < 0.5 ? `謝謝你說${quote}！` : '') + praise + fill(rnd(['謝謝北大同學支持，{meal}等你再來 🧡', '你的好評是店長今天最大的動力，下次見！', '一起惜食又吃得開心，這就是我們做這件事的意義 🌱', '感謝支持，滷汁每天都在等你。']));
  },

  /* -------------------------------------------------------------------
   * 8. 校方月報產生 monthlyReport
   * 輸入：stats（campusStats(30) 的結果）
   * 處理：套用文字模板 + 數據
   * 輸出：約 200 字中文成果摘要
   * ------------------------------------------------------------------- */
  monthlyReport(stats) {
    const best = stats.byRestaurant.slice().sort((a, b) => b.saveMeals - a.saveMeals)[0] || { name: '-', saveMeals: 0 };
    const lowWaste = stats.byRestaurant.slice().sort((a, b) => a.wasteRate - b.wasteRate)[0] || { name: '-', wasteRate: 0 };
    const topDept = stats.byDepartment.slice().sort((a, b) => b.avg - a.avg)[0] || { name: '-', avg: 0 };
    return `【${CONFIG.schoolName}惜食月報】近 30 天，全校透過「${CONFIG.appName}」共救下 ${num(stats.saveMeals)} 份餐點，`
      + `減少約 ${num(Math.round(stats.carbon))} 公斤碳排，相當於 ${num(Math.round(stats.carbon / CONFIG.treeKgPerYear))} 棵樹一年的吸碳量；`
      + `學生累計省下 ${num(stats.savedMoney)} 元，共有 ${stats.participants} 位同學參與（參與率 ${(stats.participationRate * 100).toFixed(0)}%）。`
      + `全校平均剩食率 ${(stats.wasteRate * 100).toFixed(1)}%，若沒有平台推估為 ${(stats.baselineWasteRate * 100).toFixed(1)}%，降幅 ${Math.round((1 - stats.wasteRate / Math.max(0.0001, stats.baselineWasteRate)) * 100)}%。`
      + `本月「惜食之星」為${best.name}（${num(best.saveMeals)} 份），剩食率最低的是${lowWaste.name}（${(lowWaste.wasteRate * 100).toFixed(1)}%）；`
      + `系所競賽由${topDept.name}以平均每人 ${topDept.avg.toFixed(1)} 份奪冠。`
      + `下月將持續推動期末週惜食挑戰，朝 SDGs 12.3「糧食浪費減半」目標前進。`;
  },

  /* -------------------------------------------------------------------
   * 9. 店家 AI 今日小結 dailySummary
   * 輸入：restaurantId
   * 處理：結合剩食預測、目前剩餘量、折扣建議
   * 輸出：一段文字
   * ------------------------------------------------------------------- */
  dailySummary(restaurantId) {
    const ctx = todayContext(new Date());
    const f = this.forecastWaste(restaurantId, new Date(), ctx);
    const hist = this._history(restaurantId).slice(-28);
    const avg = this._avg(hist.map(r => r.sold + r.savedBySaveBite)) || f.demand;
    const change = Math.round((f.demand / Math.max(1, avg) - 1) * 100);
    const meals = DATA.meals.filter(m => m.restaurantId === restaurantId && m.stockLeft > 0);
    const worst = meals.slice().sort((a, b) => b.stockLeft / b.stockTotal - a.stockLeft / a.stockTotal)[0];
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const prep = this.prepSuggestion(restaurantId, tomorrow, todayContext(tomorrow));
    const cut = prep.rows.slice().sort((a, b) => a.diff - b.diff)[0];
    let s = `今天${ctx.weather}天${ctx.event ? '、' + ctx.event : ''}，預估來客數${change >= 0 ? '上升' : '下降'} ${Math.abs(change)}%（約 ${f.demand} 份）。`;
    if (worst) {
      const sug = this.suggestDiscount(worst, minutesUntil(worst.deadlineAt));
      s += `目前「${worst.name}」剩 ${worst.stockLeft} 份（${Math.round(worst.stockLeft / worst.stockTotal * 100)}%），建議${worst.isSaveItem ? '調整為' : '提前啟動'} ${discountText(sug.discount)}惜食，可多賣約 ${sug.extraSold} 份。`;
    }
    if (cut && cut.diff < 0) s += `明天「${cut.meal.name}」建議少備 ${Math.abs(cut.diff)} 份。`;
    return s;
  },

  /* -------------------------------------------------------------------
   * 10. 政策模擬 simulatePolicy
   * 輸入：params = { subsidy 每份補貼, multiplier 積分倍率, advance 提前分鐘, budget 獎勵預算 }、base（近 30 天統計）
   * 處理：各政策對惜食份數的提升率相加（補貼每元 +1.8%、倍率每 +1 倍 +12%、每提前 10 分鐘 +4%），
   *       上限為「原本會被丟掉的剩食量」；預算不足時依比例打折
   * 輸出：{ addMeals, wasteKgReduced, carbonReduced, cost, costPerKg, after: {...}, notes[] }
   * ------------------------------------------------------------------- */
  simulatePolicy(params, base) {
    const baseMeals = base.saveMeals;
    const maxExtra = base.wasted; // 最多只能救回原本會丟掉的份數
    let uplift = params.subsidy * 0.018 + (params.multiplier - 1) * 0.12 + (params.advance / 10) * 0.04;
    let addMeals = Math.min(maxExtra, Math.round(baseMeals * uplift));
    const avgCarbon = base.carbon / Math.max(1, baseMeals);
    const pointCost = (params.multiplier - 1) * (baseMeals + addMeals) * 45 * (CONFIG.pointsToMoney / 100); // 多發的積分換算成本
    let cost = Math.round(params.subsidy * (baseMeals + addMeals) + pointCost);
    const notes = [];
    if (params.budget > 0 && cost > params.budget) {
      const ratio = params.budget / cost;
      addMeals = Math.round(addMeals * ratio);
      cost = params.budget;
      notes.push(`預算不足，政策效果依比例縮減為 ${Math.round(ratio * 100)}%。`);
    }
    if (addMeals >= maxExtra && maxExtra > 0) notes.push('已接近「剩食全部被救回」的上限，再加碼效益有限。');
    const wasteKgReduced = addMeals * CONFIG.wasteKgPerPortion;
    const carbonReduced = addMeals * avgCarbon;
    if (params.advance >= 40) notes.push('惜食時段提前太多可能影響正價銷售，建議 15–30 分鐘。');
    if (params.subsidy > 0 && params.multiplier > 1) notes.push('補貼與積分加倍同時進行，對價格敏感的學生效果最好。');
    return {
      addMeals, wasteKgReduced, carbonReduced, cost,
      costPerKg: wasteKgReduced > 0 ? cost / wasteKgReduced : 0,
      after: { saveMeals: baseMeals + addMeals, wasteKg: Math.max(0, base.wasted - addMeals) * CONFIG.wasteKgPerPortion, carbon: base.carbon + carbonReduced },
      notes
    };
  }
};
