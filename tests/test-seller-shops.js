/* ============================================================================
   Test frontend — Mục Gian hàng trên store (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-seller-shops.js
   (từ thư mục files/store-upgrade/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp index.html + assets/app.js THẬT vào jsdom, mock fetch để giả lập
   backend + kho nhỏ tự bịa. Mọi username/tên shop/tk|mk trong file này đều
   là FAKE ("Shop Fake A", "testuser123"/"testpass123", ...), chỉ dùng để
   test luồng gian hàng, không phải dữ liệu thật.

   Hợp đồng backend giả lập (theo DESIGN_SELLER_3ROLES.md mục 5):
     GET /api/seller/shops -> {shops:[{shop_name, shop_slug, username,
                                listing_count}]}
     GET /api/seller/shops/<slug>/accounts -> {accounts:[{code, price,
                                kind, rank, level}]}
     POST /api/shop/buy {code} -> 200 {order, account} (tk|mk fake)

   LƯU Ý (fix C1): mock shops PHẢI dùng đúng field thật `listing_count`
   của backend — mock cũ dùng `accounts_count` nên test pass giả dù
   normShops không đọc đúng số lượng (mọi shop đều hiện "0 acc").

   Kịch bản:
     a. mục Gian hàng tồn tại; list hiện 2 shop (tên + số acc).
     b. bấm vào shop -> xem acc của shop đó (2 acc, badge tên shop).
     c. mua acc của shop (webbuyer) -> POST /api/shop/buy đúng mã, modal
        hiện tk|mk fake, acc biến khỏi lưới shop (không mua lại được).
     d. API shops lỗi -> mục Gian hàng hiện "Chưa có gian hàng nào",
        kho chính vẫn hiện bình thường.
     e. mục Tài khoản: user thường thấy nút "Đăng ký bán hàng" -> seller.html;
        seller thấy "Quản lý gian hàng" -> seller.html.
     f. nút Quay lại trong chi tiết shop -> về lại list shop.
     g. sidebar có nút Gian hàng (data-scroll="shops").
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
const appJsSrc = appJs;
const API_URL = "https://api.test.local";

/* ---------- fake backend + kho ------------------------------------------------ */
const STOCK = {
  ok: true,
  updated_at: "2026-11-29T00:00:00Z",
  accounts: [
    { code: "LQ1001", price: 18000, kind: "random" },
    { code: "LQ1002", price: 25000, kind: "info", rank: "Cao Thủ", level: 30, heroes: 50, skins: 20 }
  ],
  products: []
};
const SHOPS = [
  { shop_name: "Shop Fake A", shop_slug: "shop-fake-a", username: "fakeseller", listing_count: 2 },
  { shop_name: "Shop Fake B", shop_slug: "shop-fake-b", username: "fakebuyer2", listing_count: 1 }
];
const SHOP_ACCOUNTS = {
  "shop-fake-a": [
    { code: "LQ2001", price: 18000, kind: "info", rank: "Cao Thủ", level: 30 },
    { code: "LQ2002", price: 7000, kind: "random" }
  ],
  "shop-fake-b": [
    { code: "LQ2003", price: 15000, kind: "white", rank: "Kim Cương" }
  ]
};
const USERS = {
  webbuyer: { password: "buyerpass1", role: "user", balance: 250000 },
  fakeseller: { password: "sellerpass1", role: "seller", balance: 100000 }
};
let shopsMode = "ok";   // ok | fail
let buyCalls = [];      // {code}
let shopListCalls = 0;
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  if (u.indexOf("stock.json") !== -1) return Promise.resolve(makeResp(200, STOCK));
  const body = opts.body ? JSON.parse(opts.body) : null;
  const auth = (opts.headers && opts.headers.Authorization) || "";
  const tokenUser = auth.replace(/^Bearer\s+/, "").replace(/^jwt-/, "");
  if (u.indexOf("/api/auth/login") !== -1){
    const rec = USERS[body && body.username];
    if (!rec || rec.password !== (body && body.password))
      return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    return Promise.resolve(makeResp(200, { ok: true, token: "jwt-" + body.username }));
  }
  if (u.indexOf("/api/auth/me") !== -1){
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    return Promise.resolve(makeResp(200, { ok: true, user: { username: tokenUser, balance: rec.balance,
      role: rec.role, discount_percent: 0, telegram_id: null } }));
  }
  if (u.indexOf("/api/auth/logout") !== -1) return Promise.resolve(makeResp(200, { ok: true }));
  if (u.indexOf("/api/shop/sold-codes") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, codes: [] }));
  if (u.indexOf("/api/shop/orders") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, orders: [] }));
  if (u.indexOf("/api/seller/shops/") !== -1 && u.indexOf("/accounts") !== -1){
    const slug = decodeURIComponent(u.split("/api/seller/shops/")[1].split("/accounts")[0]);
    return Promise.resolve(makeResp(200, { ok: true, accounts: SHOP_ACCOUNTS[slug] || [] }));
  }
  if (u.indexOf("/api/seller/shops") !== -1){
    shopListCalls++;
    if (shopsMode === "fail") return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(makeResp(200, { ok: true, shops: SHOPS }));
  }
  if (u.indexOf("/api/shop/buy") !== -1){
    const rec = USERS[tokenUser];
    if (!rec) return Promise.resolve(makeResp(401, { ok: false, error: "unauthorized" }));
    const code = body && body.code;
    buyCalls.push({ code: code });
    let price = 0;
    Object.keys(SHOP_ACCOUNTS).forEach(function(k){
      SHOP_ACCOUNTS[k].forEach(function(a){ if (a.code === code) price = a.price; });
    });
    STOCK.accounts.forEach(function(a){ if (a.code === code) price = a.price; });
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
  dom.window.eval(appSrc);
  for (let i = 0; i < 40; i++){
    await sleep(150);
    const pc = w.document.querySelector("#prodCount");
    if (pc && pc.textContent.indexOf("2 / 2") !== -1) break;
  }
  await sleep(300);
  return { dom: dom, w: w };
}
async function login(w, user, pass){
  const d = w.document;
  d.querySelector("#topLoginBtn").click();
  await sleep(100);
  d.querySelector("#authUser").value = user;
  d.querySelector("#authPass").value = pass;
  d.querySelector("#authForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(900);
}
function shopCards(w){
  return Array.from(w.document.querySelectorAll("#shopList .card"));
}
function shopAccBuyBtns(w){
  return Array.from(w.document.querySelectorAll("#shopDetailGrid [data-buy]"));
}

(async function(){
  console.log("== a. list gian hàng ==");
  shopsMode = "ok"; buyCalls = []; shopListCalls = 0;
  USERS.webbuyer.balance = 250000; USERS.fakeseller.balance = 100000;
  const p1 = await makePage();
  const w1 = p1.w, d1 = w1.document;
  check("a1. mục #shops + #shopList tồn tại",
    !!d1.querySelector("#shops") && !!d1.querySelector("#shopList"));
  check("a2. list hiện đúng 2 shop: 'Shop Fake A' (2 acc), 'Shop Fake B' (1 acc)",
    shopCards(w1).length === 2 &&
    shopCards(w1)[0].textContent.indexOf("Shop Fake A") !== -1 &&
    shopCards(w1)[0].textContent.indexOf("2 acc") !== -1 &&
    shopCards(w1)[1].textContent.indexOf("Shop Fake B") !== -1 &&
    shopCards(w1)[1].textContent.indexOf("1 acc") !== -1,
    shopCards(w1).map(function(c){ return c.textContent; }).join(" // "));
  check("a3. mỗi shop có nút 'Xem acc của shop'",
    shopCards(w1).every(function(c){ return c.textContent.indexOf("Xem acc của shop") !== -1; }));
  check("a4. đã gọi GET /api/seller/shops", shopListCalls >= 1, "calls=" + shopListCalls);
  check("a5. kho chính vẫn hiện (2 / 2 sản phẩm)",
    (d1.querySelector("#prodCount") || {}).textContent.indexOf("2 / 2") !== -1,
    (d1.querySelector("#prodCount") || {}).textContent);

  console.log("== b. mở 1 shop ==");
  d1.querySelector('[data-shop="shop-fake-a"]').click();
  await sleep(400);
  check("b1. chi tiết shop hiện, tiêu đề 'Shop Fake A'",
    d1.querySelector("#shopDetail").hidden === false &&
    d1.querySelector("#shopDetailTitle").textContent === "Shop Fake A");
  check("b2. lưới acc của shop có 2 acc (LQ2001, LQ2002) + nút Mua ngay",
    shopAccBuyBtns(w1).length === 2 &&
    !!d1.querySelector('[data-buy="api-LQ2001"]') &&
    !!d1.querySelector('[data-buy="api-LQ2002"]'),
    shopAccBuyBtns(w1).map(function(b){ return b.getAttribute("data-buy"); }).join(","));
  check("b3. acc shop hiện badge tên shop 'Gian hàng: Shop Fake A'",
    d1.querySelector("#shopDetailGrid").textContent.indexOf("Gian hàng: Shop Fake A") !== -1,
    d1.querySelector("#shopDetailGrid").textContent.slice(0, 300));

  console.log("== c. mua acc của shop ==");
  await login(w1, "webbuyer", "buyerpass1");
  buyCalls = [];
  d1.querySelector('[data-buy="api-LQ2001"]').click();
  await sleep(300);
  check("c1. modal mua web hiện nút Xác nhận mua (không phải modal bot)",
    d1.querySelector("#buyActions").innerHTML.indexOf("data-buy-confirm") !== -1 &&
    d1.querySelector("#buyActions").innerHTML.indexOf("Mua trong bot") === -1,
    d1.querySelector("#buyActions").innerHTML.slice(0, 200));
  d1.querySelector("[data-buy-confirm]").click();
  await sleep(700);
  check("c2. chỉ 1 request buy, đúng mã LQ2001",
    buyCalls.length === 1 && buyCalls[0].code === "LQ2001", JSON.stringify(buyCalls));
  check("c3. modal thành công hiện tk|mk fake",
    d1.querySelector("#buyBody").textContent.indexOf("testuser123") !== -1 &&
    d1.querySelector("#buyBody").textContent.indexOf("testpass123") !== -1,
    d1.querySelector("#buyBody").textContent.slice(0, 200));
  check("c4. acc vừa mua biến khỏi lưới shop (không còn nút Mua LQ2001)",
    !d1.querySelector('[data-buy="api-LQ2001"]') &&
    !!d1.querySelector('[data-buy="api-LQ2002"]'));

  console.log("== f. nút Quay lại ==");
  d1.querySelector("#shopBack").click();
  await sleep(200);
  check("f1. bấm Quay lại -> list shop hiện lại, chi tiết ẩn",
    d1.querySelector("#shopDetail").hidden === true && shopCards(w1).length === 2);

  console.log("== e. nút Đăng ký bán hàng ở mục Tài khoản ==");
  d1.querySelector('.bottom-nav button[data-nav="account"]').click();
  await sleep(300);
  const accSeller1 = d1.querySelector("#accSeller");
  check("e1. user thường thấy nút 'Đăng ký bán hàng'",
    !!accSeller1 && accSeller1.textContent.trim() === "Đăng ký bán hàng",
    accSeller1 ? accSeller1.textContent : "khong co nut");
  check("e2. nút trỏ tới seller.html",
    !!accSeller1 && accSeller1.getAttribute("href") === "seller.html",
    accSeller1 ? accSeller1.getAttribute("href") : "khong co nut");
  const p2 = await makePage();
  await login(p2.w, "fakeseller", "sellerpass1");
  p2.w.document.querySelector('.bottom-nav button[data-nav="account"]').click();
  await sleep(300);
  const accSeller2 = p2.w.document.querySelector("#accSeller");
  check("e3. seller thấy nút 'Quản lý gian hàng'",
    !!accSeller2 && accSeller2.textContent.trim() === "Quản lý gian hàng",
    accSeller2 ? accSeller2.textContent : "khong co nut");
  check("e4. nút seller cũng trỏ tới seller.html",
    !!accSeller2 && accSeller2.getAttribute("href") === "seller.html");

  console.log("== g. sidebar có nút Gian hàng ==");
  check("g1. sidebar có nút data-scroll='shops' với chữ 'Gian hàng'",
    !!d1.querySelector('#sidebar [data-scroll="shops"]') &&
    d1.querySelector('#sidebar [data-scroll="shops"]').textContent.indexOf("Gian hàng") !== -1);

  console.log("== d. API shops lỗi -> fallback im lặng ==");
  shopsMode = "fail";
  const p3 = await makePage();
  const d3 = p3.w.document;
  check("d1. shops lỗi -> hiện 'Chưa có gian hàng nào'",
    d3.querySelector("#shopList").textContent.indexOf("Chưa có gian hàng nào") !== -1,
    d3.querySelector("#shopList").textContent.slice(0, 200));
  check("d2. kho chính vẫn hiện (2 / 2 sản phẩm)",
    (d3.querySelector("#prodCount") || {}).textContent.indexOf("2 / 2") !== -1,
    (d3.querySelector("#prodCount") || {}).textContent);

  console.log("== h. app.js chứa contract seller ==");
  check("h1. app.js gọi GET /api/seller/shops", appJsSrc.indexOf("/api/seller/shops") !== -1);
  check("h2. app.js gọi GET /api/seller/shops/<slug>/accounts",
    appJsSrc.indexOf('/api/seller/shops/" + encodeURIComponent(slug) + "/accounts') !== -1);
  check("h3. app.js có badge-shop (badge tên shop)",
    appJsSrc.indexOf("badge-shop") !== -1 && appJsSrc.indexOf("shop_name") !== -1);
  /* C1: normShops phải đọc field thật `listing_count` của backend, ưu
     tiên trước các field cũ (accounts_count/count/total). Fixture SHOPS
     ở trên chỉ có listing_count nên a2 chỉ pass khi normShops đọc đúng
     field này — nếu revert về chỉ đọc accounts_count thì a2 FAIL. */
  const normIdx = appJsSrc.indexOf("function normShops");
  const normSrc = normIdx !== -1 ? appJsSrc.slice(normIdx, normIdx + 800) : "";
  check("h4. normShops đọc `listing_count` (field thật của backend)",
    normSrc.indexOf("listing_count") !== -1);
  check("h5. `listing_count` được ưu tiên trước `accounts_count` trong normShops",
    normSrc.indexOf("listing_count") !== -1 &&
    normSrc.indexOf("listing_count") < normSrc.indexOf("accounts_count"));
  check("h6. normShops vẫn giữ fallback `accounts_count`/`count`/`total`",
    normSrc.indexOf("accounts_count") !== -1 &&
    normSrc.indexOf("s.count") !== -1 &&
    normSrc.indexOf("s.total") !== -1);

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
