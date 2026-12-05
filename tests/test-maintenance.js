/* ============================================================================
   Test frontend — Chế độ bảo trì shop (maintenance)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-maintenance.js
   (từ thư mục files/store-upgrade/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp index.html + assets/animations.js + assets/app.js THẬT vào jsdom,
   mock fetch giả lập backend đúng contract:
     GET /api/maintenance -> {ok, maintenance, message}
     POST /api/shop/buy   -> 503 {error:"maintenance", message} khi bảo trì
   Kho giả lập nhỏ (3 acc FAKE LQ90xx) qua /api/shop/stock + stock.json.

   Kịch bản:
     a. Bảo trì BẬT: banner hiện (tiêu đề + message), mọi nút Mua disabled
        + class maintenance-disabled, bấm (kể cả dispatch tay) chỉ toast
        bảo trì, không mở modal mua, không gọi buy.
     b. Bảo trì TẮT: banner ẩn, nút Mua bật như cũ.
     c. Fetch /api/maintenance lỗi: fail-open — banner ẩn, nút Mua bật.
     d. Đang mở bán mà buy trả 503 maintenance: modal hiện message bảo trì,
        banner bật lên, nút Mua bị khóa ngay.
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "assets/app.js"), "utf8");
const animJs = fs.readFileSync(path.join(ROOT, "assets/animations.js"), "utf8");
const API_URL = "https://api.test.local";
const MAINT_MSG = "Shop tạm ngưng bảo trì để nâng cấp, quay lại sau 30 phút nhé.";

/* ---------- fake backend -------------------------------------------------- */
let maintMode = "on"; // on | off | fail
let buyCalls = 0;
function stockData(){
  return { ok: true, updated_at: new Date().toISOString(), accounts: [
    { code: "LQ9001", kind: "random", price: 18000 },
    { code: "LQ9002", kind: "info", price: 30000, rank: "Cao Thủ", level: 30, heroes: 50, skins: 20 },
    { code: "LQ9003", kind: "random", price: 12000 }
  ] };
}
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  if (u.indexOf("stock.json") !== -1) return Promise.resolve(makeResp(200, stockData()));
  if (u.indexOf("/api/maintenance") !== -1){
    if (maintMode === "fail") return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(makeResp(200, { ok: true,
      maintenance: maintMode === "on",
      message: maintMode === "on" ? MAINT_MSG : "" }));
  }
  if (u.indexOf("/api/shop/stock") !== -1)
    return Promise.resolve(makeResp(200, stockData()));
  if (u.indexOf("/api/shop/sold-codes") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, codes: [] }));
  if (u.indexOf("/api/seller/shops") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, shops: [] }));
  if (u.indexOf("/api/auth/login") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, token: "jwt-maintbuyer" }));
  if (u.indexOf("/api/auth/me") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, user: { username: "maintbuyer",
      balance: 250000, role: "user", discount_percent: 0, telegram_id: null } }));
  if (u.indexOf("/api/shop/buy") !== -1){
    buyCalls++;
    return Promise.resolve(makeResp(503, { ok: false, error: "maintenance", message: MAINT_MSG }));
  }
  return Promise.resolve(makeResp(404, { ok: false, error: "not found: " + u }));
}

/* ---------- harness ------------------------------------------------------- */
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
async function makePage(){
  const appSrc = appJs.replace(/var API_BASE_URL = "[^"]*";/,
    'var API_BASE_URL = "' + API_URL + '";');
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = function(){ return { matches: false, media: "",
    addEventListener: function(){}, removeEventListener: function(){} }; };
  w.HTMLCanvasElement.prototype.getContext = function(){ return null; };
  w.fetch = fakeFetch;
  dom.window.eval(animJs);
  dom.window.eval(appSrc);
  /* Đợi kho giả lập render xong (3 acc) + check bảo trì xong. */
  for (let i = 0; i < 40; i++){
    await sleep(150);
    const pc = w.document.querySelector("#prodCount");
    if (pc && pc.textContent.indexOf("3 / 3") !== -1 &&
        w.document.querySelectorAll("[data-buy]").length >= 3) break;
  }
  await sleep(300);
  return { dom: dom, w: w };
}
function buyBtns(w){
  return Array.from(w.document.querySelectorAll("[data-buy]"));
}
function toasts(w){
  return Array.from(w.document.querySelectorAll(".toast-item"))
    .map(function(t){ return t.textContent; });
}

(async function(){
  console.log("== a. bao tri BAT: banner + khoa nut Mua ==");
  maintMode = "on"; buyCalls = 0;
  const pa = await makePage();
  const da = pa.w.document;
  const bannerA = da.querySelector("#maintenanceBanner");
  check("a1. banner hien, co tieu de + message tu backend",
    !!bannerA && bannerA.hidden === false &&
    bannerA.textContent.indexOf("Shop tạm ngưng bảo trì") !== -1 &&
    da.querySelector("#maintenanceMsg").textContent === MAINT_MSG,
    bannerA && bannerA.textContent);
  check("a2. moi nut Mua disabled + class maintenance-disabled",
    buyBtns(pa.w).length >= 3 &&
    buyBtns(pa.w).every(function(b){
      return b.disabled === true && b.classList.contains("maintenance-disabled");
    }),
    buyBtns(pa.w).map(function(b){ return b.className + "/" + b.disabled; }).join(" | "));
  /* Dispatch tay su kien click (bo qua disabled) de test lop guard. */
  buyBtns(pa.w)[0].dispatchEvent(new pa.w.MouseEvent("click", { bubbles: true, cancelable: true }));
  await sleep(300);
  check("a3. bam Mua khi bao tri: toast bao tri, khong modal xac nhan, khong goi buy",
    toasts(pa.w).some(function(t){ return t.indexOf("bảo trì") !== -1; }) &&
    !da.querySelector("[data-buy-confirm]") && buyCalls === 0,
    JSON.stringify(toasts(pa.w)) + " buyCalls=" + buyCalls);

  console.log("== b. bao tri TAT: banner an, nut Mua bat ==");
  maintMode = "off"; buyCalls = 0;
  const pb = await makePage();
  const db = pb.w.document;
  check("b1. banner an khi bao tri tat",
    !!db.querySelector("#maintenanceBanner") &&
    db.querySelector("#maintenanceBanner").hidden === true);
  check("b2. nut Mua bat nhu cu (khong disabled, khong class khoa)",
    buyBtns(pb.w).length >= 3 &&
    buyBtns(pb.w).every(function(b){
      return b.disabled === false && !b.classList.contains("maintenance-disabled");
    }),
    buyBtns(pb.w).map(function(b){ return b.className + "/" + b.disabled; }).join(" | "));

  console.log("== c. fetch maintenance loi: fail-open ==");
  maintMode = "fail"; buyCalls = 0;
  const pc2 = await makePage();
  const dc = pc2.w.document;
  check("c1. loi fetch -> banner an, nut Mua van bat (shop nhu cu)",
    dc.querySelector("#maintenanceBanner").hidden === true &&
    buyBtns(pc2.w).length >= 3 &&
    buyBtns(pc2.w).every(function(b){ return b.disabled === false; }));

  console.log("== d. buy tra 503 maintenance giua chung ==");
  maintMode = "off"; buyCalls = 0;
  const pd = await makePage();
  const dd = pd.w.document;
  dd.querySelector("#topLoginBtn").click();
  await sleep(100);
  dd.querySelector("#authUser").value = "maintbuyer";
  dd.querySelector("#authPass").value = "buyerpass9";
  dd.querySelector("#authForm").dispatchEvent(
    new pd.w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(900);
  const btnD = buyBtns(pd.w).find(function(b){ return !b.disabled; });
  check("d1. dang nhap xong, co nut Mua bat de bam", !!btnD);
  btnD.click();
  await sleep(300);
  const confirmD = dd.querySelector("[data-buy-confirm]");
  check("d2. modal mua hien nut Xac nhan", !!confirmD);
  confirmD.click();
  await sleep(700);
  check("d3. 503 -> modal hien message bao tri, khong fallback modal bot",
    dd.querySelector("#buyBody").textContent.indexOf(MAINT_MSG) !== -1 &&
    dd.querySelector("#buyActions").textContent.indexOf("Mua trong bot") === -1,
    dd.querySelector("#buyBody").textContent);
  check("d4. banner bat len + nut Mua bi khoa ngay sau 503",
    dd.querySelector("#maintenanceBanner").hidden === false &&
    buyBtns(pd.w).every(function(b){
      return b.disabled === true && b.classList.contains("maintenance-disabled");
    }) && buyCalls === 1,
    "buyCalls=" + buyCalls);

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
