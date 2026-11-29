/* ============================================================================
   Test frontend — Seller dashboard (seller.html + seller.js, jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-seller.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp seller.html + seller.js THẬT từ files/admin-page/ vào jsdom, mock fetch
   để giả lập backend. Mọi username/tên shop trong file này đều là FAKE
   (fakebuyer, fakeseller, "Shop Fake Test", ...), chỉ dùng để test luồng
   seller, không phải tài khoản thật.

   Hợp đồng backend giả lập (theo DESIGN_SELLER_3ROLES.md mục 5):
     POST /api/auth/login -> JWT; GET /api/auth/me -> {user}
     GET  /api/seller/me -> shop + stats + listings + sales + fee (seller);
                            403 khi chưa phải seller
     GET  /api/seller/requests/mine -> request mới nhất {id, shop_name,
                            status, created_at} hoặc 404 nếu chưa gửi
                            yêu cầu nào (dùng để khôi phục trạng thái
                            yêu cầu sau khi user tải lại trang)
     POST /api/seller/requests {shop_name} -> 200 pending; trùng -> 409
     POST /api/seller/listings {accounts} -> {added, skipped, codes}
     GET  /api/seller/fee -> {fee_type, fee_value}

   Kịch bản:
     a. phần tử seller tồn tại (login, form đăng ký, dashboard, form đăng acc).
     b. chưa đăng nhập -> hiện form login, ẩn dashboard.
     c. đăng nhập user thường -> hiện form "Đăng ký bán hàng", ẩn dashboard
        seller; /me 403 không đá về login.
     d. đăng ký tên shop rỗng -> regErr, KHÔNG gọi POST requests.
     e. đăng ký tên hợp lệ -> POST /api/seller/requests {shop_name};
        trạng thái hiện "đang chờ".
     f. đăng ký lần 2 -> 409, regErr báo "đang chờ", trạng thái vẫn pending.
     g. đăng nhập seller -> dashboard hiện: tên shop, trạng thái, 4 thẻ
        thống kê (2 / 3 / 54.000đ / 5.400đ), phí "10%", bảng acc đang bán
        2 dòng, lịch sử bán 3 dòng kèm phí từng đơn.
     h. seller đăng 2 acc (Nhập nhanh) -> POST /api/seller/listings đúng
        2 accounts; toast "Đã đăng 2 acc".
     i. seller đăng 101 acc -> báo lỗi "Tối đa 100 acc", KHÔNG gọi POST.
     j. đăng nhập admin -> banner read-only hiện, form đăng acc ẩn,
        form đăng ký ẩn.
     k. seller.html/seller.js không chứa innerHTML/onclick/localStorage.
     l. tải lại trang sau khi đã gửi yêu cầu: probeRequest gọi
        GET /api/seller/requests/mine và regStatus vẫn hiện "đang chờ"
        (không cần gửi lại yêu cầu, không gọi POST mới).
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ADMIN_DIR = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ADMIN_DIR, "seller.html"), "utf8");
const sellerJs = fs.readFileSync(path.join(ADMIN_DIR, "seller.js"), "utf8");
const sellerHtmlSrc = html;
const API_URL = "https://anhdev-store-backend.onrender.com";

/* ---------- fake backend -------------------------------------------------- */
const USERS = {
  fakebuyer: { password: "buyerpass1", role: "user", balance: 250000 },
  fakeseller: { password: "sellerpass1", role: "seller", balance: 100000 },
  fakeadmin: { password: "adminpass1", role: "admin", balance: 500000 }
};
const ME_PAYLOAD = {
  ok: true,
  shop: { shop_name: "Shop Fake Test", shop_slug: "shop-fake-test", status: "active", username: "fakeseller" },
  stats: { selling: 2, sold: 3, revenue: 54000, fees: 5400 },
  fee: { fee_type: "percent", fee_value: 10 },
  listings: [
    { code: "LQ9001", kind: "info", rank: "Cao Thủ", price: 18000 },
    { code: "LQ9002", kind: "random", rank: "", price: 7000 }
  ],
  sales: [
    { order_code: "LQ8001", price: 18000, fee: 1800, sold_at: "2026-11-29 10:00:00" },
    { order_code: "LQ8002", price: 18000, fee: 1800, sold_at: "2026-11-29 11:00:00" },
    { order_code: "LQ8003", price: 18000, fee: 1800, sold_at: "2026-11-29 12:00:00" }
  ]
};
let requested = false;      // đã có yêu cầu pending chưa
let requestCalls = [];      // {shop_name}
let listingCalls = [];      // {accounts}
let meCalls = 0;
let mineCalls = 0;          // số lần gọi GET /api/seller/requests/mine
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  const body = opts.body ? JSON.parse(opts.body) : null;
  const auth = (opts.headers && opts.headers.Authorization) || "";
  const tokenUser = auth.replace(/^Bearer\s+/, "").replace(/^jwt-/, "");
  if (u.indexOf("/api/auth/login") !== -1){
    const rec = USERS[body && body.username];
    if (!rec || rec.password !== (body && body.password))
      return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    return Promise.resolve(makeResp(200, { ok: true, token: "jwt-" + body.username,
      user: { id: 1, username: body.username, role: rec.role } }));
  }
  if (u.indexOf("/api/auth/me") !== -1){
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    return Promise.resolve(makeResp(200, { ok: true,
      user: { id: 1, username: tokenUser, role: rec.role, balance: rec.balance } }));
  }
  if (u.indexOf("/api/auth/logout") !== -1)
    return Promise.resolve(makeResp(200, { ok: true }));
  /* /mine PHẢI đứng trước handler /api/seller/requests chung (indexOf
     khớp cả "/mine"): GET /mine trả request mới nhất, hoặc 404 khi chưa
     gửi yêu cầu nào — không được rơi vào nhánh tạo request (POST). */
  if (u.indexOf("/api/seller/requests/mine") !== -1){
    mineCalls++;
    if (!requested)
      return Promise.resolve(makeResp(404, { ok: false, error: "no_request" }));
    return Promise.resolve(makeResp(200,
      { id: 1, shop_name: "Shop Fake Test", status: "pending", created_at: "2026-11-29 00:30:00" }));
  }
  if (u.indexOf("/api/seller/requests") !== -1){
    if (requested)
      return Promise.resolve(makeResp(409, { ok: false, error: "request_exists" }));
    requested = true;
    requestCalls.push({ shop_name: body && body.shop_name });
    return Promise.resolve(makeResp(200, { ok: true, request: { status: "pending" } }));
  }
  if (u.indexOf("/api/seller/listings") !== -1){
    const rec = USERS[tokenUser];
    if (!rec || rec.role !== "seller")
      return Promise.resolve(makeResp(403, { ok: false, error: "forbidden" }));
    listingCalls.push({ accounts: body && body.accounts });
    const n = (body && body.accounts && body.accounts.length) || 0;
    const codes = [];
    for (let i = 0; i < n; i++) codes.push("LQ90" + String(10 + i));
    return Promise.resolve(makeResp(200, { ok: true, added: n, skipped: 0, codes: codes }));
  }
  if (u.indexOf("/api/seller/me") !== -1){
    meCalls++;
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    if (rec.role !== "seller")
      return Promise.resolve(makeResp(403, { ok: false, error: "not_seller" }));
    return Promise.resolve(makeResp(200, JSON.parse(JSON.stringify(ME_PAYLOAD))));
  }
  if (u.indexOf("/api/seller/fee") !== -1)
    return Promise.resolve(makeResp(200, { fee_type: "percent", fee_value: 10 }));
  return Promise.resolve(makeResp(404, { error: "not found: " + u }));
}

/* ---------- harness ------------------------------------------------------- */
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function toasts(w){
  return Array.from(w.document.querySelectorAll(".toast-item")).map(function(t){ return t.textContent; });
}
async function makePage(){
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/seller.html",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = fakeFetch;
  w.confirm = function(){ return true; };
  dom.window.eval(sellerJs);
  await sleep(100);
  return { dom: dom, w: w };
}
async function login(w, user, pass){
  const d = w.document;
  d.querySelector("#loginUser").value = user;
  d.querySelector("#loginPass").value = pass;
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(500);
}
function rowsIn(d, sel){
  return Array.from(d.querySelectorAll(sel + " tbody tr"));
}

(async function(){
  console.log("== a. phần tử seller ==");
  const p0 = await makePage();
  const d0 = p0.w.document;
  check("a1. login form + nút đăng nhập tồn tại",
    !!d0.querySelector("#loginForm") && !!d0.querySelector("#loginBtn"));
  check("a2. form đăng ký (shopName, regBtn, regStatus) tồn tại",
    !!d0.querySelector("#shopName") && !!d0.querySelector("#regBtn") &&
    !!d0.querySelector("#regStatus"));
  check("a3. dashboard seller (4 thẻ thống kê, listings, sales, fee) tồn tại",
    !!d0.querySelector("#statSelling") && !!d0.querySelector("#statSold") &&
    !!d0.querySelector("#statRevenue") && !!d0.querySelector("#statFees") &&
    !!d0.querySelector("#listingsOut") && !!d0.querySelector("#salesOut") &&
    !!d0.querySelector("#feeLine"));
  check("a4. form đăng acc (Nhập nhanh/JSON, tối đa 100) tồn tại",
    !!d0.querySelector("#listChat") && !!d0.querySelector("#listJson") &&
    !!d0.querySelector("#listChatBtn") && !!d0.querySelector("#listJsonBtn"));
  check("a5. mục Hỗ trợ có link Telegram admin",
    !!d0.querySelector('a[href="https://t.me/devbn_bot"]'));

  console.log("== b. chưa đăng nhập ==");
  check("b1. hiện form login, ẩn dashboard",
    d0.querySelector("#loginSec").classList.contains("hidden") === false &&
    d0.querySelector("#dashSec").classList.contains("hidden") === true);

  console.log("== c. user thường -> form đăng ký ==");
  requested = false; requestCalls = []; listingCalls = []; meCalls = 0; mineCalls = 0;
  const p1 = await makePage();
  await login(p1.w, "fakebuyer", "buyerpass1");
  const d1 = p1.w.document;
  check("c1. đăng nhập xong hiện dashboard, form đăng ký hiện",
    d1.querySelector("#dashSec").classList.contains("hidden") === false &&
    d1.querySelector("#regSec").classList.contains("hidden") === false,
    "dash hidden=" + d1.querySelector("#dashSec").classList.contains("hidden"));
  check("c2. dashboard seller ẨN với user thường",
    d1.querySelector("#sellerSec").classList.contains("hidden") === true);
  check("c3. probeRequest 404 KHÔNG đá về login (vẫn ở dashboard)",
    d1.querySelector("#loginSec").classList.contains("hidden") === true,
    "mineCalls=" + mineCalls);
  check("c4. chưa có yêu cầu nào -> regStatus vẫn ẩn",
    d1.querySelector("#regStatus").classList.contains("hidden") === true);
  check("c5. probeRequest gọi GET /api/seller/requests/mine để dò yêu cầu cũ",
    mineCalls >= 1, "mineCalls=" + mineCalls);
  check("c6. dò /mine khi chưa có yêu cầu KHÔNG tạo request mới (404, không POST)",
    requestCalls.length === 0, JSON.stringify(requestCalls));

  console.log("== d. đăng ký tên rỗng ==");
  requestCalls = [];
  d1.querySelector("#shopName").value = "   ";
  d1.querySelector("#regBtn").click();
  await sleep(200);
  check("d1. regErr báo nhập tên gian hàng",
    d1.querySelector("#regErr").textContent.indexOf("Nhập tên gian hàng") !== -1,
    d1.querySelector("#regErr").textContent);
  check("d2. KHÔNG gọi POST /api/seller/requests", requestCalls.length === 0);

  console.log("== e. đăng ký tên hợp lệ ==");
  d1.querySelector("#shopName").value = "Shop Fake Test";
  d1.querySelector("#regBtn").click();
  await sleep(400);
  check("e1. POST requests 1 lần, body {shop_name: 'Shop Fake Test'}",
    requestCalls.length === 1 && requestCalls[0].shop_name === "Shop Fake Test",
    JSON.stringify(requestCalls));
  check("e2. trạng thái hiện 'đang chờ'",
    d1.querySelector("#regStatus").classList.contains("hidden") === false &&
    d1.querySelector("#regStatus").textContent.indexOf("đang chờ") !== -1,
    d1.querySelector("#regStatus").textContent);

  console.log("== f. đăng ký lần 2 -> 409 ==");
  d1.querySelector("#regBtn").click();
  await sleep(400);
  check("f1. KHÔNG gọi POST mới khi đã có yêu cầu (409 từ backend)",
    requestCalls.length === 1, JSON.stringify(requestCalls));
  check("f2. regErr báo đã có yêu cầu đang chờ",
    d1.querySelector("#regErr").textContent.indexOf("đang chờ") !== -1,
    d1.querySelector("#regErr").textContent);
  check("f3. trạng thái vẫn 'đang chờ'",
    d1.querySelector("#regStatus").textContent.indexOf("đang chờ") !== -1);

  console.log("== l. tải lại trang: trạng thái pending vẫn hiện qua /mine ==");
  mineCalls = 0;
  const p1b = await makePage();
  await login(p1b.w, "fakebuyer", "buyerpass1");
  const d1b = p1b.w.document;
  check("l1. sau reload, probeRequest gọi GET /api/seller/requests/mine",
    mineCalls >= 1, "mineCalls=" + mineCalls);
  check("l2. sau reload, regStatus hiện 'đang chờ' (khôi phục từ /mine)",
    d1b.querySelector("#regStatus").classList.contains("hidden") === false &&
    d1b.querySelector("#regStatus").textContent.indexOf("đang chờ") !== -1,
    d1b.querySelector("#regStatus").textContent);
  check("l3. khôi phục trạng thái KHÔNG gọi POST /api/seller/requests mới",
    requestCalls.length === 1, JSON.stringify(requestCalls));

  console.log("== g. seller -> dashboard đầy đủ ==");
  const p2 = await makePage();
  await login(p2.w, "fakeseller", "sellerpass1");
  const d2 = p2.w.document;
  check("g1. dashboard seller hiện, form đăng ký ẩn",
    d2.querySelector("#sellerSec").classList.contains("hidden") === false &&
    d2.querySelector("#regSec").classList.contains("hidden") === true);
  check("g2. header shop: tên 'Shop Fake Test', trạng thái 'Đang hoạt động'",
    d2.querySelector("#shopNameHead").textContent === "Shop Fake Test" &&
    d2.querySelector("#shopStatus").textContent === "Đang hoạt động",
    d2.querySelector("#shopNameHead").textContent + " / " + d2.querySelector("#shopStatus").textContent);
  check("g3. 4 thẻ thống kê: 2 đang bán / 3 đã bán / 54.000đ / 5.400đ",
    d2.querySelector("#statSelling").textContent === "2" &&
    d2.querySelector("#statSold").textContent === "3" &&
    d2.querySelector("#statRevenue").textContent === "54.000đ" &&
    d2.querySelector("#statFees").textContent === "5.400đ",
    [d2.querySelector("#statSelling").textContent, d2.querySelector("#statSold").textContent,
     d2.querySelector("#statRevenue").textContent, d2.querySelector("#statFees").textContent].join("|"));
  check("g4. phí hiện hành: 'Phí bán: 10% mỗi acc bán được'",
    d2.querySelector("#feeLine").textContent.indexOf("Phí bán: 10% mỗi acc bán được") !== -1,
    d2.querySelector("#feeLine").textContent);
  check("g5. bảng acc đang bán: 2 dòng (LQ9001 info 18.000, LQ9002 random 7.000)",
    rowsIn(d2, "#listingsOut").length === 2 &&
    rowsIn(d2, "#listingsOut")[0].textContent.indexOf("LQ9001") !== -1 &&
    rowsIn(d2, "#listingsOut")[0].textContent.indexOf("18.000") !== -1 &&
    rowsIn(d2, "#listingsOut")[1].textContent.indexOf("LQ9002") !== -1,
    rowsIn(d2, "#listingsOut").map(function(r){ return r.textContent; }).join(" // "));
  check("g6. lịch sử bán: 3 dòng, phí từng đơn 1.800đ",
    rowsIn(d2, "#salesOut").length === 3 &&
    rowsIn(d2, "#salesOut").every(function(r){ return r.textContent.indexOf("1.800") !== -1; }),
    rowsIn(d2, "#salesOut").map(function(r){ return r.textContent; }).join(" // "));

  console.log("== h. seller đăng 2 acc ==");
  listingCalls = [];
  d2.querySelector("#listChat").value = "fakeuser123|fakepass123|18000|info|Cao Thủ\nfakeuser456|fakepass456|7000|random";
  d2.querySelector("#listChatBtn").click();
  await sleep(500);
  check("h1. POST listings 1 lần, đúng 2 accounts (username/price/kind)",
    listingCalls.length === 1 && listingCalls[0].accounts.length === 2 &&
    listingCalls[0].accounts[0].username === "fakeuser123" &&
    listingCalls[0].accounts[0].price === 18000 &&
    listingCalls[0].accounts[0].kind === "info" &&
    listingCalls[0].accounts[1].username === "fakeuser456",
    JSON.stringify(listingCalls));
  check("h2. toast 'Đã đăng 2 acc lên gian hàng.'",
    toasts(p2.w).some(function(t){ return t.indexOf("Đã đăng 2 acc lên gian hàng.") !== -1; }),
    JSON.stringify(toasts(p2.w)));

  console.log("== i. seller đăng 101 acc -> chặn ở client ==");
  listingCalls = [];
  const many = [];
  for (let i = 0; i < 101; i++) many.push("fakeuser" + i + "|fakepass" + i);
  d2.querySelector("#listChat").value = many.join("\n");
  d2.querySelector("#listChatBtn").click();
  await sleep(300);
  check("i1. listErr báo 'Tối đa 100 acc'",
    d2.querySelector("#listErr").textContent.indexOf("Tối đa 100 acc") !== -1,
    d2.querySelector("#listErr").textContent);
  check("i2. KHÔNG gọi POST listings khi quá 100 acc", listingCalls.length === 0);

  console.log("== j. admin mở seller.html -> read-only ==");
  const p3 = await makePage();
  await login(p3.w, "fakeadmin", "adminpass1");
  const d3 = p3.w.document;
  check("j1. banner read-only hiện",
    d3.querySelector("#adminNote").classList.contains("hidden") === false &&
    d3.querySelector("#adminNote").textContent.indexOf("chỉ xem") !== -1,
    d3.querySelector("#adminNote").textContent);
  check("j2. form đăng acc ẨN với admin (không đăng acc hộ)",
    d3.querySelector("#listSec").classList.contains("hidden") === true);
  check("j3. form đăng ký ẨN với admin",
    d3.querySelector("#regSec").classList.contains("hidden") === true);
  check("j4. phí hiện hành vẫn tải được cho admin",
    d3.querySelector("#feeLine").textContent.indexOf("Phí bán: 10%") !== -1,
    d3.querySelector("#feeLine").textContent);

  console.log("== k. không dùng innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("k. seller.js không chứa '" + bad + "'", sellerJs.indexOf(bad) === -1);
    check("k. seller.html không chứa '" + bad + "'", sellerHtmlSrc.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
