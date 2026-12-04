/* ============================================================================
   Test frontend — Mua acc + kiem tra ban (check-loading) tren web
   ----------------------------------------------------------------------------
   Chay:  NODE_PATH=/tmp/node_modules node tests/test-check-ban-buy.js
   (tu thu muc files/store-upgrade/)

   Kho test chi co 2 acc (de ca 2 len trang 1, PAGE_SIZE = 12):
     LQ9001 random 3.000d (cat random-tele) — KHONG tu check sau khi mua,
       chi co nut "Kiem tra ban" o don hang.
     LQ9002 info 18.000d (cat detail) — TU check sau khi mua.
   Fake backend chi dung du lieu test tu bia (tk|mk "testuser123" /
   "testpass123"). /api/check/progress + POST
   /api/shop/orders/<code>/check-ban duoc lap trinh theo tung kich ban; khi tra banned cho don info, fake backend hoan
   tien truoc khi tra done (giong hop dong that: backend hoan + xoa acc
   TRUOC khi tra done/banned).

   Kich ban:
     a. mua info -> clean: modal check mo, xong -> hien tk|mk + ghi chu
        "không bị ban", so du tru dung.
     b. mua info -> banned: modal check mo, xong -> "Đã hoàn tiền", KHONG
        hien tk|mk, so du ve 250.000d, don co badge "Đã hoàn tiền".
     c. mua info, probe 404 (checker tat): hien tk|mk ngay + ghi chu
        "Chưa kiểm tra được ban lúc này" + nut "Kiểm tra lại", khong mo
        modal check.
     d. mua random -> khong mo modal; don co nut "Kiểm tra ban" -> bam ->
        POST /api/shop/orders/<code>/check-ban + modal manual -> clean
        -> nut "Đóng", so du khong doi, don khong bi hoan tien.
     e. manual check random -> banned: modal ghi ro "không được hoàn
        tiền", don van giu tk|mk, so du khong doi.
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
const chkJs = fs.readFileSync(path.join(ROOT, "assets/check-loading.js"), "utf8");
const API_URL = "https://api.test.local";

const TINY = { exported_at: "2026-12-04T00:00:00Z", total: 2, accounts: [
  { code: "LQ9001", kind: "random", price: 3000 },
  { code: "LQ9002", kind: "info", price: 18000, rank: "Cao Thủ", level: 30, heroes: 50, skins: 80 }
] };

/* ---------- fake backend -------------------------------------------------- */
const USERS = {
  webbuyer: { password: "buyerpass1", role: "user", balance: 250000 },
};
let buyCalls = [];
let startCalls = [];
let startMode = "ok"; // ok (202) | already (409) | fail (500)
let progressScript = {}; // code -> [resp, ...]; het thi lap lai phan tu cuoi
let refundOnBanned = {}; // code -> true: tra banned thi hoan tien truoc (don info)
function priceOf(code){
  const a = TINY.accounts.find(function(x){ return x.code === code; });
  return a ? a.price : 0;
}
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  if (u.indexOf("/api/shop/stock") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, accounts: TINY.accounts, updated_at: "2026-12-04T00:00:00Z" }));
  if (u.indexOf("stock.json") !== -1) return Promise.resolve(makeResp(200, TINY));
  const body = opts.body ? JSON.parse(opts.body) : null;
  const auth = (opts.headers && opts.headers.Authorization) || "";
  const tokenUser = auth.replace(/^Bearer\s+/, "").replace(/^jwt-/, "");
  if (u.indexOf("/api/auth/login") !== -1){
    const rec = USERS[body && body.username];
    if (!rec || rec.password !== (body && body.password))
      return Promise.resolve(makeResp(401, { ok: false, error: "Sai tên đăng nhập hoặc mật khẩu." }));
    return Promise.resolve(makeResp(200, { ok: true, token: "jwt-" + body.username }));
  }
  if (u.indexOf("/api/auth/me") !== -1){
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    return Promise.resolve(makeResp(200, { ok: true, user: { username: tokenUser, balance: rec.balance,
      role: rec.role, discount_percent: 0, telegram_id: null } }));
  }
  if (u.indexOf("/api/auth/logout") !== -1) return Promise.resolve(makeResp(200, { ok: true }));
  if (u.indexOf("/api/shop/orders/") !== -1 && u.indexOf("/check-ban") !== -1){
    const code = u.split("/api/shop/orders/")[1].split("/check-ban")[0];
    startCalls.push({ code: code });
    if (tokenUser !== "webbuyer")
      return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    if (startMode === "already") return Promise.resolve(makeResp(409, { ok: false, error: "check_in_progress" }));
    if (startMode === "fail") return Promise.resolve(makeResp(500, { ok: false, error: "server_error" }));
    return Promise.resolve(makeResp(202, { ok: true, code: code, check_status: "pending" }));
  }
  if (u.indexOf("/api/check/progress") !== -1){
    const code = decodeURIComponent((u.split("code=")[1] || "").split("&")[0]);
    const script = progressScript[code];
    if (!script || !script.length)
      return Promise.resolve(makeResp(404, { ok: false, error: "not_found" }));
    const next = script.length > 1 ? script.shift() : script[0];
    if (next.body && next.body.status === "done" && next.body.result === "banned" && refundOnBanned[code]){
      USERS.webbuyer.balance = 250000; // backend hoan tien TRUOC khi tra done/banned
    }
    return Promise.resolve(makeResp(next.status || 200, next.body));
  }
  if (u.indexOf("/api/shop/buy") !== -1){
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    const code = body && body.code;
    buyCalls.push({ code: code });
    const price = priceOf(code);
    if (rec.balance < price)
      return Promise.resolve(makeResp(402, { ok: false, error: "insufficient_balance",
        price: price, balance: rec.balance, shortfall: price - rec.balance }));
    rec.balance -= price;
    return Promise.resolve(makeResp(200, { ok: true,
      order: { id: 1, code: code, price: price, balance: rec.balance },
      account: { username: "testuser123", password: "testpass123" } }));
  }
  return Promise.resolve(makeResp(404, { ok: false, error: "not found: " + u }));
}
function running(step, pct, code){ return { status: 200, body: { step: step, percent: pct, message: "dang chay", status: "running", code: code } }; }
function done(result, code){ return { status: 200, body: { step: "done", percent: 100, message: "xong", status: "done", code: code, result: result } }; }

/* ---------- harness ------------------------------------------------------- */
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

async function makePage(){
  const appSrc = appJs.replace(/var API_BASE_URL = "[^"]*";/, 'var API_BASE_URL = "' + API_URL + '";');
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = function(){ return { matches: false, media: "", addEventListener: function(){}, removeEventListener: function(){} }; };
  w.HTMLCanvasElement.prototype.getContext = function(){ return null; };
  w.fetch = fakeFetch;
  dom.window.eval(animJs);
  dom.window.eval(chkJs);
  dom.window.eval(appSrc);
  for (let i = 0; i < 40; i++){
    await sleep(150);
    if (w.document.querySelector('[data-buy="api-LQ9002"]')) break;
  }
  return { dom: dom, w: w };
}
function balanceText(w){
  const el = w.document.querySelector("[data-balance]");
  return el ? el.textContent : "";
}
async function waitForBalance(w, expected, timeoutMs){
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 3000)){
    if (balanceText(w) === expected) return true;
    await sleep(100);
  }
  return balanceText(w) === expected;
}
async function login(w, user, passw){
  const d = w.document;
  d.querySelector("#topLoginBtn").click();
  await sleep(100);
  d.querySelector("#authUser").value = user;
  d.querySelector("#authPass").value = passw;
  d.querySelector("#authForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(900);
}
async function waitFor(w, fn, timeoutMs){
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 6000)){
    if (fn()) return true;
    await sleep(100);
  }
  return fn();
}
function buyModalText(w){
  const b = w.document.querySelector("#buyBody");
  return b ? b.textContent : "";
}
function buyActionsHtml(w){
  const a = w.document.querySelector("#buyActions");
  return a ? a.innerHTML : "";
}
function checkModalOpen(w){
  return w.document.querySelector("#checkModal").classList.contains("open");
}
function checkTitle(w){
  const t = w.document.querySelector("#chkTitle");
  return t ? t.textContent : "";
}
async function buyCode(w, code){
  w.document.querySelector('[data-buy="api-' + code + '"]').click();
  await sleep(300);
  w.document.querySelector("[data-buy-confirm]").click();
}
async function openOrders(w){
  const btn = w.document.querySelector("[data-buy-orders]");
  if (btn) btn.click();
  await sleep(400);
}
function ordersText(w){
  const el = w.document.querySelector("#ordersList");
  return el ? el.textContent : "";
}
function resetState(){
  USERS.webbuyer.balance = 250000;
  buyCalls = []; startCalls = [];
  progressScript = {}; refundOnBanned = {};
  startMode = "ok";
}

(async function(){
  console.log("== a. mua info -> clean ==");
  resetState();
  progressScript.LQ9002 = [running("login", 30, "LQ9002"), running("check_ban", 60, "LQ9002"), done("clean", "LQ9002")];
  refundOnBanned.LQ9002 = true;
  const p1 = await makePage();
  check("a0. kho test co du 2 acc (random + info) tren trang 1",
    !!p1.w.document.querySelector('[data-buy="api-LQ9001"]')
    && !!p1.w.document.querySelector('[data-buy="api-LQ9002"]'));
  await login(p1.w, "webbuyer", "buyerpass1");
  check("a1. dang nhap xong, so du 250.000d", balanceText(p1.w) === "250.000đ", balanceText(p1.w));
  await buyCode(p1.w, "LQ9002");
  await sleep(500);
  check("a2. mua info xong -> modal check mo (dang chay, co nut Bo qua)",
    checkModalOpen(p1.w) && p1.w.document.querySelector("#chkSkip").classList.contains("show"));
  await waitFor(p1.w, function(){ return checkTitle(p1.w) === "Tài khoản an toàn"; });
  check("a2b. check xong clean -> modal hien ket qua + nut 'Xem tài khoản ngay'",
    checkTitle(p1.w) === "Tài khoản an toàn"
    && p1.w.document.querySelector("#chkBtnPrimary").textContent === "Xem tài khoản ngay");
  p1.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(200);
  check("a3. bam nut -> modal dong, hien tk|mk + ghi chu khong ban",
    !checkModalOpen(p1.w)
    && buyModalText(p1.w).indexOf("testuser123") !== -1
    && buyModalText(p1.w).indexOf("testpass123") !== -1
    && buyModalText(p1.w).indexOf("không bị ban") !== -1, buyModalText(p1.w).slice(0, 200));
  await waitForBalance(p1.w, "232.000đ", 3000);
  check("a4. so du tru dung 18.000d (232.000d)", balanceText(p1.w) === "232.000đ", balanceText(p1.w));
  await openOrders(p1.w);
  check("a5. don info trong lich su, khong co nut 'Kiểm tra ban' (da tu check roi)",
    ordersText(p1.w).indexOf("LQ9002") !== -1
    && ordersText(p1.w).indexOf("Kiểm tra ban") === -1);
  p1.dom.window.close();

  console.log("== b. mua info -> banned ==");
  resetState();
  progressScript.LQ9002 = [running("login", 30, "LQ9002"), done("banned", "LQ9002")];
  refundOnBanned.LQ9002 = true;
  const p2 = await makePage();
  await login(p2.w, "webbuyer", "buyerpass1");
  await buyCode(p2.w, "LQ9002");
  await sleep(500);
  check("b1. mua info xong -> modal check mo", checkModalOpen(p2.w));
  await waitFor(p2.w, function(){ return checkTitle(p2.w) === "Tài khoản đã bị ban"; });
  check("b1b. banned -> modal hien banner 'Đã hoàn tiền' + nut 'Đã hiểu'",
    p2.w.document.querySelector("#chkResult").textContent.indexOf("Đã hoàn tiền") !== -1
    && p2.w.document.querySelector("#chkBtnPrimary").textContent === "Đã hiểu");
  p2.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(200);
  check("b2. bam 'Đã hiểu' -> modal mua hien thong bao hoan tien, KHONG hien tk|mk",
    !checkModalOpen(p2.w)
    && buyModalText(p2.w).indexOf("đã hoàn tiền") !== -1
    && buyModalText(p2.w).indexOf("testuser123") === -1
    && buyModalText(p2.w).indexOf("testpass123") === -1, buyModalText(p2.w).slice(0, 200));
  await waitForBalance(p2.w, "250.000đ", 3000);
  check("b3. so du ve 250.000d (da hoan 18.000d)", balanceText(p2.w) === "250.000đ", balanceText(p2.w));
  await openOrders(p2.w);
  check("b4. don co badge 'Đã hoàn tiền', khong co nut mat / xem lai tk|mk",
    ordersText(p2.w).indexOf("Đã hoàn tiền") !== -1
    && !p2.w.document.querySelector(".ord-eye-btn")
    && ordersText(p2.w).indexOf("testuser123") === -1, ordersText(p2.w).slice(0, 200));
  p2.dom.window.close();

  console.log("== c. mua info, probe 404 (checker tat) ==");
  resetState();
  progressScript.LQ9002 = []; // progress tra 404 -> khong co check
  const p3 = await makePage();
  await login(p3.w, "webbuyer", "buyerpass1");
  await buyCode(p3.w, "LQ9002");
  await sleep(900);
  check("c1. probe 404 -> KHONG mo modal check", !checkModalOpen(p3.w));
  check("c2. hien tk|mk ngay + ghi chu 'Chưa kiểm tra được ban lúc này'",
    buyModalText(p3.w).indexOf("testuser123") !== -1
    && buyModalText(p3.w).indexOf("Chưa kiểm tra được ban lúc này") !== -1,
    buyModalText(p3.w).slice(0, 200));
  check("c3. co nut 'Kiểm tra lại' trong modal mua",
    buyActionsHtml(p3.w).indexOf("data-check-retry") !== -1);
  p3.dom.window.close();

  console.log("== d. mua random -> nut Kiem tra ban (manual, clean) ==");
  resetState();
  progressScript.LQ9001 = [running("login", 30, "LQ9001"), done("clean", "LQ9001")];
  const p4 = await makePage();
  await login(p4.w, "webbuyer", "buyerpass1");
  await buyCode(p4.w, "LQ9001");
  await sleep(900);
  check("d1. mua random xong -> KHONG mo modal check, hien tk|mk ngay",
    !checkModalOpen(p4.w) && buyModalText(p4.w).indexOf("testuser123") !== -1);
  await waitForBalance(p4.w, "247.000đ", 3000);
  check("d2. so du tru dung 3.000d (247.000d)", balanceText(p4.w) === "247.000đ", balanceText(p4.w));
  await openOrders(p4.w);
  const chkBtn4 = p4.w.document.querySelector('[data-check-ban="LQ9001"]');
  check("d3. don random co nut 'Kiểm tra ban'", !!chkBtn4);
  chkBtn4.click();
  await sleep(300);
  check("d4. bam nut -> POST /api/shop/orders/<code>/check-ban 1 lan, modal manual mo",
    startCalls.length === 1 && startCalls[0].code === "LQ9001" && checkModalOpen(p4.w),
    JSON.stringify(startCalls));
  await waitFor(p4.w, function(){ return checkTitle(p4.w) === "Tài khoản an toàn"; });
  check("d5. manual clean -> 'Tài khoản an toàn' + nut chinh 'Đóng'",
    checkTitle(p4.w) === "Tài khoản an toàn"
    && p4.w.document.querySelector("#chkBtnPrimary").textContent === "Đóng");
  p4.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(200);
  check("d6. dong modal manual -> so du van 247.000d, don khong bi hoan tien",
    !checkModalOpen(p4.w) && balanceText(p4.w) === "247.000đ"
    && ordersText(p4.w).indexOf("Đã hoàn tiền") === -1);
  p4.dom.window.close();

  console.log("== e. manual check random -> banned (khong hoan tien) ==");
  resetState();
  progressScript.LQ9001 = [running("login", 30, "LQ9001"), done("banned", "LQ9001")];
  refundOnBanned.LQ9001 = false; // acc random: khong hoan tien
  const p5 = await makePage();
  await login(p5.w, "webbuyer", "buyerpass1");
  await buyCode(p5.w, "LQ9001");
  await sleep(900);
  await openOrders(p5.w);
  const chkBtn5 = p5.w.document.querySelector('[data-check-ban="LQ9001"]');
  check("e0. don random co nut 'Kiểm tra ban'", !!chkBtn5);
  chkBtn5.click();
  await waitFor(p5.w, function(){ return checkTitle(p5.w) === "Tài khoản đã bị ban"; });
  check("e1. manual banned -> modal ghi ro 'không được hoàn tiền'",
    p5.w.document.querySelector("#chkResult").textContent.indexOf("không được hoàn tiền") !== -1);
  p5.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(200);
  check("e2. dong modal -> don van giu tk|mk, so du van 247.000d, khong badge hoan tien",
    ordersText(p5.w).indexOf("Đã hoàn tiền") === -1
    && balanceText(p5.w) === "247.000đ"
    && !!p5.w.document.querySelector(".ord-eye-btn"));
  p5.dom.window.close();

  console.log("\nKET QUA: " + pass + " PASS, " + fail + " FAIL");
  if (failures.length) console.log("FAILURES: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})();
