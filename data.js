/* =====================================================================
 * 惜食校園 SaveBite － data.js（示範假資料）
 * ---------------------------------------------------------------------
 * 這個檔案放所有「初始示範資料」。
 *   1. CONFIG：平台名稱、標語、永續換算係數等設定。
 *   2. buildDemoData()：建立完整假資料（含過去 30 天歷史交易、剩食紀錄）。
 *   3. DATA：全域資料物件。app.js 啟動時若 localStorage 有存檔，
 *      會用存檔覆蓋 DATA 內容；按「重設示範資料」則重新呼叫 buildDemoData()。
 *
 * ★ 新增一家餐廳：在下方 BASE_RESTAURANTS 陣列加一筆，
 *   並在 BASE_MEALS 加幾道 restaurantId 對應的餐點即可（記得按「重設示範資料」）。
 *   也可以直接在校方端「餐廳管理」頁用表單新增，不必改程式。
 * ===================================================================== */

/* ---------- 平台設定（可自由修改） ---------- */
const CONFIG = {
  appName: '惜食校園 SaveBite',
  shortName: 'SaveBite',
  slogan: '每一口都不浪費，每一餐都有價值',
  schoolName: '示範大學',
  storageKey: 'savebite_state_v1',
  demoPassword: '1234',
  // 示範模式：惜食截止時間會依「目前時間」自動往後推算，
  // 不論幾點打開網站都能完整示範下單流程。正式上線時改為 false，改用餐廳的惜食時段。
  demoMode: true,
  treeKgPerYear: 12,      // 1 棵樹一年約吸收 12 kg CO₂
  carKgPerKm: 0.2,        // 汽車每公里約排放 0.2 kg CO₂
  wasteKgPerPortion: 0.4, // 1 份餐點約 0.4 公斤（剩食重量換算用）
  pointsToMoney: 10,      // 100 點 = 10 元
  colors: { green: '#3BAA6E', orange: '#FF9F43', yellow: '#FFC93C', blue: '#4A90E2', red: '#E8594A' }
};

/* ---------- 可重現的亂數產生器（同一天產生的假資料都一樣） ---------- */
function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- 日期小工具（一律用「本地時間」） ---------- */
function pad2(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function localISO(d) { return ymd(d) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }

/* =====================================================================
 * 1. 餐廳 restaurants（可擴充：加一筆就多一家）
 *    distanceM：假距離（公尺），mapX / mapY：校園地圖上的位置（0~400, 0~300）
 * ===================================================================== */
const BASE_RESTAURANTS = [
  { id: 'R001', name: '餐廳A', type: '自助餐', location: '第一學生餐廳 1F', openHours: '11:00-19:30', saveTimeStart: '13:30', saveTimeEnd: '14:30', saveTimeStart2: '19:00', saveTimeEnd2: '19:30', rating: 4.5, emoji: '🍱', vendorAccount: 'vendorA', distanceM: 120, mapX: 110, mapY: 95, status: '合作中', joinedAt: '2026-09-01' },
  { id: 'R002', name: '餐廳B', type: '麵食館', location: '第一學生餐廳 2F', openHours: '10:30-20:00', saveTimeStart: '13:30', saveTimeEnd: '14:30', saveTimeStart2: '19:00', saveTimeEnd2: '19:45', rating: 4.3, emoji: '🍜', vendorAccount: 'vendorB', distanceM: 130, mapX: 150, mapY: 80, status: '合作中', joinedAt: '2026-09-01' },
  { id: 'R003', name: '餐廳C', type: '輕食沙拉', location: '圖書館旁小木屋', openHours: '08:00-18:00', saveTimeStart: '13:00', saveTimeEnd: '14:00', saveTimeStart2: '17:00', saveTimeEnd2: '18:00', rating: 4.7, emoji: '🥗', vendorAccount: 'vendorC', distanceM: 260, mapX: 280, mapY: 70, status: '合作中', joinedAt: '2026-09-15' },
  { id: 'R004', name: '餐廳D', type: '烘焙麵包坊', location: '第二學生餐廳 1F', openHours: '07:30-20:30', saveTimeStart: '14:00', saveTimeEnd: '15:00', saveTimeStart2: '19:30', saveTimeEnd2: '20:30', rating: 4.6, emoji: '🍞', vendorAccount: 'vendorD', distanceM: 340, mapX: 300, mapY: 210, status: '合作中', joinedAt: '2026-10-01' },
  { id: 'R005', name: '餐廳E', type: '便當店', location: '管理學院地下室', openHours: '10:30-19:30', saveTimeStart: '13:30', saveTimeEnd: '14:30', saveTimeStart2: '18:30', saveTimeEnd2: '19:30', rating: 4.2, emoji: '🍛', vendorAccount: 'vendorE', distanceM: 420, mapX: 90, mapY: 225, status: '合作中', joinedAt: '2026-10-15' }
];

/* =====================================================================
 * 2. 餐點 meals
 *    isSaveItem：是否為惜食品項；discount：折扣（0.5 = 5 折）
 *    costPrice：成本價（AI 折扣建議不會低於成本價）
 *    avgDailySold：歷史平均每日銷量（AI 備餐量建議用）
 *    sellThrough：歷史售完率（0~1，AI 折扣建議用）
 * ===================================================================== */
const BASE_MEALS = [
  // ---- 餐廳A 自助餐 ----
  { id: 'M001', restaurantId: 'R001', name: '三杯雞便當', category: '便當', originalPrice: 90, savePrice: 45, discount: 0.5, stockTotal: 40, stockLeft: 6, isSaveItem: true, calories: 720, tags: ['葷', '熱銷'], allergens: ['麩質'], emoji: '🍗', carbSavedKg: 1.2, avgDailySold: 34, sellThrough: 0.86 },
  { id: 'M002', restaurantId: 'R001', name: '麻婆豆腐飯', category: '飯類', originalPrice: 80, savePrice: 40, discount: 0.5, stockTotal: 30, stockLeft: 9, isSaveItem: true, calories: 640, tags: ['素', '辣'], allergens: ['大豆'], emoji: '🌶️', carbSavedKg: 1.0, avgDailySold: 24, sellThrough: 0.8 },
  { id: 'M003', restaurantId: 'R001', name: '滷排骨飯', category: '飯類', originalPrice: 85, savePrice: 51, discount: 0.6, stockTotal: 35, stockLeft: 12, isSaveItem: true, calories: 780, tags: ['葷'], allergens: ['麩質', '大豆'], emoji: '🍖', carbSavedKg: 1.4, avgDailySold: 27, sellThrough: 0.78 },
  { id: 'M004', restaurantId: 'R001', name: '糖醋魚片飯', category: '飯類', originalPrice: 95, savePrice: 95, discount: 1, stockTotal: 25, stockLeft: 14, isSaveItem: false, calories: 690, tags: ['海鮮'], allergens: ['魚類', '麩質'], emoji: '🐟', carbSavedKg: 1.3, avgDailySold: 18, sellThrough: 0.72 },
  { id: 'M005', restaurantId: 'R001', name: '炒時蔬三寶飯', category: '飯類', originalPrice: 60, savePrice: 60, discount: 1, stockTotal: 30, stockLeft: 16, isSaveItem: false, calories: 520, tags: ['素', '健康'], allergens: [], emoji: '🥦', carbSavedKg: 1.0, avgDailySold: 20, sellThrough: 0.7 },

  // ---- 餐廳B 麵食館 ----
  { id: 'M006', restaurantId: 'R002', name: '紅燒牛肉麵', category: '麵食', originalPrice: 130, savePrice: 78, discount: 0.6, stockTotal: 30, stockLeft: 8, isSaveItem: true, calories: 820, tags: ['葷', '熱銷'], allergens: ['麩質', '大豆'], emoji: '🍜', carbSavedKg: 1.5, avgDailySold: 26, sellThrough: 0.88 },
  { id: 'M007', restaurantId: 'R002', name: '麻辣乾拌麵', category: '麵食', originalPrice: 70, savePrice: 35, discount: 0.5, stockTotal: 40, stockLeft: 15, isSaveItem: true, calories: 610, tags: ['辣', '素'], allergens: ['麩質', '芝麻'], emoji: '🌶️', carbSavedKg: 1.0, avgDailySold: 28, sellThrough: 0.75 },
  { id: 'M008', restaurantId: 'R002', name: '蔬菜湯麵', category: '麵食', originalPrice: 60, savePrice: 42, discount: 0.7, stockTotal: 25, stockLeft: 6, isSaveItem: true, calories: 450, tags: ['素', '健康'], allergens: ['麩質'], emoji: '🥬', carbSavedKg: 1.0, avgDailySold: 17, sellThrough: 0.8 },
  { id: 'M009', restaurantId: 'R002', name: '古早味炸醬麵', category: '麵食', originalPrice: 65, savePrice: 65, discount: 1, stockTotal: 30, stockLeft: 13, isSaveItem: false, calories: 680, tags: ['葷'], allergens: ['麩質', '大豆'], emoji: '🍝', carbSavedKg: 1.1, avgDailySold: 22, sellThrough: 0.82 },
  { id: 'M010', restaurantId: 'R002', name: '酸辣湯餃', category: '湯品', originalPrice: 70, savePrice: 70, discount: 1, stockTotal: 30, stockLeft: 11, isSaveItem: false, calories: 520, tags: ['葷', '辣'], allergens: ['麩質', '蛋'], emoji: '🥟', carbSavedKg: 1.1, avgDailySold: 21, sellThrough: 0.8 },

  // ---- 餐廳C 輕食沙拉 ----
  { id: 'M011', restaurantId: 'R003', name: '雞胸藜麥沙拉', category: '沙拉', originalPrice: 120, savePrice: 60, discount: 0.5, stockTotal: 25, stockLeft: 7, isSaveItem: true, calories: 430, tags: ['葷', '健康', '熱銷'], allergens: [], emoji: '🥗', carbSavedKg: 1.1, avgDailySold: 20, sellThrough: 0.84 },
  { id: 'M012', restaurantId: 'R003', name: '鮮蔬凱薩捲餅', category: '輕食', originalPrice: 95, savePrice: 57, discount: 0.6, stockTotal: 20, stockLeft: 9, isSaveItem: true, calories: 480, tags: ['素'], allergens: ['麩質', '蛋', '奶類'], emoji: '🌯', carbSavedKg: 1.0, avgDailySold: 14, sellThrough: 0.76 },
  { id: 'M013', restaurantId: 'R003', name: '優格水果杯', category: '甜點', originalPrice: 60, savePrice: 42, discount: 0.7, stockTotal: 20, stockLeft: 5, isSaveItem: true, calories: 260, tags: ['素', '健康'], allergens: ['奶類'], emoji: '🍓', carbSavedKg: 1.0, avgDailySold: 15, sellThrough: 0.9 },
  { id: 'M014', restaurantId: 'R003', name: '煙燻鮭魚沙拉', category: '沙拉', originalPrice: 150, savePrice: 150, discount: 1, stockTotal: 15, stockLeft: 8, isSaveItem: false, calories: 410, tags: ['海鮮', '健康'], allergens: ['魚類'], emoji: '🐠', carbSavedKg: 1.4, avgDailySold: 10, sellThrough: 0.7 },
  { id: 'M015', restaurantId: 'R003', name: '酪梨蛋三明治', category: '輕食', originalPrice: 85, savePrice: 85, discount: 1, stockTotal: 20, stockLeft: 10, isSaveItem: false, calories: 450, tags: ['素'], allergens: ['麩質', '蛋'], emoji: '🥪', carbSavedKg: 1.0, avgDailySold: 14, sellThrough: 0.78 },

  // ---- 餐廳D 烘焙麵包坊 ----
  { id: 'M016', restaurantId: 'R004', name: '奶油可頌三入組', category: '麵包', originalPrice: 90, savePrice: 45, discount: 0.5, stockTotal: 30, stockLeft: 11, isSaveItem: true, calories: 690, tags: ['素', '熱銷'], allergens: ['麩質', '奶類', '蛋'], emoji: '🥐', carbSavedKg: 1.0, avgDailySold: 22, sellThrough: 0.74 },
  { id: 'M017', restaurantId: 'R004', name: '肉鬆麵包', category: '麵包', originalPrice: 40, savePrice: 20, discount: 0.5, stockTotal: 40, stockLeft: 14, isSaveItem: true, calories: 330, tags: ['葷'], allergens: ['麩質', '蛋'], emoji: '🍞', carbSavedKg: 1.0, avgDailySold: 30, sellThrough: 0.8 },
  { id: 'M018', restaurantId: 'R004', name: '全麥吐司', category: '麵包', originalPrice: 55, savePrice: 33, discount: 0.6, stockTotal: 25, stockLeft: 8, isSaveItem: true, calories: 520, tags: ['素', '健康'], allergens: ['麩質'], emoji: '🍞', carbSavedKg: 1.0, avgDailySold: 18, sellThrough: 0.82 },
  { id: 'M019', restaurantId: 'R004', name: '重乳酪蛋糕', category: '甜點', originalPrice: 70, savePrice: 70, discount: 1, stockTotal: 16, stockLeft: 7, isSaveItem: false, calories: 380, tags: ['素'], allergens: ['奶類', '蛋', '麩質'], emoji: '🍰', carbSavedKg: 1.0, avgDailySold: 11, sellThrough: 0.75 },
  { id: 'M020', restaurantId: 'R004', name: '菠蘿麵包', category: '麵包', originalPrice: 30, savePrice: 30, discount: 1, stockTotal: 35, stockLeft: 18, isSaveItem: false, calories: 300, tags: ['素'], allergens: ['麩質', '奶類', '蛋'], emoji: '🥯', carbSavedKg: 1.0, avgDailySold: 25, sellThrough: 0.83 },

  // ---- 餐廳E 便當店 ----
  { id: 'M021', restaurantId: 'R005', name: '香酥排骨便當', category: '便當', originalPrice: 85, savePrice: 51, discount: 0.6, stockTotal: 40, stockLeft: 10, isSaveItem: true, calories: 800, tags: ['葷', '熱銷'], allergens: ['麩質'], emoji: '🍱', carbSavedKg: 1.3, avgDailySold: 33, sellThrough: 0.85 },
  { id: 'M022', restaurantId: 'R005', name: '滷雞腿便當', category: '便當', originalPrice: 95, savePrice: 48, discount: 0.5, stockTotal: 35, stockLeft: 13, isSaveItem: true, calories: 830, tags: ['葷'], allergens: ['大豆'], emoji: '🍗', carbSavedKg: 1.4, avgDailySold: 26, sellThrough: 0.79 },
  { id: 'M023', restaurantId: 'R005', name: '田園素食便當', category: '便當', originalPrice: 75, savePrice: 45, discount: 0.6, stockTotal: 25, stockLeft: 7, isSaveItem: true, calories: 560, tags: ['素', '健康'], allergens: ['大豆'], emoji: '🥗', carbSavedKg: 1.0, avgDailySold: 16, sellThrough: 0.77 },
  { id: 'M024', restaurantId: 'R005', name: '烤鯖魚便當', category: '便當', originalPrice: 90, savePrice: 90, discount: 1, stockTotal: 25, stockLeft: 12, isSaveItem: false, calories: 690, tags: ['海鮮'], allergens: ['魚類'], emoji: '🐟', carbSavedKg: 1.3, avgDailySold: 18, sellThrough: 0.76 },
  { id: 'M025', restaurantId: 'R005', name: '咖哩豬排飯', category: '飯類', originalPrice: 95, savePrice: 95, discount: 1, stockTotal: 30, stockLeft: 15, isSaveItem: false, calories: 880, tags: ['葷', '辣'], allergens: ['麩質', '奶類'], emoji: '🍛', carbSavedKg: 1.4, avgDailySold: 21, sellThrough: 0.8 }
];

/* =====================================================================
 * 3. 學生 students（20 位、6 個系所）
 * ===================================================================== */
const DEPARTMENTS = ['資訊管理系', '企業管理系', '外國語文系', '機械工程系', '護理系', '視覺設計系'];

const BASE_STUDENTS = [
  { id: 'S001', account: 'student01', name: '王小明', department: '資訊管理系', grade: 2, points: 860, totalPointsEarned: 1320, level: 3, streakDays: 5, badges: ['初心惜食者', '連續5天'], favoriteRestaurants: ['R001', 'R003'], preferences: { vegetarian: false, budget: 80, spicy: true, allergens: [] } },
  { id: 'S002', account: 'student02', name: '李雅婷', department: '企業管理系', grade: 3, points: 1240, totalPointsEarned: 1980, level: 4, streakDays: 8, badges: ['初心惜食者', '連續5天'], favoriteRestaurants: ['R003'], preferences: { vegetarian: true, budget: 70, spicy: false, allergens: [] } },
  { id: 'S003', account: 'student03', name: '陳冠宇', department: '機械工程系', grade: 1, points: 320, totalPointsEarned: 420, level: 2, streakDays: 1, badges: ['初心惜食者'], favoriteRestaurants: ['R005'], preferences: { vegetarian: false, budget: 100, spicy: true, allergens: [] } },
  { id: 'S004', account: 'student04', name: '林怡君', department: '護理系', grade: 2, points: 980, totalPointsEarned: 1650, level: 4, streakDays: 3, badges: ['初心惜食者', '素食友善'], favoriteRestaurants: ['R003', 'R004'], preferences: { vegetarian: true, budget: 60, spicy: false, allergens: ['奶類'] } },
  { id: 'S005', account: 'student05', name: '張家豪', department: '資訊管理系', grade: 4, points: 540, totalPointsEarned: 900, level: 3, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R002'], preferences: { vegetarian: false, budget: 120, spicy: true, allergens: [] } },
  { id: 'S006', account: 'student06', name: '黃詩涵', department: '外國語文系', grade: 3, points: 710, totalPointsEarned: 1100, level: 3, streakDays: 2, badges: ['初心惜食者'], favoriteRestaurants: ['R004'], preferences: { vegetarian: false, budget: 80, spicy: false, allergens: [] } },
  { id: 'S007', account: 'student07', name: '吳承恩', department: '機械工程系', grade: 2, points: 150, totalPointsEarned: 260, level: 1, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R005'], preferences: { vegetarian: false, budget: 90, spicy: true, allergens: [] } },
  { id: 'S008', account: 'student08', name: '劉佳穎', department: '視覺設計系', grade: 1, points: 430, totalPointsEarned: 610, level: 2, streakDays: 4, badges: ['初心惜食者'], favoriteRestaurants: ['R003'], preferences: { vegetarian: false, budget: 80, spicy: false, allergens: ['花生'] } },
  { id: 'S009', account: 'student09', name: '蔡宗翰', department: '企業管理系', grade: 4, points: 2100, totalPointsEarned: 3240, level: 5, streakDays: 12, badges: ['初心惜食者', '連續5天', '省錢達人', '餐廳探險家'], favoriteRestaurants: ['R001', 'R002'], preferences: { vegetarian: false, budget: 100, spicy: true, allergens: [] } },
  { id: 'S010', account: 'student10', name: '楊子萱', department: '護理系', grade: 3, points: 620, totalPointsEarned: 880, level: 3, streakDays: 1, badges: ['初心惜食者'], favoriteRestaurants: ['R001'], preferences: { vegetarian: false, budget: 70, spicy: false, allergens: [] } },
  { id: 'S011', account: 'student11', name: '許志明', department: '資訊管理系', grade: 1, points: 90, totalPointsEarned: 140, level: 1, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R002'], preferences: { vegetarian: false, budget: 80, spicy: true, allergens: [] } },
  { id: 'S012', account: 'student12', name: '鄭宇彤', department: '外國語文系', grade: 2, points: 870, totalPointsEarned: 1420, level: 3, streakDays: 6, badges: ['初心惜食者', '連續5天'], favoriteRestaurants: ['R003', 'R004'], preferences: { vegetarian: true, budget: 80, spicy: false, allergens: [] } },
  { id: 'S013', account: 'student13', name: '謝承翰', department: '機械工程系', grade: 3, points: 1020, totalPointsEarned: 1560, level: 4, streakDays: 2, badges: ['初心惜食者', '夜貓惜食王'], favoriteRestaurants: ['R002', 'R005'], preferences: { vegetarian: false, budget: 110, spicy: true, allergens: [] } },
  { id: 'S014', account: 'student14', name: '郭品妤', department: '視覺設計系', grade: 2, points: 360, totalPointsEarned: 520, level: 2, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R004'], preferences: { vegetarian: false, budget: 60, spicy: false, allergens: [] } },
  { id: 'S015', account: 'student15', name: '洪偉倫', department: '企業管理系', grade: 1, points: 240, totalPointsEarned: 330, level: 2, streakDays: 1, badges: ['初心惜食者'], favoriteRestaurants: ['R001'], preferences: { vegetarian: false, budget: 90, spicy: false, allergens: [] } },
  { id: 'S016', account: 'student16', name: '曾郁婷', department: '護理系', grade: 4, points: 1500, totalPointsEarned: 2380, level: 4, streakDays: 9, badges: ['初心惜食者', '連續5天', '公益之心'], favoriteRestaurants: ['R003'], preferences: { vegetarian: true, budget: 70, spicy: false, allergens: [] } },
  { id: 'S017', account: 'student17', name: '邱柏翰', department: '資訊管理系', grade: 3, points: 680, totalPointsEarned: 1050, level: 3, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R005'], preferences: { vegetarian: false, budget: 100, spicy: true, allergens: [] } },
  { id: 'S018', account: 'student18', name: '廖思妤', department: '視覺設計系', grade: 3, points: 560, totalPointsEarned: 790, level: 2, streakDays: 3, badges: ['初心惜食者'], favoriteRestaurants: ['R004', 'R003'], preferences: { vegetarian: false, budget: 70, spicy: false, allergens: ['蛋'] } },
  { id: 'S019', account: 'student19', name: '賴俊宏', department: '機械工程系', grade: 4, points: 410, totalPointsEarned: 640, level: 2, streakDays: 0, badges: ['初心惜食者'], favoriteRestaurants: ['R001', 'R005'], preferences: { vegetarian: false, budget: 120, spicy: true, allergens: [] } },
  { id: 'S020', account: 'student20', name: '周欣怡', department: '外國語文系', grade: 1, points: 280, totalPointsEarned: 380, level: 2, streakDays: 2, badges: ['初心惜食者'], favoriteRestaurants: ['R003'], preferences: { vegetarian: true, budget: 60, spicy: false, allergens: [] } }
];

/* =====================================================================
 * 4. 獎勵 rewards（兌換商城）
 * ===================================================================== */
const BASE_REWARDS = [
  { id: 'RW01', name: '中杯紅茶', cost: 150, stock: 50, provider: '飲料站', emoji: '🧋' },
  { id: 'RW02', name: '珍珠奶茶', cost: 250, stock: 40, provider: '飲料站', emoji: '🧋' },
  { id: 'RW03', name: '美式咖啡', cost: 200, stock: 30, provider: '咖啡吧', emoji: '☕' },
  { id: 'RW04', name: '學餐 50 元折價券', cost: 400, stock: 60, provider: '全校合作餐廳', emoji: '🎟️' },
  { id: 'RW05', name: '環保餐具組', cost: 600, stock: 20, provider: '學務處', emoji: '🥢' },
  { id: 'RW06', name: '校園紀念帆布袋', cost: 500, stock: 25, provider: '學務處', emoji: '👜' },
  { id: 'RW07', name: '公益捐餐 1 份', cost: 300, stock: 999, provider: '惜食校園基金', emoji: '💝', isDonation: true },
  { id: 'RW08', name: '福利社點數 100 點', cost: 800, stock: 15, provider: '福利社', emoji: '🏪' },
  { id: 'RW09', name: '鮮榨柳橙汁', cost: 220, stock: 0, provider: '飲料站', emoji: '🍊' },
  { id: 'RW10', name: '圖書館咖啡座優惠券', cost: 180, stock: 35, provider: '圖書館咖啡座', emoji: '📚' }
];

/* =====================================================================
 * 5. 任務 missions（每日 / 每週）
 *    metric：程式用來計算進度的指標代號（見 app.js 的 missionProgress）
 * ===================================================================== */
const BASE_MISSIONS = [
  { id: 'MD01', title: '今天完成 1 筆惜食', type: 'daily', target: 1, progress: 0, rewardPoints: 20, metric: 'todaySaveOrders', icon: '🍱' },
  { id: 'MD02', title: '帶環保餐具（自我勾選）', type: 'daily', target: 1, progress: 0, rewardPoints: 10, metric: 'todayEco', icon: '🥢' },
  { id: 'MS01', title: '本週惜食 3 次', type: 'weekly', target: 3, progress: 1, rewardPoints: 100, metric: 'weekSaveOrders', icon: '🔥' },
  { id: 'MS02', title: '本週嘗試 2 家不同餐廳', type: 'weekly', target: 2, progress: 0, rewardPoints: 80, metric: 'weekRestaurants', icon: '🧭' },
  { id: 'MS03', title: '本週邀請 1 位同學', type: 'weekly', target: 1, progress: 0, rewardPoints: 50, metric: 'weekInvites', icon: '💌' }
];

/* =====================================================================
 * 6. 徽章 badges（11 個）
 *    rule：程式判斷是否達成的規則代號
 * ===================================================================== */
const BASE_BADGES = [
  { id: 'B01', name: '初心惜食者', condition: '完成第一筆惜食訂單', icon: '🌱', rule: 'firstOrder' },
  { id: 'B02', name: '連續5天', condition: '連續 5 天惜食', icon: '🔥', rule: 'streak5' },
  { id: 'B03', name: '連續30天', condition: '連續 30 天惜食', icon: '🏆', rule: 'streak30' },
  { id: 'B04', name: '餐廳探險家', condition: '吃過全部合作餐廳', icon: '🧭', rule: 'allRestaurants' },
  { id: 'B05', name: '夜貓惜食王', condition: '晚間時段（17:00 後）惜食 10 次', icon: '🦉', rule: 'night10' },
  { id: 'B06', name: '素食友善', condition: '購買素食惜食餐點 3 次', icon: '🥦', rule: 'veg3' },
  { id: 'B07', name: '省錢達人', condition: '累計省下 1,000 元', icon: '💰', rule: 'save1000' },
  { id: 'B08', name: '減碳10公斤', condition: '累計減碳 10 公斤', icon: '🌍', rule: 'carbon10' },
  { id: 'B09', name: '社交蝴蝶', condition: '成功邀請 3 位同學', icon: '🦋', rule: 'invite3' },
  { id: 'B10', name: '公益之心', condition: '捐出 1 份待用餐', icon: '💝', rule: 'donate1' },
  { id: 'B11', name: '揪團高手', condition: '成功完成 1 次惜食揪團', icon: '🤝', rule: 'group1' }
];

/* ---------- 等級表（依累計獲得積分 totalPointsEarned） ---------- */
const LEVELS = [
  { level: 1, title: '惜食新芽', icon: '🌱', min: 0 },
  { level: 2, title: '綠葉守護者', icon: '🌿', min: 300 },
  { level: 3, title: '環保小樹', icon: '🌳', min: 800 },
  { level: 4, title: '永續森林', icon: '🌲', min: 1500 },
  { level: 5, title: '地球英雄', icon: '🌏', min: 3000 }
];

/* ---------- 評論範本（用來產生歷史評價） ---------- */
const REVIEW_POOL = {
  pos: ['份量足，5 折超划算！', '很好吃，下次還要買', '熱騰騰的，跟原價一樣好吃', '老闆很親切，取餐很快', 'CP 值超高，推推', '沙拉很新鮮，醬料好吃', '麵很Q，湯頭濃郁', '便宜又好吃，省下好多錢', '惜食又環保，很有意義'],
  neu: ['還可以，普通', '份量剛好', '跟平常差不多', '取餐有點小排隊', '口味中規中矩'],
  neg: ['有點太鹹', '菜有點冷掉了', '份量比平常少', '等太久了', '有點油膩', '飯有點乾']
};

/* =====================================================================
 * buildDemoData()：產生完整示範資料
 *   - 依「今天」往回產生 30 天的 dailyWaste 與 orders
 *   - 用固定亂數種子，所以同一天重設結果一致
 * ===================================================================== */
function buildDemoData() {
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const rand = seededRandom(Number(ymd(today0).replace(/-/g, '')));
  const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const pick = arr => arr[Math.floor(rand() * arr.length)];

  // 深拷貝基本資料，避免改到常數
  const clone = o => JSON.parse(JSON.stringify(o));
  const restaurants = clone(BASE_RESTAURANTS);
  const meals = clone(BASE_MEALS).map(m => Object.assign(m, { costPrice: Math.round(m.originalPrice * 0.35), deadlineAt: null, availableUntil: '' }));
  const students = clone(BASE_STUDENTS).map(s => Object.assign(s, { lastSaveDate: null, invites: 0, donations: 0, groupsDone: 0, notifyFavorites: true, ecoDates: [] }));

  // 各餐廳每日基本來客（份）與各星期係數（0=週日）
  const baseDemand = { R001: 300, R002: 240, R003: 140, R004: 190, R005: 260 };
  const weekdayFactor = [0.55, 1.0, 1.05, 1.0, 1.02, 0.78, 0.5];   // 週五來客下降（學生返鄉）
  const weekdayPrepFactor = [0.55, 0.98, 1.0, 0.98, 1.0, 0.98, 0.5]; // 但店家週五仍照常備餐 → 剩食偏高

  const dailyWaste = [];
  const orders = [];
  // 王小明（S001）最近 7 天的訂單由下方固定產生，避免本週任務一開始就全部完成
  const studentWeights = students.map((s, i) => (i === 0 ? 1.2 : 1 + (s.totalPointsEarned / 1000)));
  const pickStudent = recent => {
    const w = studentWeights.map((x, i) => (recent && i === 0 ? 0 : x));
    const weightSum = w.reduce((a, b) => a + b, 0);
    let r = rand() * weightSum;
    for (let i = 0; i < students.length; i++) { r -= w[i]; if (r <= 0) return students[i]; }
    return students[students.length - 1];
  };

  // 期末考週：距今 3~9 天前；連假前：距今 22 天前（示意）
  const eventOf = daysAgo => (daysAgo >= 3 && daysAgo <= 9 ? '期末考週' : (daysAgo === 22 || daysAgo === 23 ? '連假前' : ''));
  let orderSeq = 0;

  for (let daysAgo = 30; daysAgo >= 1; daysAgo--) {
    const d = new Date(today0); d.setDate(d.getDate() - daysAgo);
    const dow = d.getDay();
    const weather = rand() < 0.3 ? '雨' : (rand() < 0.4 ? '陰' : '晴');
    const event = eventOf(daysAgo);
    const wF = weather === '雨' ? 0.88 : 1;
    const eF = event === '期末考週' ? 1.1 : (event === '連假前' ? 0.7 : 1);
    let dayOrderNo = 0;

    restaurants.forEach(r => {
      const rMeals = meals.filter(m => m.restaurantId === r.id && m.isSaveItem);
      // 1) 產生當天惜食訂單 5~20 筆（週末較少）
      const nOrders = Math.max(5, Math.min(20, Math.round(randInt(8, 20) * (dow === 0 || dow === 6 ? 0.55 : 1))));
      let savedQty = 0;
      for (let k = 0; k < nOrders; k++) {
        const meal = pick(rMeals);
        const qty = rand() < 0.85 ? 1 : 2;
        const isNight = rand() < 0.4;
        const [sh, sm] = (isNight ? r.saveTimeStart2 : r.saveTimeStart).split(':').map(Number);
        const t = new Date(d); t.setHours(sh, sm + randInt(-30, 55), randInt(0, 59));
        let student = pickStudent(daysAgo <= 7);
        const rs = rand();
        const status = rs < 0.92 ? '已取餐' : (rs < 0.96 ? '已取消' : '逾時未取');
        dayOrderNo++; orderSeq++;
        const paid = meal.savePrice * qty;
        const o = {
          id: 'O' + ymd(d).replace(/-/g, '') + pad2(Math.floor(dayOrderNo / 100)) + pad2(dayOrderNo % 100),
          studentId: student.id, restaurantId: r.id, mealId: meal.id, mealName: meal.name, mealEmoji: meal.emoji,
          quantity: qty, isSave: true, paidPrice: paid, savedMoney: (meal.originalPrice - meal.savePrice) * qty,
          pointsEarned: status === '已取餐' ? paid : 0, pointsUsed: 0, carbSavedKg: +(meal.carbSavedKg * qty).toFixed(2),
          status, pickupCode: randomCode(rand), createdAt: localISO(t),
          pickedUpAt: status === '已取餐' ? localISO(new Date(t.getTime() + randInt(5, 40) * 60000)) : null,
          pickupDeadline: t.getTime() + 60 * 60000, paymentMethod: pick(['學生證餘額', '行動支付', '現場付款']),
          rating: null, comment: ''
        };
        // 約 3 成取餐訂單留下評價
        if (status === '已取餐' && rand() < 0.3) {
          const rr = rand();
          if (rr < 0.68) { o.rating = rand() < 0.6 ? 5 : 4; o.comment = pick(REVIEW_POOL.pos); }
          else if (rr < 0.86) { o.rating = 3; o.comment = pick(REVIEW_POOL.neu); }
          else { o.rating = rand() < 0.5 ? 2 : 1; o.comment = pick(REVIEW_POOL.neg); }
        }
        if (status !== '已取消') savedQty += qty;
        orders.push(o);
      }
      // 2) 產生當天剩食紀錄
      const demand = baseDemand[r.id] * weekdayFactor[dow] * wF * eF * (0.93 + rand() * 0.14);
      const sold = Math.round(demand);
      const prepared = Math.round(baseDemand[r.id] * weekdayPrepFactor[dow] * (event === '期末考週' ? 1.08 : 1) * (1.0 + rand() * 0.07)) + savedQty;
      const leftover = Math.max(0, prepared - sold - savedQty);
      dailyWaste.push({ date: ymd(d), restaurantId: r.id, prepared: Math.max(prepared, sold + savedQty), sold, savedBySaveBite: savedQty, wasted: leftover, weather, dayOfWeek: dow, event });
    });
  }

  // 3) 王小明（S001）近 5 天每天都有一筆惜食 → 連續 5 天
  for (let daysAgo = 1; daysAgo <= 5; daysAgo++) {
    const d = new Date(today0); d.setDate(d.getDate() - daysAgo); d.setHours(13, 40 + daysAgo, 0);
    const meal = meals.find(m => m.id === (daysAgo % 2 ? 'M001' : 'M011'));
    orderSeq++;
    orders.push({
      id: 'O' + ymd(d).replace(/-/g, '') + '9' + daysAgo + '0', studentId: 'S001', restaurantId: meal.restaurantId, mealId: meal.id, mealName: meal.name, mealEmoji: meal.emoji,
      quantity: 1, isSave: true, paidPrice: meal.savePrice, savedMoney: meal.originalPrice - meal.savePrice, pointsEarned: meal.savePrice, pointsUsed: 0,
      carbSavedKg: meal.carbSavedKg, status: '已取餐', pickupCode: randomCode(rand), createdAt: localISO(d), pickedUpAt: localISO(new Date(d.getTime() + 15 * 60000)),
      pickupDeadline: d.getTime() + 3600000, paymentMethod: '行動支付', rating: daysAgo === 2 ? 5 : null, comment: daysAgo === 2 ? '沙拉很新鮮，醬料好吃' : ''
    });
  }
  const y = new Date(today0); y.setDate(y.getDate() - 1);
  students[0].lastSaveDate = ymd(y);

  // 4) 今天稍早已完成的訂單（讓「今日」看板有數字）
  restaurants.forEach(r => {
    const rMeals = meals.filter(m => m.restaurantId === r.id && m.isSaveItem);
    const n = randInt(2, 5);
    for (let k = 0; k < n; k++) {
      const minsAgo = randInt(20, 300);
      let t = new Date(now.getTime() - minsAgo * 60000);
      if (t < today0) t = new Date(today0.getTime() + randInt(5, 30) * 60000);
      const meal = pick(rMeals);
      const st = pickStudent();
      const sid = st.id === 'S001' ? 'S002' : st.id;
      orders.push({
        id: 'O' + ymd(today0).replace(/-/g, '') + '8' + r.id.slice(-1) + k, studentId: sid, restaurantId: r.id, mealId: meal.id, mealName: meal.name, mealEmoji: meal.emoji,
        quantity: 1, isSave: true, paidPrice: meal.savePrice, savedMoney: meal.originalPrice - meal.savePrice, pointsEarned: meal.savePrice, pointsUsed: 0,
        carbSavedKg: meal.carbSavedKg, status: '已取餐', pickupCode: randomCode(rand), createdAt: localISO(t), pickedUpAt: localISO(new Date(Math.min(now.getTime(), t.getTime() + 10 * 60000))),
        pickupDeadline: t.getTime() + 3600000, paymentMethod: '學生證餘額', rating: null, comment: ''
      });
    }
  });
  orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // 5) 校園活動（特殊挑戰）
  const monthStart = new Date(today0); monthStart.setDate(monthStart.getDate() - 20);
  const finalsEnd = new Date(today0); finalsEnd.setDate(finalsEnd.getDate() + 14);
  const campaigns = [
    { id: 'C01', title: '期末週惜食挑戰', desc: '期末週期間完成 5 次惜食，考試順利、地球也開心！', scope: 'personal', target: 5, start: ymd(today0), end: ymd(finalsEnd), rewardPoints: 150, icon: '📚' },
    { id: 'C02', title: '全校 3000 份惜食目標', desc: '全校同學一起救下 3,000 份餐點，達標全員加 100 點！', scope: 'campus', target: 3000, start: ymd(monthStart), end: ymd(finalsEnd), rewardPoints: 100, icon: '🏫' }
  ];

  // 6) 公告
  const announcements = [
    { id: 'A01', title: '惜食校園 SaveBite 正式上線！', content: '各學餐惜食時段（約 13:30、19:00 起）開放優惠購買，歡迎同學多多利用。', target: '全部', createdAt: localISO(new Date(today0.getTime() - 5 * 86400000 + 9 * 3600000)) },
    { id: 'A02', title: '期末週惜食挑戰開跑', content: '期末週完成 5 次惜食可得 150 點，任務中心查看進度！', target: '學生', createdAt: localISO(new Date(today0.getTime() + 8 * 3600000)) }
  ];

  // 7) 通知（每位使用者各自的通知清單）
  const notifications = [
    { id: 'N1', to: 'S001', type: '校方公告', icon: '📢', text: '期末週惜食挑戰開跑！完成 5 次惜食可得 150 點', time: Date.now() - 3600000 * 3, read: false },
    { id: 'N2', to: 'S001', type: '最愛餐廳', icon: '❤️', text: '你收藏的餐廳A 上架了惜食：三杯雞便當 5 折', time: Date.now() - 3600000, read: false },
    { id: 'N3', to: 'vendor:R001', type: '系統', icon: '🤖', text: 'AI 偵測今日剩餘量偏高，建議查看「AI 智慧中心」的折扣建議', time: Date.now() - 1800000, read: false },
    { id: 'N4', to: 'school', type: '系統', icon: '📊', text: '本月惜食份數已超過上月同期，可到「永續報告」產生 AI 月報', time: Date.now() - 7200000, read: false }
  ];

  // 8) 公益捐餐紀錄（示範）
  const donations = [
    { id: 'D01', studentId: 'S016', method: '積分', amount: 300, meals: 1, createdAt: localISO(new Date(today0.getTime() - 4 * 86400000)) },
    { id: 'D02', studentId: 'S009', method: '金額', amount: 50, meals: 1, createdAt: localISO(new Date(today0.getTime() - 2 * 86400000)) }
  ];
  students.find(s => s.id === 'S016').donations = 1;
  students.find(s => s.id === 'S009').donations = 1;

  // 週起始（週一 00:00），「模擬下一週」會改這個值
  const weekStart = new Date(today0); weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));

  return {
    version: 1,
    createdAt: Date.now(),
    restaurants, meals, students, orders, dailyWaste,
    rewards: clone(BASE_REWARDS), missions: clone(BASE_MISSIONS), badges: clone(BASE_BADGES),
    campaigns, announcements, notifications, donations,
    vouchers: [],        // 兌換券
    groups: [],          // 揪團
    reservations: [],    // 預約取餐
    missionClaims: {},   // 已領取任務 { 'S001|MD01|2026-12-04': true }
    vendorSeen: {},      // 店家已看過的訂單 id
    weekStart: weekStart.getTime(),
    weekNo: 1,
    settings: { dark: false, fontScale: 1 },
    session: null,
    cart: []
  };
}

/* 產生 4 碼取餐碼（排除易混淆字元） */
function randomCode(rand) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor((rand ? rand() : Math.random()) * chars.length)];
  return s;
}

/* 全域資料物件：app.js 會在啟動時以 localStorage 存檔覆蓋 */
const DATA = buildDemoData();
