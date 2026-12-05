/* ============================================================================
   Test frontend — UX bổ sung admin (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-ux.js
   (từ thư mục files/admin-page/)

   Nạp admin.html + admin.js THẬT, mock fetch đúng contract cũ + revenue
   mở rộng (stock_by_kind, orders_by_day 14 ngày). Kiểm:
     a. thu gọn: nhạc mặc định thu gọn, mục khác mở; toggle chevron
        aria-expanded; sidebar/tìm kiếm tự mở mục đang thu gọn.
     b. CSV: helper thuần (BOM, nháy kép nhân đôi, CRLF), nút ở dashboard
        + từng mục, tên file anhdev-<type>-YYYYMMDD.csv, header + quoting
        từng loại, users chưa tải thì fetch fresh /api/admin/users.
     c. chart phụ: 14 cột đơn/ngày, donut kho theo loại + legend %,
        dữ liệu 0 vẫn vẽ an toàn.
     d. tìm chức năng không dấu: "phí gian hàng" và "phi gian hang" đều
        ra mục Phí gian hàng, Enter cuộn + highlight; không khớp hiện
        "Không tìm thấy chức năng nào"; mã LQ1222 vẫn vào tìm kho acc.
   Mọi dữ liệu đều FAKE.
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ADMIN_DIR = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ADMIN_DIR, "admin.html"), "utf8");
const adminJs = fs.readFileSync(path.join(ADMIN_DIR, "admin.js"), "utf8");

let zeroCharts = false;
let calls = [];
function revenueData(){
  const days = [];
  for (let i = 0; i < 14; i++) {
    const dd = new Date(Date.UTC(2026, 10, 22 + i));
    days.push({
      date: dd.toISOString().slice(0, 10),
      label: String(dd.getUTCDate()).padStart(2, "0") + "/" + String(dd.getUTCMonth() + 1).padStart(2, "0"),
      orders: zeroCharts ? 0 : i,
      revenue: zeroCharts ? 0 : i * 10000
    });
  }
  return {
    ok: true,
    totals: {
      revenue_completed: 1000000, web_revenue: 800000, manual_revenue: 200000,
      orders_completed: 10, web_orders_completed: 8, manual_orders_completed: 2,
      manual_pending_count: 1, manual_paid_count: 1, manual_open_count: 2,
      stock_available: 100, stock_held: 3, stock_sold: 10
    },
    months: [
      { month: "2026-11", label: "Th11/2026", web_revenue: 300000, manual_revenue: 100000, revenue: 400000, orders: 4 },
      { month: "2026-12", label: "Th12/2026", web_revenue: 500000, manual_revenue: 100000, revenue: 600000, orders: 6 }
    ],
    recent_orders: [],
    stock_by_kind: zeroCharts ? { random: 0, info: 0, white: 0 } : { random: 60, info: 30, white: 10 },
    orders_by_day: days
  };
}
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  const method = opts.method || "GET";
  calls.push({ url: u, method: method });
  if (u.indexOf("/api/auth/login") !== -1)
    return Promise.resolve(makeResp(200, { token: "jwt-test-admin",
      user: { id: 1, username: "admin", role: "admin" } }));
  if (u.indexOf("/api/health") !== -1)
    return Promise.resolve(makeResp(200, { ok: true }));
  if (u.indexOf("/api/admin/random-index") !== -1)
    return Promise.resolve(makeResp(200, { total: 60 }));
  if (u.indexOf("/api/admin/random-search") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, total: 1, results: [
      { code: "LQ1222", price: 18000, kind: "random", rank: "" }
    ] }));
  if (u.indexOf("/api/admin/shop/revenue") !== -1)
    return Promise.resolve(makeResp(200, revenueData()));
  if (u.indexOf("/api/maintenance") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, maintenance: false, message: "" }));
  if (u.indexOf("/api/admin/shop/manual-orders") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, count: 1, orders: [
      { id: 1, code: "LQ9001", buyer_name: 'fake,"khach"1', contact: "@fake1", price: 18000,
        status: "completed", note: "ghi, chu", created_at: "2026-12-03 05:00:00",
        updated_at: "2026-12-03 06:00:00", completed_at: "2026-12-03 06:00:00" }
    ] }));
  if (u.indexOf("/api/admin/shop/sold") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, count: 1, sold: [
      { code: "LQ9006", sold_at: "2026-12-03 04:00:00", username: 'fake,"buyer"9',
        price: 18000, check_status: "clean" }
    ] }));
  if (u.indexOf("/api/admin/users") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, users: [
      { username: "fakeuser1", role: "user", balance: 50000, telegram_id: "111",
        created_at: "2026-12-01 05:00:00" },
      { username: "admin", role: "admin", balance: 250000, telegram_id: "",
        created_at: "2026-11-25 05:00:00" }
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

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function blobText(w, blob){
  if (blob && typeof blob.text === "function") return blob.text();
  return new Promise(function(res, rej){
    const r = new w.FileReader();
    r.onload = function(){ res(r.result); };
    r.onerror = rej;
    r.readAsText(blob);
  });
}

(async function(){
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/admin.html",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  w.fetch = fakeFetch;
  w.confirm = function(){ return true; };
  /* jsdom khong co scrollIntoView / createObjectURL: stub de ghi nhan. */
  const scrolled = [];
  w.Element.prototype.scrollIntoView = function(){ scrolled.push(this.id || ""); };
  const downloads = [];
  const blobs = [];
  w.URL.createObjectURL = function(blob){ blobs.push(blob); return "blob:fake-" + blobs.length; };
  w.URL.revokeObjectURL = function(){};
  w.HTMLAnchorElement.prototype.click = function(){
    downloads.push({ name: this.download, href: this.href });
  };
  dom.window.eval(adminJs);
  d.querySelector("#loginUser").value = "admin";
  d.querySelector("#loginPass").value = "test-admin-pass";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(500);

  function collapseBtn(id){ return d.querySelector('[data-collapse-for="' + id + '"]'); }
  function bodyOf(id){
    return id === "sec-stock" ? d.querySelector("#searchOut") : d.querySelector("#" + id + "-body");
  }

  console.log("== a. thu gon muc dai ==");
  check("a1. nhac mac dinh thu gon (body hidden, aria-expanded=false)",
    !!collapseBtn("sec-music") &&
    bodyOf("sec-music").classList.contains("hidden") &&
    collapseBtn("sec-music").getAttribute("aria-expanded") === "false" &&
    collapseBtn("sec-music").getAttribute("aria-controls") === "sec-music-body");
  check("a2. sold/manual/login/users/stock-results mac dinh mo",
    ["sec-sold", "sec-manual", "sec-loginhist", "sec-users", "sec-stock"].every(function(id){
      return !!collapseBtn(id) && !bodyOf(id).classList.contains("hidden") &&
        collapseBtn(id).getAttribute("aria-expanded") === "true";
    }));
  collapseBtn("sec-music").click();
  check("a3. bam chevron nhac -> mo ra, aria-expanded=true",
    !bodyOf("sec-music").classList.contains("hidden") &&
    collapseBtn("sec-music").getAttribute("aria-expanded") === "true");
  collapseBtn("sec-sold").click();
  check("a4. thu gon don da ban bang nut header",
    bodyOf("sec-sold").classList.contains("hidden") &&
    collapseBtn("sec-sold").getAttribute("aria-expanded") === "false");
  /* anchor.click da bi stub de bat download -> dispatch event truc tiep */
  d.querySelector('.nav-item[data-nav="sec-sold"]')
    .dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  check("a5. bam sidebar Don da ban -> tu mo lai",
    !bodyOf("sec-sold").classList.contains("hidden") &&
    collapseBtn("sec-sold").getAttribute("aria-expanded") === "true");

  console.log("== b. xuat CSV ==");
  const csv = w.AnhDevAdminCsv;
  check("b1. helper buildCsv: BOM + quoting + nhay kep nhan doi + CRLF",
    !!csv && csv.buildCsv(["A", "B"], [['x,"y"', "z"], [1, null]]) ===
      "\uFEFF\"A\",\"B\"\r\n\"x,\"\"y\"\"\",\"z\"\r\n\"1\",\"\"\r\n",
    csv && JSON.stringify(csv.buildCsv(["A", "B"], [['x,"y"', "z"], [1, null]])));
  check("b2. ten file anhdev-<type>-YYYYMMDD.csv",
    /^anhdev-don-da-ban-\d{8}\.csv$/.test(csv.csvFilename("don-da-ban")),
    csv.csvFilename("don-da-ban"));
  check("b3. nut xuat o dashboard (5 loai) + tung muc sold/manual/users/stock",
    d.querySelectorAll(".export-bar [data-export]").length === 5 &&
    !!d.querySelector('#sec-sold [data-export="sold"]') &&
    !!d.querySelector('#sec-manual [data-export="manual"]') &&
    !!d.querySelector('#sec-users [data-export="users"]') &&
    !!d.querySelector('#sec-stock [data-export="stock"]'));

  async function exportAndRead(kind){
    const before = downloads.length;
    d.querySelector('.export-bar [data-export="' + kind + '"]').click();
    await sleep(300);
    if (downloads.length !== before + 1) return null;
    const blob = blobs[blobs.length - 1];
    let bytes = null;
    if (blob && typeof blob.arrayBuffer === "function")
      bytes = Array.from(new Uint8Array(await blob.arrayBuffer()).slice(0, 3));
    return { name: downloads[downloads.length - 1].name,
             text: await blobText(w, blob), bytes: bytes };
  }
  const soldCsv = await exportAndRead("sold");
  check("b4. CSV don da ban: ten file, BOM, header, quoting username co dau phay/nhay",
    !!soldCsv && /^anhdev-don-da-ban-\d{8}\.csv$/.test(soldCsv.name) &&
    JSON.stringify(soldCsv.bytes) === JSON.stringify([0xEF, 0xBB, 0xBF]) &&
    soldCsv.text.indexOf('"Mã acc","Người mua","Giá (đ)","Thời gian bán","Trạng thái check"') !== -1 &&
    soldCsv.text.indexOf('"LQ9006","fake,""buyer""9","18000"') !== -1 &&
    soldCsv.text.indexOf("\r\n") !== -1,
    soldCsv && (soldCsv.name + " / " + JSON.stringify(soldCsv.text.slice(0, 160))));
  const revCsv = await exportAndRead("revenue");
  check("b5. CSV doanh thu theo thang: header + dong Th12/2026",
    !!revCsv && /^anhdev-doanh-thu-\d{8}\.csv$/.test(revCsv.name) &&
    revCsv.text.indexOf('"Tháng","Mã tháng","Doanh thu web (đ)"') !== -1 &&
    revCsv.text.indexOf('"Th12/2026","2026-12","500000","100000","600000","6"') !== -1,
    revCsv && JSON.stringify(revCsv.text.slice(0, 200)));
  calls = [];
  const usersCsv = await exportAndRead("users");
  check("b6. CSV nguoi dung: chua tai thi fetch /api/admin/users, co so du",
    !!usersCsv && /^anhdev-nguoi-dung-\d{8}\.csv$/.test(usersCsv.name) &&
    calls.some(function(c){ return c.url.indexOf("/api/admin/users") !== -1; }) &&
    usersCsv.text.indexOf('"Tài khoản","Vai trò","Số dư (đ)"') !== -1 &&
    usersCsv.text.indexOf('"fakeuser1","user","50000"') !== -1,
    usersCsv && JSON.stringify(usersCsv.text.slice(0, 200)));
  const stockCsv = await exportAndRead("stock");
  check("b7. CSV tong hop kho: random/info/white + tong/giữ/da ban",
    !!stockCsv && /^anhdev-kho-acc-\d{8}\.csv$/.test(stockCsv.name) &&
    stockCsv.text.indexOf('"Acc random còn bán","60"') !== -1 &&
    stockCsv.text.indexOf('"Acc info còn bán","30"') !== -1 &&
    stockCsv.text.indexOf('"Acc white còn bán","10"') !== -1 &&
    stockCsv.text.indexOf('"Tổng kho còn bán","100"') !== -1,
    stockCsv && JSON.stringify(stockCsv.text.slice(0, 200)));
  const manCsv = await exportAndRead("manual");
  check("b8. CSV don thu cong: header + quoting khach/ghi chu, trang thai tieng Viet",
    !!manCsv && /^anhdev-don-thu-cong-\d{8}\.csv$/.test(manCsv.name) &&
    manCsv.text.indexOf('"Mã acc","Khách","Liên hệ"') !== -1 &&
    manCsv.text.indexOf('"fake,""khach""1"') !== -1 &&
    manCsv.text.indexOf('"Hoàn thành"') !== -1 &&
    manCsv.text.indexOf('"ghi, chu"') !== -1,
    manCsv && JSON.stringify(manCsv.text.slice(0, 220)));

  console.log("== c. chart phu tu du lieu that ==");
  const dayBars = d.querySelectorAll("#revOrdersChart svg rect.rev-day-bar");
  check("c1. chart don/ngay du 14 cot, nhan ngay + so don, gradient cyan->violet",
    dayBars.length === 14 &&
    d.querySelector("#revOrdersChart").textContent.indexOf("05/12") !== -1 &&
    Array.from(dayBars).every(function(r){ return r.getAttribute("fill") === "url(#revGradDay)"; }) &&
    d.querySelector("#revOrdersChart svg desc").textContent.indexOf("91 đơn") !== -1,
    "bars=" + dayBars.length);
  const segs = d.querySelectorAll("#revStockChart svg circle.donut-seg");
  check("c2. donut kho 3 segment random/info/white + legend so luong/%",
    segs.length === 3 &&
    Array.from(segs).map(function(c){ return c.getAttribute("data-kind"); }).join(",") === "random,info,white" &&
    d.querySelector("#revStockChart").textContent.indexOf("100") !== -1 &&
    d.querySelector("#revStockChart").textContent.indexOf("60 · 60%") !== -1 &&
    d.querySelector("#revStockChart").textContent.indexOf("10 · 10%") !== -1,
    d.querySelector("#revStockChart").textContent);
  zeroCharts = true;
  d.querySelector("#dashRefreshBtn").click();
  await sleep(500);
  check("c3. du lieu 0: van 14 cot stub, donut 0 khong segment, khong vo",
    d.querySelectorAll("#revOrdersChart svg rect.rev-day-bar").length === 14 &&
    Array.from(d.querySelectorAll("#revOrdersChart svg rect.rev-day-bar"))
      .every(function(r){ return Number(r.getAttribute("height")) >= 2; }) &&
    d.querySelectorAll("#revStockChart svg circle.donut-seg").length === 0 &&
    d.querySelector("#revStockChart").textContent.indexOf("Chưa có acc nào trong kho") !== -1);
  zeroCharts = false;

  console.log("== d. tim chuc nang khong dau ==");
  const gs = d.querySelector("#globalSearch");
  const box = d.querySelector("#globalSearchResults");
  function typeSearch(q){
    gs.value = q;
    gs.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
  function submitSearch(){
    d.querySelector("#globalSearchForm")
      .dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  }
  typeSearch("phí gian hàng");
  check("d1. go 'phí gian hàng' -> dropdown co Phi gian hang dau tien",
    !box.classList.contains("hidden") &&
    box.querySelector(".gs-item").textContent.indexOf("Phí gian hàng") !== -1,
    box.textContent);
  typeSearch("phi gian hang");
  check("d2. go 'phi gian hang' (khong dau) -> van ra Phi gian hang",
    box.querySelector(".gs-item").textContent.indexOf("Phí gian hàng") !== -1,
    box.textContent);
  check("d3. helper search: ca 2 dang deu khop sec-fee dau tien",
    w.AnhDevAdminSearch.searchAdminSections("phí gian hàng")[0].id === "sec-fee" &&
    w.AnhDevAdminSearch.searchAdminSections("phi gian hang")[0].id === "sec-fee" &&
    w.AnhDevAdminSearch.normalizeSearchText("Đơn đã bán") === "don da ban");
  scrolled.length = 0;
  submitSearch();
  check("d4. Enter -> cuon toi sec-fee + highlight, dropdown dong",
    scrolled.indexOf("sec-fee") !== -1 &&
    d.querySelector("#sec-fee").classList.contains("sec-highlight") &&
    box.classList.contains("hidden"),
    "scrolled=" + scrolled.join(","));
  collapseBtn("sec-music").click();
  typeSearch("nhac");
  submitSearch();
  check("d5. tim 'nhac' khi nhac dang thu gon -> tu mo + cuon toi",
    !bodyOf("sec-music").classList.contains("hidden") &&
    scrolled.indexOf("sec-music") !== -1);
  typeSearch("xyzqqq");
  const callsBefore = calls.length;
  submitSearch();
  check("d6. khong khop -> 'Khong tim thay chuc nang nao', khong goi tim kho",
    box.textContent.indexOf("Không tìm thấy chức năng nào") !== -1 &&
    !calls.slice(callsBefore).some(function(c){ return c.url.indexOf("random-search") !== -1; }),
    box.textContent);
  collapseBtn("sec-stock").click();
  calls = [];
  typeSearch("LQ1222");
  check("d7. go ma LQ1222 -> dropdown goi y tim acc trong kho",
    box.textContent.indexOf("Tìm acc LQ1222 trong kho") !== -1, box.textContent);
  submitSearch();
  await sleep(300);
  check("d8. Enter LQ1222 -> dien o tim kho, mo ket qua, goi random-search",
    d.querySelector("#q").value === "LQ1222" &&
    !bodyOf("sec-stock").classList.contains("hidden") &&
    calls.some(function(c){ return c.url.indexOf("/api/admin/random-search") !== -1; }) &&
    d.querySelector("#searchOut").textContent.indexOf("LQ1222") !== -1,
    d.querySelector("#searchOut").textContent);

  console.log("== e. nut hamburger 3 gach ==");
  const css = fs.readFileSync(path.join(ADMIN_DIR, "admin.css"), "utf8");
  const ham = d.querySelector("#sidebarBtn");
  check("e1. nut co 3 gach, aria-controls/expanded, vung cham 44px",
    ham.querySelectorAll(".ham-line").length === 3 &&
    ham.getAttribute("aria-controls") === "sidebar" &&
    ham.hasAttribute("aria-expanded") &&
    css.indexOf(".icon-btn{") !== -1 && css.indexOf("width:44px;height:44px") !== -1 &&
    css.indexOf(".hamburger-btn.is-open .ham-line:nth-child(1)") !== -1 &&
    css.indexOf("rotate(45deg)") !== -1 && css.indexOf("rotate(-45deg)") !== -1);
  /* jsdom mac dinh khong khop (max-width:1024px) -> che do desktop */
  ham.click();
  check("e2. desktop bam 1: sidebar thu gon, KHONG overlay che nut",
    d.body.classList.contains("sidebar-collapsed") &&
    !d.body.classList.contains("sidebar-open") &&
    d.querySelector("#sidebarOverlay").classList.contains("hidden") &&
    ham.getAttribute("aria-expanded") === "false" &&
    ham.getAttribute("aria-label") === "Mở menu" &&
    ham.classList.contains("is-collapsed"));
  ham.click();
  check("e3. desktop bam 2: mo lai sidebar, aria-expanded=true",
    !d.body.classList.contains("sidebar-collapsed") &&
    ham.getAttribute("aria-expanded") === "true" &&
    ham.getAttribute("aria-label") === "Đóng menu");
  d.querySelector('.nav-item[data-nav="sec-sold"]')
    .dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  check("e4. desktop bam muc sidebar khong tu thu gon",
    !d.body.classList.contains("sidebar-collapsed"));
  let mobileFlag = true;
  w.matchMedia = function(q){
    return { matches: mobileFlag && q.indexOf("1024") !== -1, media: q,
             addEventListener: function(){}, removeEventListener: function(){} };
  };
  w.dispatchEvent(new w.Event("resize"));
  check("e5. chuyen sang mobile: drawer dong, aria-expanded=false",
    !d.body.classList.contains("sidebar-open") &&
    ham.getAttribute("aria-expanded") === "false");
  ham.click();
  check("e6. mobile bam 1: drawer mo + overlay + nut thanh X (is-open)",
    d.body.classList.contains("sidebar-open") &&
    !d.querySelector("#sidebarOverlay").classList.contains("hidden") &&
    ham.classList.contains("is-open") &&
    ham.getAttribute("aria-expanded") === "true");
  ham.click();
  check("e7. mobile bam nut X: drawer dong, overlay an",
    !d.body.classList.contains("sidebar-open") &&
    d.querySelector("#sidebarOverlay").classList.contains("hidden") &&
    !ham.classList.contains("is-open"));
  ham.click();
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("e8. mobile Escape dong drawer",
    !d.body.classList.contains("sidebar-open") &&
    ham.getAttribute("aria-expanded") === "false");
  ham.click();
  d.querySelector("#sidebarOverlay").click();
  check("e9. mobile bam overlay dong drawer",
    !d.body.classList.contains("sidebar-open"));
  mobileFlag = false;
  w.dispatchEvent(new w.Event("resize"));
  check("e10. ve desktop: trang thai sach, sidebar mo, khong overlay",
    !d.body.classList.contains("sidebar-open") &&
    !d.body.classList.contains("sidebar-collapsed") &&
    d.querySelector("#sidebarOverlay").classList.contains("hidden") &&
    ham.getAttribute("aria-expanded") === "true");

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
