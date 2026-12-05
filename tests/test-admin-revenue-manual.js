/* ============================================================================
   Test frontend — Doanh thu + Đơn thủ công (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-revenue-manual.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp admin.html + admin.js THẬT vào jsdom, mock fetch giả lập backend
   đúng contract:
     GET   /api/admin/shop/revenue
     GET   /api/admin/shop/manual-orders?status=
     POST  /api/admin/shop/manual-orders
     PATCH /api/admin/shop/manual-orders/<id>
   Mọi mã acc/tên khách trong file này đều là FAKE (LQ90xx, fakekhach...).

   Kịch bản:
     a. nav Doanh thu/Đơn thủ công trong Menu, section đúng vị trí sau stat grid.
     b. KPI doanh thu + note tách web/thủ công, đơn chờ, tổng đơn, kho còn.
     c. biểu đồ SVG 6 cột gradient violet->cyan, nhãn giá trị + tháng,
        title/desc truy cập được; tháng 0 vẫn có cột.
     d. đơn mới nhất: mã/khách/giá/giờ VN/badge Web + Thủ công.
     e. bảng đơn thủ công: badge tiếng Việt + nút hành động đúng từng trạng thái.
     f. tạo đơn không giá (không gửi price) + có giá; lỗi API hiện tiếng Việt.
     g. lọc theo trạng thái gọi ?status= đúng, chỉ còn đơn khớp.
     h. bấm nút chuyển trạng thái -> PATCH {status} đúng + tải lại list/revenue.
     i. nút Làm mới dữ liệu tải lại revenue + manual; tháng toàn 0 vẫn 6 cột.
     j. admin.html/admin.js không chứa innerHTML/onclick/localStorage.
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ADMIN_DIR = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ADMIN_DIR, "admin.html"), "utf8");
const adminJs = fs.readFileSync(path.join(ADMIN_DIR, "admin.js"), "utf8");

/* ---------- fake backend -------------------------------------------------- */
let zeroMonths = false;
let manualOrders = [
  { id: 1, code: "LQ9001", buyer_name: "fakekhach1", contact: "@fakekhach1", price: 18000,
    status: "pending", note: "", created_at: "2026-12-03 05:00:00", updated_at: "2026-12-03 05:00:00", completed_at: null },
  { id: 2, code: "LQ9002", buyer_name: "fakekhach2", contact: "0900000002", price: 30000,
    status: "paid", note: "khách quen", created_at: "2026-12-03 06:00:00", updated_at: "2026-12-03 06:30:00", completed_at: null },
  { id: 3, code: "LQ9003", buyer_name: "fakekhach3", contact: "@fakekhach3", price: 45000,
    status: "completed", note: "", created_at: "2026-12-02 06:00:00", updated_at: "2026-12-02 07:00:00", completed_at: "2026-12-02 07:00:00" },
  { id: 4, code: "LQ9004", buyer_name: "fakekhach4", contact: "@fakekhach4", price: 12000,
    status: "cancelled", note: "", created_at: "2026-12-01 06:00:00", updated_at: "2026-12-01 07:00:00", completed_at: null },
  { id: 5, code: "LQ9005", buyer_name: "fakekhach5", contact: "@fakekhach5", price: 20000,
    status: "refunded", note: "", created_at: "2026-11-30 06:00:00", updated_at: "2026-11-30 07:00:00", completed_at: "2026-11-30 06:30:00" }
];
let nextId = 6;
let maintOn = false;
let maintFail = false;
let calls = [];
function revenueData(){
  const months = zeroMonths
    ? ["Th7/2026", "Th8/2026", "Th9/2026", "Th10/2026", "Th11/2026", "Th12/2026"].map(function(label, i){
        return { month: "2026-" + String(7 + i).padStart(2, "0"), label: label,
                 web_revenue: 0, manual_revenue: 0, revenue: 0, orders: 0 };
      })
    : [
        { month: "2026-07", label: "Th7/2026", web_revenue: 0, manual_revenue: 0, revenue: 0, orders: 0 },
        { month: "2026-08", label: "Th8/2026", web_revenue: 500000, manual_revenue: 0, revenue: 500000, orders: 20 },
        { month: "2026-09", label: "Th9/2026", web_revenue: 1500000, manual_revenue: 300000, revenue: 1800000, orders: 55 },
        { month: "2026-10", label: "Th10/2026", web_revenue: 2000000, manual_revenue: 500000, revenue: 2500000, orders: 70 },
        { month: "2026-11", label: "Th11/2026", web_revenue: 3000000, manual_revenue: 745000, revenue: 3745000, orders: 90 },
        { month: "2026-12", label: "Th12/2026", web_revenue: 3000000, manual_revenue: 800000, revenue: 3800000, orders: 95 }
      ];
  return {
    ok: true,
    totals: {
      revenue_completed: 12345000, web_revenue: 10000000, manual_revenue: 2345000,
      orders_completed: 42, web_orders_completed: 40, manual_orders_completed: 2,
      manual_pending_count: 3, manual_paid_count: 2, manual_open_count: 5,
      stock_available: 12087, stock_held: 5, stock_sold: 30
    },
    months: months,
    recent_orders: [
      { code: "LQ9003", buyer: "fakekhach3", price: 45000, sold_at: "2026-12-03 05:00:00", source: "manual", status: "completed" },
      { code: "LQ9006", buyer: "fakebuyer9", price: 18000, sold_at: "2026-12-03 04:00:00", source: "web", status: "completed" }
    ]
  };
}
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  const method = opts.method || "GET";
  const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push({ url: u, method: method, body: body });
  if (u.indexOf("/api/auth/login") !== -1)
    return Promise.resolve(makeResp(200, { token: "jwt-test-admin",
      user: { id: 1, username: "admin", role: "admin" } }));
  if (u.indexOf("/api/auth/me") !== -1)
    return Promise.resolve(makeResp(200, { user: { id: 1, username: "admin", role: "admin" } }));
  if (u.indexOf("/api/health") !== -1)
    return Promise.resolve(makeResp(200, { ok: true }));
  if (u.indexOf("/api/admin/random-index") !== -1)
    return Promise.resolve(makeResp(200, { total: 12087 }));
  if (u.indexOf("/api/admin/shop/revenue") !== -1)
    return Promise.resolve(makeResp(200, revenueData()));
  if (u.indexOf("/api/admin/maintenance") !== -1 && method === "POST") {
    if (maintFail)
      return Promise.resolve(makeResp(500, { ok: false, error: "maintenance_failed",
        message: "Không lưu được trạng thái bảo trì." }));
    maintOn = !!(body && body.enabled);
    return Promise.resolve(makeResp(200, { ok: true, maintenance: maintOn,
      message: maintOn ? "Shop tạm ngưng bảo trì." : "" }));
  }
  if (u.indexOf("/api/maintenance") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, maintenance: maintOn,
      message: maintOn ? "Shop tạm ngưng bảo trì." : "" }));
  const mPatch = u.match(/\/api\/admin\/shop\/manual-orders\/(\d+)/);
  if (mPatch && method === "PATCH") {
    const o = manualOrders.find(function(x){ return x.id === Number(mPatch[1]); });
    if (!o) return Promise.resolve(makeResp(404, { ok: false, error: "order_not_found",
      message: "Không tìm thấy đơn thủ công này." }));
    o.status = body.status;
    o.updated_at = "2026-12-03 08:00:00";
    if (body.status === "completed") o.completed_at = "2026-12-03 08:00:00";
    return Promise.resolve(makeResp(200, { ok: true, order: o }));
  }
  if (u.indexOf("/api/admin/shop/manual-orders") !== -1 && method === "POST") {
    if (body.code === "LQ9999")
      return Promise.resolve(makeResp(409, { ok: false, error: "account_sold",
        message: "Acc này đã bán rồi." }));
    const o = {
      id: nextId++, code: body.code, buyer_name: body.buyer_name, contact: body.contact,
      price: body.price != null ? body.price : 25000, status: "pending",
      note: body.note || "", created_at: "2026-12-03 09:00:00",
      updated_at: "2026-12-03 09:00:00", completed_at: null
    };
    manualOrders.unshift(o);
    return Promise.resolve(makeResp(201, { ok: true, order: o }));
  }
  if (u.indexOf("/api/admin/shop/manual-orders") !== -1) {
    const m = u.match(/[?&]status=([^&]*)/);
    const st = m ? decodeURIComponent(m[1]) : "";
    const list = st ? manualOrders.filter(function(x){ return x.status === st; }) : manualOrders;
    return Promise.resolve(makeResp(200, { ok: true, count: list.length, orders: list }));
  }
  if (u.indexOf("/api/admin/shop/sold") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, count: 1, sold: [
      { code: "LQ9006", sold_at: "2026-12-03 04:00:00", username: "fakebuyer9", price: 18000, check_status: null }
    ] }));
  if (u.indexOf("/api/admin/login-history") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, items: [], total: 0 }));
  if (u.indexOf("/api/music/list") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, songs: [] }));
  if (u.indexOf("/api/seller/requests") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, requests: [] }));
  if (u.indexOf("/api/seller/fee") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, fee_type: "percent", fee_value: 10 }));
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
async function makePage(){
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/admin.html",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = fakeFetch;
  w.confirm = function(){ return true; };
  dom.window.eval(adminJs);
  const d = w.document;
  d.querySelector("#loginUser").value = "admin";
  d.querySelector("#loginPass").value = "test-admin-pass";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(400);
  return { dom: dom, w: w };
}
function rows(d, outId){
  return Array.from(d.querySelectorAll("#" + outId + " tbody tr"));
}
function rowByCode(d, outId, code){
  return rows(d, outId).find(function(tr){ return tr.textContent.indexOf(code) !== -1; });
}
function actionLabels(tr){
  return Array.from(tr.querySelectorAll("[data-manual-action]")).map(function(b){ return b.textContent; });
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. nav + section ton tai dung vi tri ==");
  const navRev = d.querySelector('.nav-item[data-nav="sec-revenue"]');
  const navMan = d.querySelector('.nav-item[data-nav="sec-manual"]');
  check("a1. nav Doanh thu + Don thu cong dung href",
    !!navRev && navRev.getAttribute("href") === "#sec-revenue" &&
    navRev.textContent.indexOf("Doanh thu") !== -1 &&
    !!navMan && navMan.getAttribute("href") === "#sec-manual" &&
    navMan.textContent.indexOf("Đơn thủ công") !== -1);
  const statGrid = d.querySelector(".stat-grid");
  const secRev = d.querySelector("#sec-revenue");
  const secMan = d.querySelector("#sec-manual");
  check("a2. section Doanh thu ngay sau stat grid, Don thu cong sau Doanh thu",
    !!secRev && !!secMan &&
    !!(statGrid.compareDocumentPosition(secRev) & w.Node.DOCUMENT_POSITION_FOLLOWING) &&
    !!(secRev.compareDocumentPosition(secMan) & w.Node.DOCUMENT_POSITION_FOLLOWING) &&
    !!(secMan.compareDocumentPosition(d.querySelector("#sec-stock")) & w.Node.DOCUMENT_POSITION_FOLLOWING));
  check("a3. link truy cap nhanh toi manual/sold/check/stock",
    ["#sec-manual", "#sec-sold", "#sec-check", "#sec-stock"].every(function(h){
      return !!secRev.querySelector('a[href="' + h + '"]');
    }));
  check("a4. da load revenue + manual ngay sau dang nhap",
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/revenue") !== -1; }) &&
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/manual-orders") !== -1; }),
    JSON.stringify(calls.map(function(c){ return c.method + " " + c.url; })));

  console.log("== b. KPI doanh thu ==");
  check("b1. doanh thu hoan thanh + note tach web/thu cong",
    d.querySelector("#revTotal").textContent === "12.345.000đ" &&
    d.querySelector("#revTotalNote").textContent.indexOf("Web 10.000.000đ") !== -1 &&
    d.querySelector("#revTotalNote").textContent.indexOf("Thủ công 2.345.000đ") !== -1,
    d.querySelector("#revTotal").textContent + " / " + d.querySelector("#revTotalNote").textContent);
  check("b2. don cho xu ly = pending+paid + note breakdown",
    d.querySelector("#revOpen").textContent === "5" &&
    d.querySelector("#revOpenNote").textContent.indexOf("Chờ xử lý 3") !== -1 &&
    d.querySelector("#revOpenNote").textContent.indexOf("Đã trả 2") !== -1,
    d.querySelector("#revOpen").textContent + " / " + d.querySelector("#revOpenNote").textContent);
  check("b3. tong don hoan thanh + tach web/thu cong",
    d.querySelector("#revOrders").textContent === "42" &&
    d.querySelector("#revOrdersNote").textContent.indexOf("Web 40") !== -1 &&
    d.querySelector("#revOrdersNote").textContent.indexOf("Thủ công 2") !== -1);
  check("b4. kho con + note dang giu/da ban",
    d.querySelector("#revStock").textContent === "12.087" &&
    d.querySelector("#revStockNote").textContent.indexOf("Đang giữ 5") !== -1 &&
    d.querySelector("#revStockNote").textContent.indexOf("Đã bán 30") !== -1,
    d.querySelector("#revStock").textContent + " / " + d.querySelector("#revStockNote").textContent);

  console.log("== c. bieu do 6 thang SVG ==");
  const bars = d.querySelectorAll("#revChart svg rect.rev-bar");
  const stops = Array.from(d.querySelectorAll("#revChart linearGradient stop"))
    .map(function(s){ return s.getAttribute("stop-color"); });
  check("c1. du 6 cot, fill gradient violet->cyan",
    bars.length === 6 &&
    Array.from(bars).every(function(r){ return r.getAttribute("fill") === "url(#revGrad)"; }) &&
    stops[0] === "#8B5CF6" && stops[1] === "#22D3EE",
    "bars=" + bars.length + " stops=" + stops.join(","));
  check("c2. nhan gia tri + thang, thang 0 van co cot stub",
    d.querySelector("#revChart").textContent.indexOf("3.800.000đ") !== -1 &&
    d.querySelector("#revChart").textContent.indexOf("Th12/2026") !== -1 &&
    d.querySelector("#revChart").textContent.indexOf("0đ") !== -1 &&
    Number(bars[0].getAttribute("height")) >= 2);
  check("c3. svg co title/desc truy cap duoc",
    !!d.querySelector("#revChart svg title") &&
    d.querySelector("#revChart svg title").textContent.indexOf("6 tháng") !== -1 &&
    !!d.querySelector("#revChart svg desc") &&
    d.querySelector("#revChart svg desc").textContent.indexOf("Th12/2026") !== -1);

  console.log("== d. don moi nhat ==");
  check("d1. 2 dong, badge Thu cong/Web, gia VND, gio VN (+7)",
    rows(d, "revRecent").length === 2 &&
    rowByCode(d, "revRecent", "LQ9003").textContent.indexOf("Thủ công") !== -1 &&
    rowByCode(d, "revRecent", "LQ9003").textContent.indexOf("45.000đ") !== -1 &&
    rowByCode(d, "revRecent", "LQ9003").textContent.indexOf("2026-12-03 12:00:00") !== -1 &&
    rowByCode(d, "revRecent", "LQ9006").textContent.indexOf("Web") !== -1,
    rows(d, "revRecent").map(function(tr){ return tr.textContent; }).join(" // "));

  console.log("== e. bang don thu cong + nut theo trang thai ==");
  check("e1. du 5 don, badge tieng Viet tung trang thai",
    rows(d, "manualOut").length === 5 &&
    rowByCode(d, "manualOut", "LQ9001").textContent.indexOf("Chờ xử lý") !== -1 &&
    rowByCode(d, "manualOut", "LQ9002").textContent.indexOf("Đã trả") !== -1 &&
    rowByCode(d, "manualOut", "LQ9003").textContent.indexOf("Hoàn thành") !== -1 &&
    rowByCode(d, "manualOut", "LQ9004").textContent.indexOf("Đã hủy") !== -1 &&
    rowByCode(d, "manualOut", "LQ9005").textContent.indexOf("Hoàn tiền") !== -1,
    rows(d, "manualOut").map(function(tr){ return tr.textContent; }).join(" // "));
  check("e2. pending: Da tra + Huy; paid: Hoan thanh + Huy + Hoan tien",
    actionLabels(rowByCode(d, "manualOut", "LQ9001")).join("|") === "Đã trả|Hủy" &&
    actionLabels(rowByCode(d, "manualOut", "LQ9002")).join("|") === "Hoàn thành|Hủy|Hoàn tiền");
  check("e3. completed: Hoan tien; cancelled/refunded: khong nut",
    actionLabels(rowByCode(d, "manualOut", "LQ9003")).join("|") === "Hoàn tiền" &&
    actionLabels(rowByCode(d, "manualOut", "LQ9004")).length === 0 &&
    actionLabels(rowByCode(d, "manualOut", "LQ9005")).length === 0);
  check("e4. form tao don du truong, gia placeholder gia kho",
    !!d.querySelector("#manualCode") && !!d.querySelector("#manualBuyer") &&
    !!d.querySelector("#manualContact") && !!d.querySelector("#manualNote") &&
    d.querySelector("#manualPrice").getAttribute("placeholder") === "Để trống = giá kho" &&
    !!d.querySelector("#manualCreateBtn") && !!d.querySelector("#manualFilter"));

  console.log("== f. tao don thu cong ==");
  calls = [];
  d.querySelector("#manualCode").value = "lq9010";
  d.querySelector("#manualBuyer").value = "fakekhach10";
  d.querySelector("#manualContact").value = "@fakekhach10";
  d.querySelector("#manualPrice").value = "";
  d.querySelector("#manualNote").value = "giao nhanh";
  d.querySelector("#manualForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(400);
  const postCreate = calls.find(function(c){
    return c.method === "POST" && c.url.indexOf("/api/admin/shop/manual-orders") !== -1;
  });
  check("f1. POST dung payload, khong gui price khi de trong (gia kho)",
    !!postCreate && postCreate.body.code === "LQ9010" &&
    postCreate.body.buyer_name === "fakekhach10" &&
    postCreate.body.contact === "@fakekhach10" &&
    postCreate.body.note === "giao nhanh" &&
    !("price" in postCreate.body),
    JSON.stringify(postCreate && postCreate.body));
  check("f2. don moi hien trong bang (gia kho 25.000d), form da xoa, tai lai revenue",
    !!rowByCode(d, "manualOut", "LQ9010") &&
    rowByCode(d, "manualOut", "LQ9010").textContent.indexOf("25.000đ") !== -1 &&
    d.querySelector("#manualCode").value === "" &&
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/revenue") !== -1; }) &&
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/sold") !== -1; }));
  calls = [];
  d.querySelector("#manualCode").value = "LQ9011";
  d.querySelector("#manualBuyer").value = "fakekhach11";
  d.querySelector("#manualContact").value = "0900000011";
  d.querySelector("#manualPrice").value = "99000";
  d.querySelector("#manualForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(400);
  const postPriced = calls.find(function(c){
    return c.method === "POST" && c.url.indexOf("/api/admin/shop/manual-orders") !== -1;
  });
  check("f3. tao don co gia: gui price so nguyen",
    !!postPriced && postPriced.body.price === 99000 &&
    !!rowByCode(d, "manualOut", "LQ9011"),
    JSON.stringify(postPriced && postPriced.body));
  d.querySelector("#manualCode").value = "LQ9999";
  d.querySelector("#manualBuyer").value = "fakekhach99";
  d.querySelector("#manualContact").value = "@fakekhach99";
  d.querySelector("#manualForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(400);
  check("f4. loi API 409 account_sold hien tieng Viet ro rang",
    d.querySelector("#manualErr").textContent.indexOf("đã bán") !== -1,
    d.querySelector("#manualErr").textContent);

  console.log("== g. loc theo trang thai ==");
  calls = [];
  d.querySelector("#manualFilter").value = "paid";
  d.querySelector("#manualFilter").dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(400);
  check("g1. GET ?status=paid, chi con don Da tra",
    calls.some(function(c){
      return c.method === "GET" && c.url.indexOf("/api/admin/shop/manual-orders?status=paid") !== -1;
    }) &&
    rows(d, "manualOut").length === 1 &&
    !!rowByCode(d, "manualOut", "LQ9002"),
    JSON.stringify(calls.map(function(c){ return c.method + " " + c.url; })));
  d.querySelector("#manualFilter").value = "";
  d.querySelector("#manualFilter").dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(400);
  check("g2. ve Tat ca: du 7 don (5 goc + 2 moi tao)",
    rows(d, "manualOut").length === 7,
    "tim thay " + rows(d, "manualOut").length + " dong");

  console.log("== h. chuyen trang thai bang nut ==");
  calls = [];
  const paidBtn = rowByCode(d, "manualOut", "LQ9001")
    .querySelector('[data-manual-action="paid"]');
  paidBtn.click();
  await sleep(500);
  const patch = calls.find(function(c){ return c.method === "PATCH"; });
  check("h1. PATCH /manual-orders/1 {status:paid}",
    !!patch && patch.url.indexOf("/api/admin/shop/manual-orders/1") !== -1 &&
    patch.body && patch.body.status === "paid",
    JSON.stringify(patch));
  check("h2. sau PATCH tai lai list + revenue, don LQ9001 thanh Da tra co nut Hoan thanh",
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/manual-orders") !== -1; }) &&
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/revenue") !== -1; }) &&
    actionLabels(rowByCode(d, "manualOut", "LQ9001")).join("|") === "Hoàn thành|Hủy|Hoàn tiền");

  console.log("== i. nut Lam moi + thang toan 0 ==");
  zeroMonths = true;
  calls = [];
  d.querySelector("#dashRefreshBtn").click();
  await sleep(500);
  check("i1. Lam moi du lieu tai lai revenue + manual",
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/revenue") !== -1; }) &&
    calls.some(function(c){ return c.method === "GET" && c.url.indexOf("/api/admin/shop/manual-orders") !== -1; }),
    JSON.stringify(calls.map(function(c){ return c.method + " " + c.url; })));
  check("i2. 6 thang toan 0 van du 6 cot stub, khong vo",
    d.querySelectorAll("#revChart svg rect.rev-bar").length === 6 &&
    Array.from(d.querySelectorAll("#revChart svg rect.rev-bar"))
      .every(function(r){ return Number(r.getAttribute("height")) >= 2; }));

  console.log("== k. bao tri shop (maintenance toggle) ==");
  check("k1. sau dang nhap da GET /api/maintenance, trang thai Dang mo ban, toggle tat",
    !!d.querySelector("#maintenanceToggle") && !!d.querySelector("#maintenanceStatus") &&
    d.querySelector("#maintenanceToggle").checked === false &&
    d.querySelector("#maintenanceStatus").textContent.indexOf("Đang mở bán") !== -1,
    d.querySelector("#maintenanceStatus").textContent);
  calls = [];
  d.querySelector("#maintenanceToggle").click();
  await sleep(400);
  const maintPost = calls.find(function(c){
    return c.method === "POST" && c.url.indexOf("/api/admin/maintenance") !== -1;
  });
  check("k2. bat toggle -> POST {enabled:true}, trang thai DANG BAO TRI",
    !!maintPost && maintPost.body && maintPost.body.enabled === true &&
    d.querySelector("#maintenanceToggle").checked === true &&
    d.querySelector("#maintenanceStatus").textContent.indexOf("ĐANG BẢO TRÌ") !== -1,
    JSON.stringify(maintPost) + " / " + d.querySelector("#maintenanceStatus").textContent);
  maintFail = true;
  d.querySelector("#maintenanceToggle").click();
  await sleep(400);
  check("k3. POST loi -> toggle revert ve bat, trang thai giu DANG BAO TRI, co thong bao loi",
    d.querySelector("#maintenanceToggle").checked === true &&
    d.querySelector("#maintenanceStatus").textContent.indexOf("ĐANG BẢO TRÌ") !== -1 &&
    d.querySelector("#revErr").textContent.indexOf("bảo trì") !== -1,
    d.querySelector("#revErr").textContent);
  maintFail = false;
  calls = [];
  d.querySelector("#maintenanceToggle").click();
  await sleep(400);
  const maintOff = calls.find(function(c){
    return c.method === "POST" && c.url.indexOf("/api/admin/maintenance") !== -1;
  });
  check("k4. tat toggle -> POST {enabled:false}, trang thai Dang mo ban",
    !!maintOff && maintOff.body && maintOff.body.enabled === false &&
    d.querySelector("#maintenanceToggle").checked === false &&
    d.querySelector("#maintenanceStatus").textContent.indexOf("Đang mở bán") !== -1);

  console.log("== j. khong dung innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("j. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("j. admin.html không chứa '" + bad + "'", html.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
