"use strict";
/* A = URL API backend. T = JWT phiên admin (chỉ RAM, không lưu trữ). U = user đang đăng nhập. */

const A = "https://anhdev-store-backend.onrender.com";
let T = "";
let U = null;
/* Loc role: usersCache = danh sach user da load (loc client-side, khong
   goi API moi); roleFilter = all|user|admin|seller; usersLoaded = da
   tai danh sach lan nao chua. */
let usersCache = [];
let usersLoaded = false;
let roleFilter = "all";
/* Don da ban: soldCache = danh sach da load (loc/sap xep client-side);
   soldSortAsc = false la moi nhat o tren; soldCheckMap = trang thai
   check-ban theo ma acc (clean/banned/unknown/error/no_check/...). */
let soldCache = [];
let soldLoaded = false;
let soldSortAsc = false;
let soldCheckMap = {};
/* Lich su dang nhap: histCache + bo loc ket qua (all/ok/fail). */
let histCache = [];
let histLoaded = false;
let histFilter = "all";
let checkPollTimer = null;
let rangePollTimer = null;

function el(i){ return document.getElementById(i); }
function ce(t, c, x){
  let n = document.createElement(t);
  if (c) n.className = c;
  if (x != null) n.textContent = x;
  return n;
}
function clr(n){ while (n.firstChild) n.removeChild(n.firstChild); }
function fmt(n){ return Number(n).toLocaleString("vi-VN"); }
function fmtTime(ts){
  /* Backend lưu giờ UTC dạng "YYYY-MM-DD HH:MM:SS" — đổi sang giờ Việt Nam
     (Asia/Ho_Chi_Minh, UTC+7; VN không có giờ mùa hè nên cộng thẳng 7 giờ),
     giữ nguyên dạng đầy đủ để bảng không đổi cột. Sai định dạng thì trả
     nguyên chuỗi gốc, không vỡ trang. */
  if (!ts) return "";
  var m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return String(ts);
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) + 7 * 3600 * 1000);
  if (isNaN(d.getTime())) return String(ts);
  function p(n){ return (n < 10 ? "0" : "") + n; }
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds());
}
function err(w, m){ el(w).textContent = m || ""; }

function ic(a){
  let s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  a.forEach(function(p){
    let n = document.createElementNS("http://www.w3.org/2000/svg", p[0]);
    let b = p[1];
    for (let k in b) n.setAttribute(k, b[k]);
    s.appendChild(n);
  });
  return s;
}

function tbl(h, r){
  let w = ce("div", "table-wrap");
  let t = ce("table");
  if (h) {
    let a = ce("thead");
    let b = ce("tr");
    h.forEach(function(c){
      let d = ce("th", c.c || "");
      d.textContent = c.t || "";
      b.appendChild(d);
    });
    a.appendChild(b);
    t.appendChild(a);
  }
  let y = ce("tbody");
  r.forEach(function(row){
    let q = ce("tr");
    row.forEach(function(c){
      let d = ce("td", c.c || "");
      if (c.e) d.appendChild(c.e);
      else d.textContent = c.t == null ? "" : String(c.t);
      q.appendChild(d);
    });
    y.appendChild(q);
  });
  t.appendChild(y);
  w.appendChild(t);
  return w;
}

function emptyBox(m, a){
  let w = ce("div", "empty");
  if (a) w.appendChild(ic(a));
  w.appendChild(ce("p", "", m));
  return w;
}

function kv(pairs){
  return pairs.map(function(p){
    return [{ t: p[0] }, { t: p[1], c: p[2] || "" }];
  });
}

/* Badge trang thai kieu TailAdmin (pill nen tint nhat). */
function badge(t, tone){
  return ce("span", "badge badge-" + (tone || "gray"), t);
}
function roleBadge(r){
  return badge(r, r === "admin" ? "brand" : (r === "seller" ? "warning" : "gray"));
}
/* Trang thai check-ban -> badge tieng Viet. */
function checkBadge(st){
  if (st === "clean") return badge("Không ban", "success");
  if (st === "banned") return badge("Bị ban", "danger");
  if (st === "unknown") return badge("Chưa xác định", "warning");
  if (st === "error") return badge("Lỗi check", "danger");
  if (st === "pending" || st === "running") return badge("Đang check", "info");
  if (st === "no_check" || st === "skipped") return badge("Chưa check", "gray");
  if (st === "not_found") return badge("Chưa có đơn", "gray");
  return badge("—", "gray");
}
/* Nut copy ma acc (clipboard API, co fallback, khong vo trang khi thieu). */
function copyBtn(code){
  let b = ce("button", "copy-btn");
  b.type = "button";
  b.title = "Copy mã " + code;
  b.setAttribute("aria-label", "Copy mã " + code);
  b.appendChild(ic([
    ["rect", { x: "9", y: "9", width: "12", height: "12", rx: "2" }],
    ["path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }]
  ]));
  b.addEventListener("click", function(){
    let done = function(){ toast("Đã copy mã " + code + ".", true); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, function(){ toast("Không copy được mã " + code + ".", false); });
    } else {
      try {
        let t = ce("textarea");
        t.value = code;
        document.body.appendChild(t);
        t.select();
        document.execCommand("copy");
        document.body.removeChild(t);
        done();
      } catch (e) { toast("Không copy được mã " + code + ".", false); }
    }
  });
  return b;
}
function codeCell(code){
  let w = ce("span");
  w.appendChild(document.createTextNode(code));
  w.appendChild(copyBtn(code));
  return w;
}

function clearToken(){ T = ""; U = null; }

async function api(p, o){
  o = o || {};
  let h = { "Content-Type": "application/json" };
  if (T) h["Authorization"] = "Bearer " + T;
  let r = await fetch(A + p, { method: o.method || "GET", headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  let d = null;
  try { d = await r.json(); } catch (e) { d = null; }
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) { clearToken(); showLogin(); }
    let m = (d && (d.message || d.error)) || ("Lỗi " + r.status);
    let x = new Error(m);
    x.status = r.status;
    x.code = (d && d.error) || "";
    throw x;
  }
  return d;
}

/* Gọi API upload file (multipart): KHÔNG tự set Content-Type để trình
   duyệt gắn boundary; chỉ gắn Bearer. Dùng cho POST /api/admin/music/upload. */
async function apiUpload(p, f){
  let h = {};
  if (T) h["Authorization"] = "Bearer " + T;
  let b = new FormData();
  b.append("file", f);
  let r = await fetch(A + p, { method: "POST", headers: h, body: b });
  let d = null;
  try { d = await r.json(); } catch (e) { d = null; }
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) { clearToken(); showLogin(); }
    let m = (d && (d.message || d.error)) || ("Lỗi " + r.status);
    let x = new Error(m);
    x.status = r.status;
    x.code = (d && d.error) || "";
    throw x;
  }
  return d;
}

function toast(m, ok){
  let w = el("toast");
  let n = ce("div", "toast-item" + (ok === false ? " bad" : ok === true ? " ok" : ""), m);
  w.appendChild(n);
  let kill = function(){ if (n.parentNode) n.parentNode.removeChild(n); };
  let t = setTimeout(kill, 4000);
  n.addEventListener("mouseenter", function(){ clearTimeout(t); });
  n.addEventListener("mouseleave", function(){ t = setTimeout(kill, 4000); });
  while (w.children.length > 3) w.removeChild(w.firstChild);
}

function lock(b, on){
  b.disabled = on;
  if (on) {
    b.dataset.t = b.textContent;
    clr(b);
    b.appendChild(ce("span", "spin"));
    b.appendChild(document.createTextNode(" Đang xử lý…"));
  } else if (b.dataset.t) {
    b.textContent = b.dataset.t;
    delete b.dataset.t;
  }
}

function skel(w, n){
  let o = el(w);
  clr(o);
  for (let i = 0; i < n; i++) o.appendChild(ce("div", "skel"));
}

function showLogin(){
  el("loginSec").classList.remove("hidden");
  el("dashSec").classList.add("hidden");
  el("chip").classList.add("hidden");
  document.body.classList.add("logged-out");
  document.body.classList.remove("sidebar-open");
  document.body.classList.remove("sidebar-collapsed");
  el("sidebarOverlay").classList.add("hidden");
  syncSidebarBtn();
}
function showDash(){
  el("loginSec").classList.add("hidden");
  el("dashSec").classList.remove("hidden");
  el("chip").classList.remove("hidden");
  document.body.classList.remove("logged-out");
  el("who").textContent = U.username + " · " + U.role;
  el("avatar").textContent = String(U.username || "A").charAt(0).toUpperCase();
  el("statUser").textContent = U.username + " · id " + U.id;
}

async function checkSession(){
  if (!T) { showLogin(); return; }
  try {
    let d = await api("/api/auth/me");
    U = d.user;
    if (U.role !== "admin") {
      clearToken();
      err("loginErr", "Tài khoản này không có quyền admin.");
      showLogin();
      return;
    }
    showDash();
    loadDash();
  } catch (e) {
    clearToken();
    showLogin();
  }
}

async function doLogin(ev){
  ev.preventDefault();
  let b = el("loginBtn");
  let u = el("loginUser").value.trim();
  let p = el("loginPass").value;
  err("loginErr", "");
  if (!u || !p) { err("loginErr", "Nhập đủ tên đăng nhập và mật khẩu."); return; }
  lock(b, true);
  try {
    let d = await api("/api/auth/login", { method: "POST", body: { username: u, password: p } });
    if (d.user.role !== "admin") {
      err("loginErr", "Tài khoản này không có quyền admin. Cần đăng nhập bằng tài khoản admin.");
      lock(b, false);
      return;
    }
    T = d.token;
    U = d.user;
    toast("Đăng nhập thành công. Chào " + U.username + ".", true);
    showDash();
    loadDash();
  } catch (e) {
    err("loginErr", e.status === 401 ? "Sai tên đăng nhập hoặc mật khẩu." : ("Không đăng nhập được: " + e.message));
  } finally { lock(b, false); }
}

async function doLogout(){
  try { await api("/api/auth/logout", { method: "POST" }); } catch (e) {}
  clearToken();
  el("loginUser").value = "";
  el("loginPass").value = "";
  showLogin();
  toast("Đã đăng xuất.");
}

function setHealth(ok, ms, msg){
  let s = el("statHealth");
  clr(s);
  s.appendChild(ce("span", "dot " + (ok ? "ok" : "bad")));
  s.appendChild(document.createTextNode(ok ? "Hoạt động" : "Không kết nối"));
  el("statHealthMs").textContent = msg != null ? msg : ("Phản hồi " + ms + " ms");
}

async function loadDash(){
  el("statHealth").textContent = "…";
  el("statStock").textContent = "…";
  el("statSold").textContent = "…";
  let t0 = performance.now();
  try {
    let h = await api("/api/health");
    setHealth(!!h.ok, Math.round(performance.now() - t0));
  } catch (e) {
    setHealth(false, 0, e.message);
  }
  loadStockStat();
  loadRevenue();
  loadManual();
  loadMaintenance();
  loadSold();
  loadLoginHistory();
  loadMusic();
  loadSellerRequests();
  loadSellerFee();
}

async function loadSold(){
  skel("soldOut", 3);
  let o = el("soldOut");
  try {
    let d = await api("/api/admin/shop/sold");
    el("statSold").textContent = fmt(d.count);
    soldCache = d.sold || [];
    soldCache.forEach(function(x){
      if (x.check_status) soldCheckMap[x.code] = x.check_status;
    });
    soldLoaded = true;
    renderSold();
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được danh sách đã bán: " + e.message));
  }
}

/* Ve bang don da ban tu soldCache: loc theo o tim kiem, sap xep theo
   sold_at (mac dinh moi nhat o tren — API tra cu nhat truoc nen phai
   sort lai o frontend; sold_at dang "YYYY-MM-DD HH:MM:SS" nen so sanh
   chuoi la dung thu tu thoi gian). Cot trang thai check lay tu
   soldCheckMap (tai bang nut "Tai trang thai check" hoac tung dong). */
function renderSold(){
  let o = el("soldOut");
  clr(o);
  if (!soldLoaded) return;
  if (!soldCache.length) {
    o.appendChild(emptyBox("Chưa có đơn nào bán qua web.", [
      ["path", { d: "M12 2 3 7v10l9 5 9-5V7l-9-5Z" }],
      ["path", { d: "M12 22V12" }]
    ]));
    return;
  }
  let q = el("soldSearch").value.trim().toLowerCase();
  let list = soldCache.filter(function(x){
    if (!q) return true;
    return String(x.code || "").toLowerCase().indexOf(q) !== -1 ||
      String(x.username || "").toLowerCase().indexOf(q) !== -1;
  });
  list = list.slice().sort(function(a, b){
    let sa = String(a.sold_at || ""), sb = String(b.sold_at || "");
    let c = sa < sb ? -1 : (sa > sb ? 1 : 0);
    return soldSortAsc ? c : -c;
  });
  if (q) {
    o.appendChild(ce("p", "note mb-3", "Hiển thị " + list.length + " / " + soldCache.length + " đơn khớp bộ lọc."));
  }
  if (!list.length) {
    o.appendChild(emptyBox("Không có đơn nào khớp bộ lọc.", [
      ["circle", { cx: "11", cy: "11", r: "7" }],
      ["path", { d: "m21 21-4.3-4.3" }]
    ]));
    return;
  }
  let r = list.map(function(x){
    let st = soldCheckMap[x.code];
    let chk = ce("button", "btn btn-secondary btn-sm", "Check");
    chk.type = "button";
    chk.addEventListener("click", function(){ gotoCheck(x.code, true); });
    return [
      { e: codeCell(x.code), c: "code" },
      { t: x.username || "—" },
      { t: x.price != null ? fmt(x.price) + "đ" : "—", c: "mono" },
      { t: fmtTime(x.sold_at), c: "mono" },
      { e: checkBadge(st) },
      { e: chk, c: "act" }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Mã acc" }, { t: "Người mua" }, { t: "Giá" }, { t: "Thời gian bán" }, { t: "Trạng thái check" }, { t: "" }],
    r
  ));
}

/* Tai trang thai check-ban cho toan bo don da ban: moi ma 1 request
   GET /api/check/progress (endpoint cong khai, khong co bulk) — chay
   toi da 3 request song song, cap nhat bang dan. 404 no_check =
   chua tung check; 404 not_found = khong co don. */
async function loadSoldCheckAll(){
  if (!soldCache.length) { toast("Chưa có đơn đã bán để tải trạng thái check."); return; }
  let b = el("soldCheckAllBtn");
  lock(b, true);
  let codes = soldCache.map(function(x){ return x.code; });
  let i = 0, done = 0;
  async function worker(){
    while (i < codes.length) {
      let code = codes[i++];
      try {
        let d = await api("/api/check/progress?code=" + encodeURIComponent(code));
        soldCheckMap[code] = d.status === "done" ? (d.result || "unknown") : "running";
      } catch (e) {
        soldCheckMap[code] = e.code === "no_check" ? "no_check" : (e.code === "not_found" ? "not_found" : "error");
      }
      done++;
      if (done % 5 === 0 || done === codes.length) renderSold();
    }
  }
  try {
    await Promise.all([worker(), worker(), worker()]);
    renderSold();
    toast("Đã tải trạng thái check cho " + fmt(codes.length) + " đơn.", true);
  } finally { lock(b, false); }
}

/* ---------- Doanh thu + Đơn thủ công ----------
   - GET /api/admin/shop/revenue: KPI, biểu đồ 6 tháng, đơn mới nhất.
   - GET/POST /api/admin/shop/manual-orders, PATCH .../<id> {status}.
   Trạng thái: pending (Chờ xử lý) -> paid (Đã trả) -> completed
   (Hoàn thành); hủy được từ pending/paid; hoàn tiền từ paid/completed. */

async function loadStockStat(){
  try {
    let d = await api("/api/admin/random-index?limit=1");
    el("statStock").textContent = fmt(d.total);
  } catch (e) { el("statStock").textContent = "—"; }
}

/* Dịch mã lỗi backend sang tiếng Việt rõ ràng; không có trong bảng thì
   dùng nguyên message backend trả về (api() đã lấy message || error). */
function manualErrText(e){
  let map = {
    account_not_found: "Không tìm thấy acc này trong kho. Kiểm tra lại mã acc.",
    not_found: "Không tìm thấy đơn/acc này.",
    order_not_found: "Không tìm thấy đơn thủ công này. Tải lại danh sách rồi thử lại.",
    account_sold: "Acc này đã bán rồi, không tạo đơn thủ công được.",
    already_sold: "Acc này đã bán rồi, không tạo đơn thủ công được.",
    account_held: "Acc này đang được giữ bởi một đơn khác.",
    already_held: "Acc này đang được giữ bởi một đơn khác.",
    invalid_transition: "Không chuyển được sang trạng thái này từ trạng thái hiện tại.",
    invalid_status: "Trạng thái không hợp lệ.",
    missing_fields: "Thiếu thông tin bắt buộc (mã acc, tên khách, liên hệ).",
    invalid_price: "Giá không hợp lệ (số nguyên >= 0, hoặc để trống để lấy giá kho)."
  };
  if (e && e.code && map[e.code]) return map[e.code];
  return (e && e.message) || "Có lỗi xảy ra, thử lại sau.";
}

function manualStatusBadge(st){
  if (st === "pending") return badge("Chờ xử lý", "warning");
  if (st === "paid") return badge("Đã trả", "info");
  if (st === "completed") return badge("Hoàn thành", "success");
  if (st === "cancelled") return badge("Đã hủy", "gray");
  if (st === "refunded") return badge("Hoàn tiền", "danger");
  if (st === "sold") return badge("Đã bán", "success");
  return badge(st || "—", "gray");
}
function sourceBadge(src){
  if (src === "manual") return badge("Thủ công", "violet");
  return badge("Web", "brand");
}

async function loadRevenue(){
  err("revErr", "");
  try {
    let d = await api("/api/admin/shop/revenue");
    let t = d.totals || {};
    el("revTotal").textContent = fmt(t.revenue_completed || 0) + "đ";
    el("revTotalNote").textContent = "Web " + fmt(t.web_revenue || 0) + "đ · Thủ công " + fmt(t.manual_revenue || 0) + "đ";
    let open = t.manual_open_count != null ? t.manual_open_count
      : (Number(t.manual_pending_count) || 0) + (Number(t.manual_paid_count) || 0);
    el("revOpen").textContent = fmt(open);
    el("revOpenNote").textContent = "Chờ xử lý " + fmt(t.manual_pending_count || 0) + " · Đã trả " + fmt(t.manual_paid_count || 0);
    el("revOrders").textContent = fmt(t.orders_completed || 0);
    el("revOrdersNote").textContent = "Web " + fmt(t.web_orders_completed || 0) + " · Thủ công " + fmt(t.manual_orders_completed || 0);
    el("revStock").textContent = fmt(t.stock_available || 0);
    el("revStockNote").textContent = "Đang giữ " + fmt(t.stock_held || 0) + " · Đã bán " + fmt(t.stock_sold || 0);
    revenueCache = {
      totals: t,
      months: Array.isArray(d.months) ? d.months : [],
      recent_orders: Array.isArray(d.recent_orders) ? d.recent_orders : [],
      stock_by_kind: (d.stock_by_kind && typeof d.stock_by_kind === "object") ? d.stock_by_kind : {},
      orders_by_day: Array.isArray(d.orders_by_day) ? d.orders_by_day : []
    };
    revenueLoaded = true;
    renderRevenueChart(revenueCache.months);
    renderOrdersChart(revenueCache.orders_by_day);
    renderStockChart(revenueCache.stock_by_kind);
    renderRecentOrders(revenueCache.recent_orders);
    return d;
  } catch (e) {
    err("revErr", "Không tải được doanh thu: " + manualErrText(e));
    return null;
  }
}

/* Biểu đồ cột 6 tháng dựng bằng SVG DOM (createElementNS + textContent),
   cột gradient violet -> cyan. Tháng doanh thu 0 vẫn vẽ cột stub 2px để
   đủ 6 cột; toàn bộ 0 thì không chia cho 0. */
function renderRevenueChart(months){
  let wrap = el("revChart");
  clr(wrap);
  let NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, text){
    let n = document.createElementNS(NS, tag);
    for (let k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }
  let W = 720, H = 300, base = 252, top = 36;
  let svg = svgEl("svg", { "class": "rev-chart", viewBox: "0 0 " + W + " " + H, role: "img" });
  let total = months.reduce(function(s, m){ return s + (Number(m.revenue) || 0); }, 0);
  svg.appendChild(svgEl("title", {}, "Biểu đồ doanh thu 6 tháng gần nhất"));
  svg.appendChild(svgEl("desc", {}, months.length
    ? "Tổng doanh thu 6 tháng: " + fmt(total) + "đ. " + months.map(function(m){
        return (m.label || m.month || "") + ": " + fmt(m.revenue || 0) + "đ, " + fmt(m.orders || 0) + " đơn";
      }).join(". ") + "."
    : "Chưa có dữ liệu doanh thu theo tháng."));
  let defs = svgEl("defs", {});
  let grad = svgEl("linearGradient", { id: "revGrad", x1: "0", y1: "0", x2: "0", y2: "1" });
  grad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#8B5CF6" }));
  grad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#22D3EE" }));
  defs.appendChild(grad);
  svg.appendChild(defs);
  svg.appendChild(svgEl("line", { "class": "rev-axis", x1: "12", y1: String(base), x2: String(W - 12), y2: String(base) }));
  let max = months.reduce(function(s, m){ return Math.max(s, Number(m.revenue) || 0); }, 0);
  let slot = months.length ? (W - 24) / months.length : W - 24;
  let bw = Math.min(72, slot * 0.58);
  months.forEach(function(m, i){
    let v = Number(m.revenue) || 0;
    let h = max > 0 ? Math.max(2, Math.round((base - top) * v / max)) : 2;
    let x = 12 + slot * i + (slot - bw) / 2;
    let cx = 12 + slot * i + slot / 2;
    let bar = svgEl("rect", {
      "class": "rev-bar", x: String(Math.round(x)), y: String(base - h),
      width: String(Math.round(bw)), height: String(h), rx: "6", fill: "url(#revGrad)"
    });
    bar.appendChild(svgEl("title", {}, (m.label || m.month || "") + ": " + fmt(v) + "đ · " + fmt(m.orders || 0) + " đơn"));
    svg.appendChild(bar);
    svg.appendChild(svgEl("text", {
      "class": "rev-val", x: String(Math.round(cx)), y: String(base - h - 8), "text-anchor": "middle"
    }, fmt(v) + "đ"));
    svg.appendChild(svgEl("text", {
      "class": "rev-month", x: String(Math.round(cx)), y: String(base + 24), "text-anchor": "middle"
    }, m.label || m.month || ""));
  });
  if (!months.length) {
    svg.appendChild(svgEl("text", {
      "class": "rev-month", x: String(W / 2), y: String(H / 2), "text-anchor": "middle"
    }, "Chưa có dữ liệu doanh thu."));
  }
  wrap.appendChild(svg);
}

function renderRecentOrders(list){
  let o = el("revRecent");
  clr(o);
  if (!list.length) {
    o.appendChild(emptyBox("Chưa có đơn nào gần đây.", [
      ["path", { d: "M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" }],
      ["path", { d: "M3 6h18" }]
    ]));
    return;
  }
  let r = list.map(function(x){
    return [
      { e: codeCell(x.code || "—"), c: "code" },
      { t: x.buyer || "—" },
      { t: x.price != null ? fmt(x.price) + "đ" : "—", c: "num mono" },
      { t: fmtTime(x.sold_at), c: "mono" },
      { e: sourceBadge(x.source) },
      { e: manualStatusBadge(x.status) }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Mã acc" }, { t: "Khách" }, { t: "Giá", c: "num" }, { t: "Thời gian" }, { t: "Nguồn" }, { t: "Trạng thái" }],
    r
  ));
}

async function loadManual(){
  let st = el("manualFilter").value;
  let o = el("manualOut");
  try {
    let d = await api("/api/admin/shop/manual-orders" + (st ? "?status=" + encodeURIComponent(st) : ""));
    if (!st) {
      manualCacheAll = Array.isArray(d.orders) ? d.orders : [];
      manualLoadedAll = true;
    }
    renderManual(Array.isArray(d.orders) ? d.orders : [], d.count);
  } catch (e) {
    clr(o);
    el("manualCount").textContent = "";
    o.appendChild(ce("p", "err", "Không tải được đơn thủ công: " + manualErrText(e)));
  }
}

/* Nút hành động theo trạng thái, đúng bảng chuyển trạng thái của backend. */
function manualActions(x){
  let defs = [];
  if (x.status === "pending") defs = [["paid", "Đã trả", "btn-primary"], ["cancelled", "Hủy", "btn-danger"]];
  else if (x.status === "paid") defs = [["completed", "Hoàn thành", "btn-primary"], ["cancelled", "Hủy", "btn-danger"], ["refunded", "Hoàn tiền", "btn-secondary"]];
  else if (x.status === "completed") defs = [["refunded", "Hoàn tiền", "btn-secondary"]];
  if (!defs.length) return ce("span", "note", "—");
  let w = ce("span", "man-actions");
  defs.forEach(function(z){
    let b = ce("button", "btn " + z[2] + " btn-sm", z[1]);
    b.type = "button";
    b.setAttribute("data-manual-action", z[0]);
    b.addEventListener("click", function(){ doManualTransition(x, z[0], b); });
    w.appendChild(b);
  });
  return w;
}

function renderManual(list, count){
  let o = el("manualOut");
  clr(o);
  el("manualCount").textContent = "Có " + fmt(count != null ? count : list.length) + " đơn thủ công" +
    (el("manualFilter").value ? " ở trạng thái này." : ".");
  if (!list.length) {
    o.appendChild(emptyBox("Chưa có đơn thủ công nào.", [
      ["rect", { x: "5", y: "4", width: "14", height: "17", rx: "2" }],
      ["path", { d: "M9 11h6M9 15h4" }]
    ]));
    return;
  }
  let r = list.map(function(x){
    let buyer = ce("span");
    buyer.appendChild(document.createTextNode(x.buyer_name || "—"));
    if (x.note) {
      buyer.appendChild(ce("br"));
      buyer.appendChild(ce("span", "note", x.note));
    }
    return [
      { e: codeCell(x.code || "—"), c: "code" },
      { e: buyer },
      { t: x.contact || "—" },
      { t: x.price != null ? fmt(x.price) + "đ" : "—", c: "num mono" },
      { e: manualStatusBadge(x.status) },
      { t: fmtTime(x.created_at), c: "mono" },
      { e: manualActions(x), c: "act" }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Mã acc" }, { t: "Khách" }, { t: "Liên hệ" }, { t: "Giá", c: "num" }, { t: "Trạng thái" }, { t: "Thời gian tạo" }, { t: "Hành động" }],
    r
  ));
}

/* Sau tạo đơn / đổi trạng thái: tải lại danh sách đơn thủ công, doanh thu,
   đơn đã bán và số kho để mọi con số khớp nhau. */
function refreshAfterManual(){
  loadManual();
  loadRevenue();
  loadSold();
  loadStockStat();
}

async function doManualCreate(ev){
  ev.preventDefault();
  let b = el("manualCreateBtn");
  let code = el("manualCode").value.trim().toUpperCase();
  let buyer = el("manualBuyer").value.trim();
  let contact = el("manualContact").value.trim();
  let rawPrice = el("manualPrice").value.trim();
  let note = el("manualNote").value.trim();
  err("manualErr", "");
  if (!code) { err("manualErr", "Nhập mã acc."); return; }
  if (!buyer) { err("manualErr", "Nhập tên khách."); return; }
  if (!contact) { err("manualErr", "Nhập liên hệ của khách (Telegram / Zalo / SĐT)."); return; }
  let body = { code: code, buyer_name: buyer, contact: contact, note: note };
  if (rawPrice !== "") {
    let n = Number(rawPrice);
    if (isNaN(n) || !Number.isInteger(n) || n < 0) {
      err("manualErr", "Giá phải là số nguyên >= 0, hoặc để trống để lấy giá kho.");
      return;
    }
    body.price = n;
  }
  lock(b, true);
  try {
    let d = await api("/api/admin/shop/manual-orders", { method: "POST", body: body });
    let o = (d && d.order) || {};
    manualLoadedAll = false;
    toast("Đã tạo đơn thủ công " + (o.code || code) + " cho " + (o.buyer_name || buyer) + ".", true);
    el("manualCode").value = "";
    el("manualBuyer").value = "";
    el("manualContact").value = "";
    el("manualPrice").value = "";
    el("manualNote").value = "";
    refreshAfterManual();
  } catch (e) {
    err("manualErr", manualErrText(e));
  } finally { lock(b, false); }
}

async function doManualTransition(x, status, btn){
  err("manualErr", "");
  lock(btn, true);
  try {
    let d = await api("/api/admin/shop/manual-orders/" + encodeURIComponent(x.id),
      { method: "PATCH", body: { status: status } });
    let o = (d && d.order) || {};
    manualLoadedAll = false;
    toast("Đơn " + (o.code || x.code) + " đã chuyển sang “" +
      manualStatusBadge(o.status || status).textContent + "”.", true);
    refreshAfterManual();
  } catch (e) {
    err("manualErr", manualErrText(e));
    lock(btn, false);
  }
}

/* ---------- Bảo trì shop ----------
   GET /api/maintenance (công khai) -> {ok, maintenance, message};
   POST /api/admin/maintenance {enabled} (JWT admin) -> cùng dạng. */
function renderMaintenance(on){
  el("maintenanceToggle").checked = !!on;
  let s = el("maintenanceStatus");
  s.textContent = on ? "ĐANG BẢO TRÌ" : "Đang mở bán";
  s.className = "badge " + (on ? "badge-danger" : "badge-success");
}
async function loadMaintenance(){
  try {
    let d = await api("/api/maintenance");
    renderMaintenance(!!(d && d.maintenance));
  } catch (e) {
    let s = el("maintenanceStatus");
    s.textContent = "Không rõ trạng thái bảo trì";
    s.className = "badge badge-warning";
  }
}
async function doMaintenanceToggle(){
  let t = el("maintenanceToggle");
  let want = t.checked;
  t.disabled = true;
  try {
    let d = await api("/api/admin/maintenance", { method: "POST", body: { enabled: want } });
    renderMaintenance(!!(d && d.maintenance));
    toast(d && d.maintenance
      ? "Đã BẬT bảo trì — khách tạm không mua được trên web."
      : "Đã TẮT bảo trì — shop mở bán lại.", true);
  } catch (e) {
    t.checked = !want;
    err("revErr", "Không đổi được chế độ bảo trì: " + manualErrText(e));
    toast("Không đổi được chế độ bảo trì: " + manualErrText(e), false);
  } finally { t.disabled = false; }
}

/* ---------- Lịch sử đăng nhập ---------- */

async function loadLoginHistory(){
  skel("loginHistOut", 3);
  let o = el("loginHistOut");
  let u = el("loginHistUser").value.trim();
  try {
    let q = "/api/admin/login-history?limit=100" + (u ? "&username=" + encodeURIComponent(u) : "");
    let d = await api(q);
    histCache = d.items || [];
    histLoaded = true;
    renderLoginHistory();
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được lịch sử đăng nhập: " + e.message));
  }
}

/* Ve bang lich su dang nhap tu histCache, loc them theo ket qua
   (tat ca / thanh cong / that bai) o client, khong goi API moi. */
function renderLoginHistory(){
  let o = el("loginHistOut");
  clr(o);
  if (!histLoaded) return;
  let u = el("loginHistUser").value.trim();
  let list = histCache.filter(function(x){
    if (histFilter === "ok") return !!x.success;
    if (histFilter === "fail") return !x.success;
    return true;
  });
  if (!list.length) {
    o.appendChild(emptyBox(u ? "Không có lần đăng nhập nào của \u201C" + u + "\u201D." : "Chưa có lần đăng nhập nào được ghi lại.", [
      ["path", { d: "M12 2 3 7v10l9 5 9-5V7l-9-5Z" }],
      ["path", { d: "M12 22V12" }]
    ]));
    return;
  }
  let r = list.map(function(x){
    return [
      { t: x.username, c: "code" },
      { t: fmtTime(x.created_at), c: "mono" },
      { t: x.ip || "—", c: "mono" },
      { t: x.device || "—" },
      { e: badge(x.success ? "Thành công" : "Thất bại", x.success ? "success" : "danger") }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Tài khoản" }, { t: "Thời gian" }, { t: "IP" }, { t: "Thiết bị" }, { t: "Kết quả" }],
    r
  ));
}

function setHistFilter(f){
  histFilter = f;
  [["all", "histFilterAll"], ["ok", "histFilterOk"], ["fail", "histFilterFail"]].forEach(function(z){
    let b = el(z[1]);
    b.classList.toggle("active", z[0] === f);
    b.setAttribute("aria-pressed", z[0] === f ? "true" : "false");
  });
  renderLoginHistory();
}

async function doSearch(){
  expandSection("sec-stock");
  let b = el("searchBtn");
  let q = el("q").value.trim();
  let o = el("searchOut");
  if (!q) {
    clr(o);
    o.appendChild(ce("p", "err", "Nhập từ khóa để tìm (mã acc, tên tướng hoặc skin)."));
    return;
  }
  lock(b, true);
  skel("searchOut", 4);
  try {
    let d = await api("/api/admin/random-search?q=" + encodeURIComponent(q) + "&limit=20");
    clr(o);
    if (!d.results || d.results.length === 0) {
      let e = emptyBox("Không tìm thấy acc nào khớp “" + q + "”.", [
        ["circle", { cx: "11", cy: "11", r: "7" }],
        ["path", { d: "m21 21-4.3-4.3" }]
      ]);
      let x = ce("button", "btn btn-secondary", "Xóa tìm kiếm");
      x.type = "button";
      x.addEventListener("click", function(){ el("q").value = ""; clr(el("searchOut")); });
      e.appendChild(x);
      o.appendChild(e);
      return;
    }
    let n = ce("p", "note mb-3");
    n.appendChild(document.createTextNode("Tìm thấy "));
    n.appendChild(ce("b", "mono", fmt(d.total)));
    n.appendChild(document.createTextNode(" acc (hiển thị " + d.results.length + ")."));
    o.appendChild(n);
    let r = d.results.map(function(v){
      let s = ce("button", "btn btn-secondary btn-sm", "Sửa");
      s.type = "button";
      s.addEventListener("click", function(){ fillEdit(v.code, v.price); });
      let g = ce("button", "btn btn-danger btn-sm", "Xóa");
      g.type = "button";
      g.addEventListener("click", function(){ delStock(v.code, g); });
      let a = ce("span");
      a.appendChild(s);
      a.appendChild(document.createTextNode(" "));
      a.appendChild(g);
      return [
        { t: v.code, c: "code" },
        { t: fmt(v.price), c: "num" },
        { t: v.kind || v.category || "" },
        { t: v.rank || "" },
        { e: a, c: "act" }
      ];
    });
    o.appendChild(tbl(
      [{ t: "Mã acc" }, { t: "Giá (đ)", c: "num" }, { t: "Loại" }, { t: "Rank" }, { t: "" }],
      r
    ));
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Tìm kiếm lỗi: " + e.message));
  } finally { lock(b, false); }
}

function fillEdit(c, p){
  el("editCode").value = c;
  el("editPrice").value = p;
  el("editCode").focus();
  el("editPrice").select();
}

async function doEdit(){
  let b = el("editBtn");
  let c = el("editCode").value.trim();
  let p = el("editPrice").value.trim();
  err("editErr", "");
  if (!c) { err("editErr", "Nhập mã acc."); return; }
  if (p === "" || isNaN(Number(p)) || Math.trunc(Number(p)) < 0) { err("editErr", "Nhập giá mới hợp lệ (>= 0)."); return; }
  let n = Math.trunc(Number(p));
  lock(b, true);
  try {
    let d = await api("/api/admin/shop/stock/" + encodeURIComponent(c) + "/update", { method: "POST", body: { price: n } });
    let o = el("editOut");
    clr(o);
    o.appendChild(tbl(null, kv([
      ["Mã acc", d.code, "code"],
      ["Giá cũ", fmt(d.old_price) + "đ", "num"],
      ["Giá mới", fmt(d.price) + "đ", "num"]
    ])));
    toast("Đã đổi giá " + d.code + " thành " + fmt(d.price) + "đ.", true);
    if (el("q").value.trim()) doSearch();
  } catch (e) {
    err("editErr", e.status === 404 ? "Không tìm thấy acc này trong kho." : e.status === 409 ? "Acc này đã bán, không sửa được." : ("Lỗi: " + e.message));
  } finally { lock(b, false); }
}

async function delStock(c, btn){
  if (!confirm("Xóa acc " + c + " khỏi kho? Hành động này không hoàn tác được. Acc đã bán thì không xóa được.")) return;
  btn.disabled = true;
  try {
    await api("/api/admin/shop/stock/" + encodeURIComponent(c) + "/delete", { method: "POST", body: {} });
    toast("Đã xóa " + c + " khỏi kho.", true);
    if (el("q").value.trim()) doSearch();
    loadDash();
  } catch (e) {
    toast(e.status === 404 ? "Không tìm thấy acc " + c + "." : e.status === 409 ? "Acc " + c + " đã bán, không xóa được." : ("Xóa lỗi: " + e.message), false);
    btn.disabled = false;
  }
}

async function doBal(kind){
  let u = el("balUser").value.trim();
  let a = el("balAmt").value.trim();
  err("balErr", "");
  if (!u) { err("balErr", "Nhập tên tài khoản web."); return; }
  if (a === "" || isNaN(Number(a))) { err("balErr", "Nhập số tiền hợp lệ."); return; }
  let n = Math.trunc(Number(a));
  if (kind === "set" && !confirm("Đặt lại số dư của " + u + " thành " + fmt(n) + "đ? Hành động này ghi đè số dư hiện tại.")) return;
  let b = kind === "set" ? el("setBalBtn") : el("addBalBtn");
  lock(b, true);
  try {
    let d = await api("/api/admin/balance/" + kind, { method: "POST", body: { username: u, amount: n } });
    let o = el("balOut");
    clr(o);
    o.appendChild(tbl(null, kv([
      ["Tài khoản", d.username, "code"],
      ["Số dư cũ", fmt(d.old_balance) + "đ", "num"],
      ["Số dư mới", fmt(d.balance) + "đ", "num"]
    ])));
    toast("Đã " + (kind === "set" ? "đặt lại" : "cộng/trừ") + " số dư cho " + d.username + ": " + fmt(d.balance) + "đ.", true);
    loadUsers(true);
  } catch (e) {
    err("balErr", e.status === 404 ? "Không tìm thấy tài khoản web này." : ("Lỗi: " + e.message));
  } finally { lock(b, false); }
}

async function doCheck(){
  let u = el("balUser").value.trim();
  err("balErr", "");
  if (!u) { err("balErr", "Nhập tên tài khoản web."); return; }
  let b = el("checkBalBtn");
  lock(b, true);
  try {
    let d = await api("/api/admin/users/" + encodeURIComponent(u));
    let o = el("balOut");
    clr(o);
    o.appendChild(tbl(null, kv([
      ["Tài khoản", d.user.username, "code"],
      ["Vai trò", d.user.role, ""],
      ["Số dư", fmt(d.user.balance) + "đ", "num"],
      ["Số hóa đơn", fmt(d.invoice_count), "num"]
    ])));
  } catch (e) {
    err("balErr", e.status === 404 ? "Không tìm thấy tài khoản web này." : ("Lỗi: " + e.message));
  } finally { lock(b, false); }
}

async function doChangePassword(){
  let b = el("pwBtn");
  let u = el("pwUser").value.trim();
  let p = el("pwNew").value;
  let f = el("pwConfirm").value;
  err("pwErr", "");
  if (!u) { err("pwErr", "Nhập tên tài khoản web."); return; }
  if (!p) { err("pwErr", "Nhập mật khẩu mới."); return; }
  if (p.length < 6 || p.length > 64) { err("pwErr", "Mật khẩu mới phải từ 6–64 ký tự."); return; }
  if (f !== p) { err("pwErr", "Mật khẩu nhập lại không khớp."); return; }
  if (!confirm("Đổi mật khẩu của " + u + "? Mọi phiên đăng nhập cũ của tài khoản này sẽ bị vô hiệu.")) return;
  lock(b, true);
  try {
    let d = await api("/api/admin/users/" + encodeURIComponent(u) + "/password", { method: "POST", body: { new_password: p } });
    el("pwNew").value = "";
    el("pwConfirm").value = "";
    let o = el("pwOut");
    clr(o);
    o.appendChild(tbl(null, kv([
      ["Tài khoản", d.username || u, "code"]
    ])));
    toast("Đã đổi mật khẩu cho " + (d.username || u) + ".", true);
    if (el("usersOut").children.length) loadUsers(true);
  } catch (e) {
    err("pwErr", e.status === 404 ? "Không tìm thấy tài khoản web này." : e.status === 400 ? e.message : ("Lỗi: " + e.message));
  } finally { lock(b, false); }
}

async function loadUsers(quiet){
  skel("usersOut", 4);
  let o = el("usersOut");
  err("usersErr", "");
  try {
    let d = await api("/api/admin/users");
    usersCache = d.users || [];
    usersLoaded = true;
    renderUsers();
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được danh sách: " + e.message));
  }
}

/* Ve lai bang user tu usersCache theo roleFilter (loc client-side, khong
   goi API). Goi sau loadUsers, sau doi chip loc, hoac khi can ve lai. */
function renderUsers(){
  let o = el("usersOut");
  clr(o);
  if (!usersLoaded) {
    o.appendChild(ce("p", "note", "Bấm “Tải danh sách” để xem tài khoản web."));
    return;
  }
  let uq = el("usersSearch").value.trim().toLowerCase();
  let list = usersCache.filter(function(v){
    if (roleFilter !== "all" && v.role !== roleFilter) return false;
    if (uq && String(v.username || "").toLowerCase().indexOf(uq) === -1) return false;
    return true;
  });
  if (!list.length) {
    o.appendChild(emptyBox(roleFilter === "all" ? "Chưa có tài khoản web nào." : "Không có tài khoản nào có vai trò “" + roleFilter + "”.", [
      ["path", { d: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" }],
      ["circle", { cx: "9", cy: "7", r: "4" }],
      ["path", { d: "M23 21v-2a4 4 0 0 0-3-3.87" }],
      ["path", { d: "M16 3.13a4 4 0 0 1 0 7.75" }]
    ]));
    return;
  }
  let r = list.map(function(v){
    let s = ce("button", "btn btn-secondary btn-sm", "Sửa");
    s.type = "button";
    s.addEventListener("click", function(){ startUserEdit(v, s); });
    return [
      { e: codeCell(v.username), c: "code" },
      { e: roleBadge(v.role) },
      { t: fmt(v.balance), c: "num" },
      { t: v.telegram_id || "", c: "mono" },
      { t: fmtTime(v.created_at), c: "mono" },
      { e: s, c: "act" }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Tài khoản" }, { t: "Vai trò" }, { t: "Số dư (đ)", c: "num" }, { t: "Telegram" }, { t: "Ngày tạo" }, { t: "" }],
    r
  ));
}

/* Doi chip loc role: chi doi trang thai chip + ve lai tu cache, khong
   goi API moi. */
function setRoleFilter(r){
  roleFilter = r;
  [["all", "roleFilterAll"], ["user", "roleFilterUser"], ["admin", "roleFilterAdmin"], ["seller", "roleFilterSeller"]].forEach(function(z){
    let b = el(z[1]);
    b.classList.toggle("active", z[0] === r);
    b.setAttribute("aria-pressed", z[0] === r ? "true" : "false");
  });
  renderUsers();
}

/* Sua 1 user ngay trong bang: o So du thanh input so, o Vai tro thanh
   select user/admin, nut Sua thanh Luu + Huy. Luu chi goi API cho
   truong nao doi (update-balance action "set" cho so du,
   /users/<username>/role cho vai tro); khong doi gi thi thoat. */
function startUserEdit(v, btn){
  let tr = btn.closest("tr");
  if (!tr) return;
  err("usersErr", "");
  let tds = tr.querySelectorAll("td");
  let balIn = ce("input", "input mono");
  balIn.type = "number";
  balIn.min = "0";
  balIn.step = "1";
  balIn.value = String(v.balance);
  balIn.setAttribute("aria-label", "Số dư mới của " + v.username);
  clr(tds[2]);
  tds[2].appendChild(balIn);
  let roleSel = ce("select", "input");
  roleSel.setAttribute("aria-label", "Vai trò mới của " + v.username);
  ["user", "admin", "seller"].forEach(function(r){
    let o = ce("option", "", r);
    o.value = r;
    if (r === v.role) o.selected = true;
    roleSel.appendChild(o);
  });
  clr(tds[1]);
  tds[1].appendChild(roleSel);
  /* Khoa tu ha cap: dong cua chinh admin dang dang nhap thi khoa select
     vai tro (chi sua duoc so du); lop 2 o saveUserEdit chan POST doi role. */
  if (U && v.username === U.username) {
    roleSel.disabled = true;
    tds[1].appendChild(document.createTextNode(" "));
    tds[1].appendChild(ce("span", "note", "Không thể đổi vai trò của chính mình."));
    err("usersErr", "Không thể đổi vai trò của chính mình.");
  }
  let save = ce("button", "btn btn-primary btn-sm", "Lưu");
  save.type = "button";
  let cancel = ce("button", "btn btn-secondary btn-sm", "Hủy");
  cancel.type = "button";
  clr(tds[5]);
  tds[5].appendChild(save);
  tds[5].appendChild(document.createTextNode(" "));
  tds[5].appendChild(cancel);
  save.addEventListener("click", function(){ saveUserEdit(v, balIn, roleSel, save); });
  cancel.addEventListener("click", function(){ loadUsers(true); });
}

async function saveUserEdit(v, balIn, roleSel, btn){
  err("usersErr", "");
  let raw = String(balIn.value).trim();
  let n = Number(raw);
  if (raw === "" || isNaN(n) || !Number.isInteger(n) || n < 0) {
    err("usersErr", "Nhập số dư hợp lệ (số nguyên >= 0).");
    return;
  }
  let newRole = roleSel.value;
  /* Lop 2 chong tu ha cap: khong cho POST doi role cua chinh minh
     (ke ca khi select bi bat lai bang devtools); tra ve truoc moi fetch. */
  if (U && v.username === U.username && newRole !== v.role) {
    err("usersErr", "Không thể đổi vai trò của chính mình.");
    return;
  }
  if (n === v.balance && newRole === v.role) { loadUsers(true); return; }
  lock(btn, true);
  try {
    if (n !== v.balance) {
      await api("/api/admin/update-balance", { method: "POST", body: { username: v.username, action: "set", amount: n } });
    }
    if (newRole !== v.role) {
      await api("/api/admin/users/" + encodeURIComponent(v.username) + "/role", { method: "POST", body: { role: newRole } });
    }
    toast("Đã cập nhật " + v.username + ".", true);
    loadUsers(true);
  } catch (e) {
    err("usersErr", e.status === 404 ? "Không tìm thấy tài khoản web này." : ("Lỗi: " + e.message));
    lock(btn, false);
  }
}

/* ---------- Thêm tài khoản (bulk-add) ---------- */

function parseChatLines(x){
  let a = [], g = [];
  String(x == null ? "" : x).split(/\r\n|\r|\n/).forEach(function(s, i){
    let t = s.trim();
    if (!t || t.charAt(0) === "#") return;
    let p = t.split("|").map(function(v){ return v.trim(); });
    let u = p[0] || "", w = p[1] || "";
    if (!u || !w) { g.push({ index: i, code: null, reason: "Dòng " + (i + 1) + ": thiếu username hoặc password." }); return; }
    let r = { username: u, password: w, price: 0, kind: "random" };
    if (p[2] != null && p[2] !== "") {
      let n = Number(p[2]);
      if (!Number.isInteger(n) || n < 0) { g.push({ index: i, code: null, reason: "Dòng " + (i + 1) + ": giá phải là số nguyên không âm." }); return; }
      r.price = n;
    }
    if (p[3] != null && p[3] !== "") {
      let k = p[3].toLowerCase();
      if (k !== "random" && k !== "info" && k !== "white") { g.push({ index: i, code: null, reason: "Dòng " + (i + 1) + ": kind phải là random, info hoặc white." }); return; }
      r.kind = k;
    }
    if (p[4] != null && p[4] !== "") r.rank = p[4];
    a.push(r);
  });
  return { accounts: a, errors: g };
}

function parseJsonText(x){
  let d;
  try { d = JSON.parse(x); }
  catch (e) { return { accounts: [], errors: [{ index: -1, code: null, reason: "JSON không hợp lệ: " + e.message }] }; }
  if (!Array.isArray(d)) return { accounts: [], errors: [{ index: -1, code: null, reason: "JSON phải là một mảng các account." }] };
  let a = [], g = [];
  d.forEach(function(v, i){
    if (!v || typeof v !== "object" || Array.isArray(v)) { g.push({ index: i, code: null, reason: "Mục " + (i + 1) + ": không phải object account." }); return; }
    let u = typeof v.username === "string" ? v.username.trim() : "";
    let w = typeof v.password === "string" ? v.password.trim() : "";
    let c = v.code != null && v.code !== "" ? String(v.code).trim() : null;
    if (!u || !w) { g.push({ index: i, code: c, reason: "Mục " + (i + 1) + ": thiếu username hoặc password." }); return; }
    let r = { username: u, password: w, price: 0, kind: "random" };
    if (c) r.code = c;
    if (v.price != null && v.price !== "") {
      let n = Number(v.price);
      if (!Number.isInteger(n) || n < 0) { g.push({ index: i, code: c, reason: "Mục " + (i + 1) + ": price phải là số nguyên không âm." }); return; }
      r.price = n;
    }
    if (v.kind != null && v.kind !== "") {
      let k = String(v.kind).trim().toLowerCase();
      if (k !== "random" && k !== "info" && k !== "white") { g.push({ index: i, code: c, reason: "Mục " + (i + 1) + ": kind phải là random, info hoặc white." }); return; }
      r.kind = k;
    }
    if (v.rank != null && v.rank !== "") r.rank = String(v.rank);
    if (v.rare_skins != null && v.rare_skins !== "") r.rare_skins = String(v.rare_skins);
    if (v.description != null && v.description !== "") r.description = String(v.description);
    a.push(r);
  });
  return { accounts: a, errors: g };
}

function setBulkTab(m){
  [["chat", "bulkTabChat", "bulkChatPane"], ["json", "bulkTabJson", "bulkJsonPane"], ["txt", "bulkTabTxt", "bulkTxtPane"]].forEach(function(z){
    el(z[1]).classList.toggle("active", z[0] === m);
    el(z[1]).setAttribute("aria-selected", z[0] === m ? "true" : "false");
    el(z[2]).classList.toggle("hidden", z[0] !== m);
  });
}

/* f = File da chon (tu hop chon file hoac keo-tha); t = textarea dich. */
async function loadBulkFile(f, t){
  if (!f) return;
  let x = "";
  try {
    if (typeof f.text === "function") x = await f.text();
    else x = await new Promise(function(res, rej){
      let r = new FileReader();
      r.onload = function(){ res(r.result); };
      r.onerror = function(){ rej(r.error || new Error("Không đọc được file.")); };
      r.readAsText(f);
    });
  } catch (e) { err("bulkErr", "Không đọc được file: " + e.message); return; }
  t.value = x;
  toast("Đã load file " + f.name + ".", true);
}

/* Keo-tha file bulk-add (JSON/TXT): tha file vao vung drop-zone thi load
   vao textarea; bam vao vung thi mo hop chon file (nhu cu). */
function wireBulkDrop(z, i, t, ext){
  let d = el(z);
  if (!d) return;
  ["dragenter", "dragover"].forEach(function(ev){
    d.addEventListener(ev, function(e){ e.preventDefault(); d.classList.add("drag-over"); });
  });
  ["dragleave", "drop"].forEach(function(ev){
    d.addEventListener(ev, function(e){ e.preventDefault(); d.classList.remove("drag-over"); });
  });
  d.addEventListener("drop", function(e){
    let f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    if (f.name.toLowerCase().slice(-ext.length) !== ext) { err("bulkErr", "Chỉ nhận file " + ext + "."); return; }
    loadBulkFile(f, el(t));
  });
  d.addEventListener("click", function(){ el(i).click(); });
  d.addEventListener("keydown", function(e){
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el(i).click(); }
  });
}
wireBulkDrop("bulkJsonDrop", "bulkJsonFile", "bulkJson", ".json");
wireBulkDrop("bulkTxtDrop", "bulkTxtFile", "bulkTxt", ".txt");

async function doBulkAdd(a, g, b){
  err("bulkErr", "");
  let o = el("bulkOut");
  if (!a.length) { err("bulkErr", "Không có acc hợp lệ để gửi. Kiểm tra lại định dạng mỗi dòng."); return; }
  lock(b, true);
  try {
    let d = await api("/api/admin/shop/stock/bulk-add", { method: "POST", body: { accounts: a } });
    clr(o);
    let s = ce("p", "note mb-3");
    s.appendChild(document.createTextNode("Đã thêm "));
    s.appendChild(ce("b", "mono", fmt(d.added || 0)));
    s.appendChild(document.createTextNode(" • Bỏ qua "));
    s.appendChild(ce("b", "mono", fmt(d.skipped || 0)));
    let y = (d.errors || []).concat(g || []);
    s.appendChild(document.createTextNode(" • Lỗi "));
    s.appendChild(ce("b", "mono", fmt(y.length)));
    s.appendChild(document.createTextNode("."));
    o.appendChild(s);
    if (Array.isArray(d.codes) && d.codes.length) {
      let c = ce("p", "note");
      c.textContent = "Mã đã thêm: " + d.codes.slice(0, 20).join(", ") + (d.codes.length > 20 ? " … (+" + (d.codes.length - 20) + " mã)" : "");
      o.appendChild(c);
    }
    if (y.length) {
      let r = y.map(function(v){
        return [{ t: v.code || "—", c: "code" }, { t: v.reason || "" }];
      });
      o.appendChild(tbl([{ t: "Mã" }, { t: "Lý do" }], r));
    }
    toast("Đã thêm " + fmt(d.added || 0) + " acc vào kho.", true);
    loadDash();
  } catch (e) {
    err("bulkErr", "Lỗi: " + e.message);
  } finally { lock(b, false); }
}

function sendBulkChat(){
  let r = parseChatLines(el("bulkChat").value);
  doBulkAdd(r.accounts, r.errors, el("bulkChatBtn"));
}
function sendBulkJson(){
  let r = parseJsonText(el("bulkJson").value);
  doBulkAdd(r.accounts, r.errors, el("bulkJsonBtn"));
}
function sendBulkTxt(){
  let r = parseChatLines(el("bulkTxt").value);
  doBulkAdd(r.accounts, r.errors, el("bulkTxtBtn"));
}

/* ---------- Nhạc ---------- */

function fmtSize(n){
  n = Number(n);
  if (!isFinite(n) || n < 0) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}

/* Dinh dang giay thanh m:ss (thoi luong bai nhac). */
function fmtDur(s){
  if (s == null || isNaN(s) || !isFinite(s)) return "";
  s = Math.round(s);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

/* Nghe thu: 1 <audio> dung chung cho ca danh sach + nut cua tung bai. */
let previewAudio = null;
let previewFile = "";
let previewBtns = {};
function getPreviewAudio(){
  if (!previewAudio) {
    previewAudio = new Audio();
    previewAudio.preload = "metadata";
    previewAudio.volume = Number((el("previewVol") && el("previewVol").value) || 80) / 100;
    previewAudio.addEventListener("ended", function(){ previewFile = ""; refreshPreviewBtns(); });
  }
  return previewAudio;
}
function refreshPreviewBtns(){
  Object.keys(previewBtns).forEach(function(k){
    let b = previewBtns[k];
    /* Bai dang la ban nghe thu (dang phat hoac sap phat) thi hien Dung;
       con lai hien Nghe thu. Khong phu thuoc vao audio.paused de nut
       doi ngay khi bam, khong cho play() resolve xong. */
    b.textContent = (k === previewFile) ? "⏸ Dừng" : "▶ Nghe thử";
  });
}
async function togglePreview(f){
  let a = getPreviewAudio();
  if (previewFile === f && !a.paused) { a.pause(); previewFile = ""; refreshPreviewBtns(); return; }
  a.pause();
  a.src = A + "/api/music/" + encodeURIComponent(f);
  previewFile = f;
  refreshPreviewBtns();
  try { await a.play(); } catch (e) { previewFile = ""; refreshPreviewBtns(); err("musicErr", "Không phát được file nhạc này."); return; }
  refreshPreviewBtns();
}

/* Lay dung luong (HEAD -> Content-Length) + thoi luong (audio metadata)
   cho 1 bai, cap nhat truc tiep vao span da cho. Chay nen, khong chan
   danh sach hien. */
async function fillMusicMeta(v, durSp, sizeSp){
  if (v.size != null) { sizeSp.textContent = fmtSize(v.size); }
  else {
    try {
      let r = await fetch(A + "/api/music/" + encodeURIComponent(v.filename), { method: "HEAD" });
      let n = r.headers.get("Content-Length");
      if (n) sizeSp.textContent = fmtSize(Number(n));
    } catch (e) { /* giu nguyen "…" */ }
  }
  try {
    let au = new Audio();
    au.preload = "metadata";
    au.src = A + "/api/music/" + encodeURIComponent(v.filename);
    await new Promise(function(res){
      let done = false;
      function fin(){ if (!done) { done = true; res(); } }
      au.addEventListener("loadedmetadata", fin);
      au.addEventListener("error", fin);
      setTimeout(fin, 10000);
    });
    if (au.duration && isFinite(au.duration)) durSp.textContent = fmtDur(au.duration);
    au.removeAttribute("src");
    au.load();
  } catch (e) { /* giu nguyen "…" */ }
}

/* Chuẩn hoá danh sách nhạc trả về: backend trả {ok, songs:[...]} (mỗi
   mục {filename, url, title}); các dạng khác tracks/music/items/files/
   data vẫn được chấp nhận để tương thích. Mỗi mục có thể là chuỗi tên
   file hoặc object có filename/file/url + title/name + size.
   Trả về [{filename, name, size}]. */
function normMusic(d){
  let a = (d && (d.songs || d.tracks || d.music || d.items || d.files || d.data)) || [];
  if (!Array.isArray(a)) return [];
  let o = [];
  a.forEach(function(v){
    if (typeof v === "string") { o.push({ filename: v, name: v, size: null }); return; }
    if (!v || typeof v !== "object") return;
    let k = v.filename || v.file || (v.url ? String(v.url).split("/").pop() : "") || v.title || v.name || "";
    if (!k) return;
    o.push({ filename: String(k), name: v.title ? String(v.title) : (v.name ? String(v.name) : String(k)), size: v.size != null ? Number(v.size) : null });
  });
  return o;
}

async function loadMusic(){
  /* Tai lai danh sach: dung nhac dang nghe thu (neu co) de nut khoi lac. */
  if (previewAudio && !previewAudio.paused) { previewAudio.pause(); }
  previewFile = "";
  previewBtns = {};
  skel("musicOut", 3);
  let o = el("musicOut");
  try {
    let d = await api("/api/music/list");
    let a = normMusic(d);
    clr(o);
    if (!a.length) {
      o.appendChild(emptyBox("Chưa có bài nhạc nào.", [
        ["path", { d: "M9 18V5l12-2v13" }],
        ["circle", { cx: "6", cy: "18", r: "3" }],
        ["circle", { cx: "18", cy: "16", r: "3" }]
      ]));
      return;
    }
    let n = ce("p", "note mb-3");
    n.textContent = "Có " + a.length + " bài nhạc.";
    o.appendChild(n);
    let r = a.map(function(v){
      let durSp = ce("span", "", "…");
      let sizeSp = ce("span", "", v.size != null ? fmtSize(v.size) : "…");
      let p = ce("button", "btn btn-secondary btn-sm", "▶ Nghe thử");
      p.type = "button";
      previewBtns[v.filename] = p;
      p.addEventListener("click", function(){ togglePreview(v.filename); });
      let g = ce("button", "btn btn-danger btn-sm", "Xóa");
      g.type = "button";
      g.addEventListener("click", function(){ delMusic(v.filename, g); });
      fillMusicMeta(v, durSp, sizeSp);
      return [
        { t: v.name, c: "mono" },
        { e: durSp, c: "num" },
        { e: sizeSp, c: "num" },
        { e: p, c: "act" },
        { e: g, c: "act" }
      ];
    });
    o.appendChild(tbl(
      [{ t: "Tên bài" }, { t: "Thời lượng", c: "num" }, { t: "Dung lượng", c: "num" }, { t: "Nghe thử" }, { t: "" }],
      r
    ));
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được danh sách nhạc: " + e.message));
  }
}

/* f co the la file keo-tha (drop) hoac undefined = lay tu input file. */
async function doMusicUpload(f){
  let b = el("musicUploadBtn");
  let i = el("musicFile");
  f = f || (i.files && i.files[0]);
  err("musicErr", "");
  if (!f) { err("musicErr", "Chọn 1 file nhạc để tải lên."); return; }
  let n = f.name || "";
  let x = n.split(".").pop().toLowerCase();
  if (["mp3", "wav", "ogg", "m4a"].indexOf(x) === -1) { err("musicErr", "Chỉ nhận file .mp3, .wav, .ogg, .m4a."); return; }
  if (f.size > 20 * 1024 * 1024) { err("musicErr", "File quá lớn (tối đa 20 MB)."); return; }
  lock(b, true);
  try {
    let d = await apiUpload("/api/admin/music/upload", f);
    toast("Đã tải lên " + (d.filename || n) + ".", true);
    i.value = "";
    loadMusic();
  } catch (e) {
    err("musicErr", "Tải lên lỗi: " + e.message);
  } finally { lock(b, false); }
}

async function delMusic(f, btn){
  if (!confirm("Xóa bài nhạc \"" + f + "\"? Hành động này không hoàn tác được.")) return;
  btn.disabled = true;
  try {
    await api("/api/admin/music/" + encodeURIComponent(f), { method: "DELETE" });
    toast("Đã xóa " + f + ".", true);
    loadMusic();
  } catch (e) {
    toast("Xóa lỗi: " + e.message, false);
    btn.disabled = false;
  }
}

/* ---------- Duyệt gian hàng ---------- */

/* Chuan hoa list request: backend tra {requests:[...]} (hoac mang tran);
   cac dang khac tra ve []. */
function normSellerRequests(d){
  let a = (d && (d.requests || d.data)) || (Array.isArray(d) ? d : []);
  if (!Array.isArray(a)) return [];
  return a.filter(function(v){ return v && typeof v === "object"; });
}
function sellerStatusText(s){
  if (s === "approved") return "Đã duyệt";
  if (s === "rejected") return "Đã từ chối";
  return "Chờ duyệt";
}

async function loadSellerRequests(){
  skel("sellerReqOut", 3);
  let o = el("sellerReqOut");
  err("sellerReqErr", "");
  try {
    let d = await api("/api/seller/requests");
    let a = normSellerRequests(d);
    clr(o);
    if (!a.length) {
      o.appendChild(emptyBox("Chưa có yêu cầu mở gian hàng nào.", [
        ["path", { d: "M12 2 3 7v10l9 5 9-5V7l-9-5Z" }],
        ["path", { d: "M12 22V12" }]
      ]));
      return;
    }
    let r = a.map(function(v){
      let act;
      if (v.status === "pending" || !v.status) {
        let ok = ce("button", "btn btn-primary btn-sm", "Duyệt");
        ok.type = "button";
        ok.addEventListener("click", function(){ decideSellerRequest(v.id, "approve", ok); });
        let no = ce("button", "btn btn-danger btn-sm", "Từ chối");
        no.type = "button";
        no.addEventListener("click", function(){ decideSellerRequest(v.id, "reject", no); });
        act = ce("span");
        act.appendChild(ok);
        act.appendChild(document.createTextNode(" "));
        act.appendChild(no);
      } else {
        act = ce("span", "note", "Đã xử lý");
      }
      return [
        { t: v.username, c: "code" },
        { t: v.shop_name || "" },
        { t: fmtTime(v.created_at), c: "mono" },
        { e: badge(sellerStatusText(v.status), v.status === "approved" ? "success" : (v.status === "rejected" ? "danger" : "warning")) },
        { e: act, c: "act" }
      ];
    });
    o.appendChild(tbl(
      [{ t: "Tài khoản" }, { t: "Tên gian hàng" }, { t: "Ngày gửi" }, { t: "Trạng thái" }, { t: "" }],
      r
    ));
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được danh sách yêu cầu: " + e.message));
  }
}

async function decideSellerRequest(id, action, btn){
  let verb = action === "approve" ? "Duyệt" : "Từ chối";
  if (!confirm(verb + " yêu cầu mở gian hàng này?")) return;
  err("sellerReqErr", "");
  btn.disabled = true;
  try {
    await api("/api/admin/seller/requests/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: {} });
    toast(action === "approve" ? "Đã duyệt gian hàng." : "Đã từ chối yêu cầu mở gian hàng.", true);
    loadSellerRequests();
  } catch (e) {
    err("sellerReqErr", e.status === 404 ? "Không tìm thấy yêu cầu này." : e.status === 409 ? "Yêu cầu này đã được xử lý rồi." : ("Lỗi: " + e.message));
    btn.disabled = false;
  }
}

/* ---------- Phí gian hàng ---------- */

function feeLabel(t, v){
  if (t === "fixed") return fmt(v) + "đ mỗi acc";
  return String(v) + "% giá bán";
}

async function loadSellerFee(){
  let o = el("feeOut");
  err("feeErr", "");
  try {
    let d = await api("/api/seller/fee");
    let t = d.fee_type || (d.settings && d.settings.fee_type) || "percent";
    let v = d.fee_value != null ? d.fee_value : (d.settings && d.settings.fee_value);
    clr(o);
    if (v == null || (t !== "percent" && t !== "fixed")) {
      o.appendChild(ce("p", "err", "Không đọc được phí hiện tại."));
      return;
    }
    o.appendChild(tbl(null, kv([
      ["Loại phí", t === "percent" ? "Theo % giá bán" : "Cố định mỗi acc", ""],
      ["Giá trị", feeLabel(t, v), "num"]
    ])));
    el("feeType").value = t;
    el("feeValue").value = String(v);
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được phí hiện tại: " + e.message));
  }
}

async function saveSellerFee(){
  let b = el("feeSaveBtn");
  let t = el("feeType").value;
  let raw = String(el("feeValue").value).trim();
  err("feeErr", "");
  if (t !== "percent" && t !== "fixed") { err("feeErr", "Chọn loại phí hợp lệ (percent hoặc fixed)."); return; }
  let v = Number(raw);
  if (raw === "" || isNaN(v) || !isFinite(v)) { err("feeErr", "Nhập giá trị phí hợp lệ."); return; }
  /* Backend chỉ nhận int: số thập phân (vd 10.5) sẽ bị backend trả 400,
     nên chặn ngay ở frontend — báo lỗi ở feeErr, không gọi fetch. */
  if (!Number.isInteger(v)) { err("feeErr", "Phí phải là số nguyên (không nhập số thập phân)."); return; }
  if (t === "percent" && (v < 0 || v > 100)) { err("feeErr", "Phí percent phải từ 0–100."); return; }
  if (t === "fixed" && v < 0) { err("feeErr", "Phí cố định phải >= 0."); return; }
  lock(b, true);
  try {
    await api("/api/admin/settings/seller-fee", { method: "POST", body: { fee_type: t, fee_value: v } });
    toast("Đã lưu phí gian hàng: " + feeLabel(t, v) + ".", true);
    loadSellerFee();
  } catch (e) {
    err("feeErr", "Lỗi: " + e.message);
  } finally { lock(b, false); }
}


/* ---------- Check acc (check ban) ----------
   Backend co 2 endpoint:
   - GET /api/check/progress?code= (cong khai): doc tien do/ket qua
     check gan nhat cua bat ky ma acc nao; 404 no_check = chua tung
     check, 404 not_found = khong co don/check nao cho ma nay.
   - POST /api/admin/shop/stock/<code>/check-ban (JWT admin): chay
     check moi cho BAT KY acc nao trong kho (con ban hay da ban),
     toi da 5 lan/gio. Acc con trong kho ma bi ban se bi khoa khoi
     kho; acc da ban chi xem ket qua, khong hoan tien. */

function checkStepText(step){
  if (step === "connect_proxy") return "Kết nối proxy";
  if (step === "login") return "Đăng nhập Garena";
  if (step === "check_ban") return "Kiểm tra ban";
  if (step === "skins") return "Đọc thông tin acc";
  if (step === "done") return "Hoàn tất";
  return step || "Đang kiểm tra";
}

function showCheckProgress(percent, msg){
  el("checkProgressWrap").classList.remove("hidden");
  el("checkProgressBar").style.width = Math.max(0, Math.min(100, Number(percent) || 0)) + "%";
  el("checkProgressMsg").textContent = msg || "Đang kiểm tra…";
}
function hideCheckProgress(){
  el("checkProgressWrap").classList.add("hidden");
  el("checkProgressBar").style.width = "0%";
}

/* Hien ket qua check: ma acc + badge trang thai + ghi chu. */
function renderCheckResult(code, st, note){
  let o = el("checkOut");
  clr(o);
  let w = ce("div", "check-result");
  w.appendChild(ce("span", "check-code", code));
  w.appendChild(checkBadge(st));
  if (note) w.appendChild(ce("span", "note", note));
  o.appendChild(w);
  soldCheckMap[code] = st;
  if (soldLoaded) renderSold();
}

/* Doc tien do 1 lan; tra du lieu hoac throw loi co .status. */
async function fetchCheckProgress(code){
  return api("/api/check/progress?code=" + encodeURIComponent(code));
}

/* Poll tien do moi 1 giay toi khi done/error hoac het 180 lan.
   Dung khi check dang chay (tu nut Kiem tra ngay hoac xem ket qua
   ma job van dang chay). */
function pollCheck(code){
  if (checkPollTimer) { clearInterval(checkPollTimer); checkPollTimer = null; }
  let tries = 0;
  let tick = async function(){
    tries++;
    try {
      let d = await fetchCheckProgress(code);
      if (d.status === "done") {
        clearInterval(checkPollTimer); checkPollTimer = null;
        hideCheckProgress();
        renderCheckResult(code, d.result || "unknown",
          d.result === "banned" ? "Acc đã bị ban. Check tay không hoàn tiền; chỉ acc info tự check khi mua mới hoàn tiền."
          : d.result === "clean" ? "Acc an toàn, không bị ban."
          : "Không xác định được trạng thái ban, thử check lại sau.");
        return;
      }
      if (d.status === "error") {
        clearInterval(checkPollTimer); checkPollTimer = null;
        hideCheckProgress();
        renderCheckResult(code, "error", d.message || "Check lỗi, thử lại sau.");
        return;
      }
      showCheckProgress(d.percent, checkStepText(d.step) + (d.message ? " — " + d.message : "") + " (" + (d.percent || 0) + "%)");
    } catch (e) {
      if (e.status === 404) {
        clearInterval(checkPollTimer); checkPollTimer = null;
        hideCheckProgress();
        renderCheckResult(code, "no_check", "Acc này chưa từng được check.");
        return;
      }
      /* Loi mang tam thoi: tiep tuc poll toi gioi han. */
    }
    if (tries >= 180) {
      clearInterval(checkPollTimer); checkPollTimer = null;
      hideCheckProgress();
      err("checkErr", "Check quá lâu chưa có kết quả. Bấm “Xem kết quả” để đọc lại sau.");
    }
  };
  showCheckProgress(5, "Đang kiểm tra…");
  tick();
  checkPollTimer = setInterval(tick, 1000);
}

function readCheckCode(){
  let c = el("checkCode").value.trim().toUpperCase();
  err("checkErr", "");
  if (!c) { err("checkErr", "Nhập mã acc cần check (ví dụ LQ1222)."); return ""; }
  return c;
}

/* Xem ket qua check gan nhat (khong chay check moi). */
async function doCheckView(){
  let code = readCheckCode();
  if (!code) return;
  let b = el("checkViewBtn");
  lock(b, true);
  try {
    let d = await fetchCheckProgress(code);
    if (d.status === "done") {
      hideCheckProgress();
      renderCheckResult(code, d.result || "unknown",
        d.result === "banned" ? "Acc đã bị ban."
        : d.result === "clean" ? "Acc an toàn, không bị ban."
        : "Lần check gần nhất không xác định được trạng thái ban.");
    } else if (d.status === "error") {
      hideCheckProgress();
      renderCheckResult(code, "error", d.message || "Lần check gần nhất bị lỗi.");
    } else {
      clr(el("checkOut"));
      pollCheck(code);
    }
  } catch (e) {
    hideCheckProgress();
    if (e.status === 404) {
      /* Phan biet no_check / not_found qua ma loi backend tra ve. */
      if (e.code === "no_check") {
        renderCheckResult(code, "no_check", "Acc này chưa từng được check. Bấm “Kiểm tra ngay” để check.");
      } else {
        renderCheckResult(code, "not_found", "Chưa có kết quả check nào cho mã này. Bấm “Kiểm tra ngay” để check acc trong kho hoặc đã bán.");
      }
    } else {
      err("checkErr", "Không đọc được kết quả check: " + e.message);
    }
  } finally { lock(b, false); }
}

/* Chay check moi qua endpoint admin: bat ky acc nao trong kho.
   Loi 404 = ma khong ton tai trong kho — bao ro, khong gia lap. */
async function doCheckRun(){
  let code = readCheckCode();
  if (!code) return;
  let b = el("checkRunBtn");
  lock(b, true);
  try {
    await api("/api/admin/shop/stock/" + encodeURIComponent(code) + "/check-ban", { method: "POST", body: {} });
    clr(el("checkOut"));
    toast("Đang check acc " + code + "…");
    pollCheck(code);
  } catch (e) {
    hideCheckProgress();
    if (e.status === 404) {
      err("checkErr", "Không tìm thấy acc " + code + " trong kho. Kiểm tra lại mã acc.");
    } else if (e.status === 409 && e.code === "check_in_progress") {
      clr(el("checkOut"));
      toast("Acc " + code + " đang được check, đang theo dõi tiến độ…");
      pollCheck(code);
    } else if (e.status === 409) {
      err("checkErr", "Acc này đang ở trạng thái không check được (" + (e.code || "409") + ").");
    } else if (e.status === 429) {
      err("checkErr", "Đã chạm giới hạn check 5 lần/giờ. Thử lại sau.");
    } else if (e.status === 503) {
      err("checkErr", "Tính năng check đang tắt ở backend (thiếu cấu hình checker).");
    } else {
      err("checkErr", "Không chạy được check: " + e.message);
    }
  } finally { lock(b, false); }
}

/* Check theo khoang ma: POST /api/admin/shop/check-range chay batch
   o backend (tuan tu, toi da 100 acc), poll progress moi 2 giay,
   nut Dung goi cancel (dung sau acc dang check). */
function renderRange(d){
  let o = el("rangeOut");
  clr(o);
  let c = d.counts || {};
  let head = "Đã check " + fmt(d.done || 0) + "/" + fmt(d.total || 0) +
    " acc — Không ban: " + fmt(c.clean || 0) +
    " · Bị ban: " + fmt(c.banned || 0) +
    " · Chưa xác định: " + fmt(c.unknown || 0) +
    " · Lỗi: " + fmt(c.error || 0);
  if (d.skipped && d.skipped.length) {
    head += " · Bỏ qua " + fmt(d.skipped.length) + " mã không có trong kho";
  }
  if (d.cancelled && !d.running) head += " · Đã dừng theo yêu cầu";
  o.appendChild(ce("p", "note mb-3", head));
  if (d.results && d.results.length) {
    let r = d.results.map(function(x){
      return [{ e: codeCell(x.code), c: "code" }, { e: checkBadge(x.result) }];
    });
    o.appendChild(tbl([{ t: "Mã acc" }, { t: "Kết quả" }], r));
    d.results.forEach(function(x){ soldCheckMap[x.code] = x.result; });
    if (soldLoaded) renderSold();
  }
  let pct = d.total ? Math.round(100 * (d.done || 0) / d.total) : 100;
  el("rangeProgressWrap").classList.remove("hidden");
  el("rangeProgressBar").style.width = pct + "%";
  el("rangeProgressMsg").textContent = d.running
    ? "Đang check " + (d.current || "…") + " (" + fmt(d.done || 0) + "/" + fmt(d.total || 0) + ")…"
    : "Hoàn tất (" + pct + "%).";
  el("rangeStopBtn").classList.toggle("hidden", !d.running);
  lock(el("rangeStartBtn"), !!d.running);
}
function pollRange(){
  if (rangePollTimer) { clearInterval(rangePollTimer); rangePollTimer = null; }
  let tick = async function(){
    try {
      let d = await api("/api/admin/shop/check-range/progress");
      renderRange(d);
      if (!d.running) {
        clearInterval(rangePollTimer); rangePollTimer = null;
        toast("Check khoảng xong: " + fmt(d.done || 0) + "/" + fmt(d.total || 0) + " acc.", true);
      }
    } catch (e) { /* loi mang tam thoi: poll tiep */ }
  };
  tick();
  rangePollTimer = setInterval(tick, 2000);
}
async function doRangeStart(){
  let f = el("rangeFrom").value.trim().toUpperCase();
  let t = el("rangeTo").value.trim().toUpperCase();
  err("rangeErr", "");
  if (!f || !t) { err("rangeErr", "Nhập cả mã bắt đầu và mã kết thúc (ví dụ LQ0001 đến LQ0100)."); return; }
  let b = el("rangeStartBtn");
  lock(b, true);
  try {
    let d = await api("/api/admin/shop/check-range",
      { method: "POST", body: { from_code: f, to_code: t } });
    toast("Đang check " + fmt(d.total) + " acc từ " + d.from_code + " đến " + d.to_code + "…");
    pollRange();
  } catch (e) {
    lock(b, false);
    if (e.status === 400 && e.code === "range_too_large") {
      err("rangeErr", "Khoảng quá lớn: mỗi lần check tối đa 100 acc. Thu hẹp khoảng lại.");
    } else if (e.status === 400) {
      err("rangeErr", "Khoảng mã không hợp lệ. Nhập dạng LQ0001 đến LQ0100, mã đầu nhỏ hơn mã cuối.");
    } else if (e.status === 409) {
      err("rangeErr", "Đang có một lượt check khoảng chạy. Đang theo dõi tiến độ…");
      pollRange();
    } else if (e.status === 503) {
      err("rangeErr", "Tính năng check đang tắt ở backend (thiếu cấu hình checker).");
    } else {
      err("rangeErr", "Không chạy được check khoảng: " + e.message);
    }
  }
}
async function doRangeStop(){
  try {
    await api("/api/admin/shop/check-range/cancel", { method: "POST", body: {} });
    toast("Đã yêu cầu dừng — acc đang check xong sẽ dừng.");
  } catch (e) {
    err("rangeErr", "Không dừng được: " + e.message);
  }
}

/* Tu bang don da ban bam Check: dien ma, cuon toi muc Check acc,
   va xem ket qua ngay. */
function gotoCheck(code, view){
  el("checkCode").value = code;
  let sec = el("sec-check");
  if (sec && sec.scrollIntoView) {
    try { sec.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) { sec.scrollIntoView(); }
  }
  if (view) doCheckView();
}

/* ---------- UX bo sung: thu gon muc, xuat CSV, chart phu, tim chuc nang ----------
   - Thu gon: muc dai co nut chevron o header, trang thai chi trong RAM.
     Nhac mac dinh thu gon; dieu huong sidebar/tim kiem tu mo lai.
   - CSV: dung Blob tai xuong o client, BOM UTF-8 de Excel doc tieng Viet,
     moi truong boc dau nhay kep, nhay kep trong noi dung nhan doi, CRLF.
   - Chart phu lay tu cung response revenue: orders_by_day (14 ngay) va
     stock_by_kind (random/info/white); thieu du lieu thi ve trang thai 0.
   - Tim chuc nang: chi muc ten tieng Viet + alias, so khop khong dau
     (NFD bo dau, d co gach thanh d thuong); ma acc LQxxxx van vao kho. */

let revenueCache = null;
let revenueLoaded = false;
let manualCacheAll = [];
let manualLoadedAll = false;

const COLLAPSIBLE_SECTIONS = [
  { id: "sec-manual", name: "Đơn thủ công" },
  { id: "sec-stock", name: "Kết quả tìm kho acc", bodyId: "searchOut" },
  { id: "sec-sold", name: "Đơn đã bán" },
  { id: "sec-loginhist", name: "Lịch sử đăng nhập" },
  { id: "sec-users", name: "Người dùng" },
  { id: "sec-music", name: "Nhạc", collapsed: true }
];
let collapseState = {};

function collapseBodyId(id){
  let def = COLLAPSIBLE_SECTIONS.find(function(z){ return z.id === id; });
  return def ? (def.bodyId || (id + "-body")) : null;
}
function setSectionCollapsed(id, collapsed){
  let def = COLLAPSIBLE_SECTIONS.find(function(z){ return z.id === id; });
  if (!def) return;
  collapseState[id] = !!collapsed;
  let body = el(collapseBodyId(id));
  if (body) body.classList.toggle("hidden", !!collapsed);
  let btn = document.querySelector('[data-collapse-for="' + id + '"]');
  if (btn) {
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    btn.setAttribute("aria-label", (collapsed ? "Mở rộng " : "Thu gọn ") + def.name);
    btn.title = (collapsed ? "Mở rộng " : "Thu gọn ") + def.name;
  }
}
function expandSection(id){
  if (Object.prototype.hasOwnProperty.call(collapseState, id)) {
    setSectionCollapsed(id, false);
  }
}
function initCollapsible(){
  COLLAPSIBLE_SECTIONS.forEach(function(def){
    let sec = el(def.id);
    if (!sec) return;
    let head = sec.querySelector(".card-head");
    if (!head) return;
    if (!def.bodyId) {
      let body = ce("div", "collapse-body");
      body.id = def.id + "-body";
      while (head.nextSibling) body.appendChild(head.nextSibling);
      sec.appendChild(body);
    }
    let btn = ce("button", "collapse-btn");
    btn.type = "button";
    btn.setAttribute("data-collapse-for", def.id);
    btn.setAttribute("aria-controls", collapseBodyId(def.id));
    btn.appendChild(ic([["path", { d: "m6 9 6 6 6-6" }]]));
    btn.addEventListener("click", function(){
      setSectionCollapsed(def.id, !collapseState[def.id]);
    });
    let tools = head.querySelector(".card-tools");
    (tools || head).appendChild(btn);
    setSectionCollapsed(def.id, !!def.collapsed);
  });
  /* Bam link neo toi 1 muc (sidebar, truy cap nhanh) thi mo muc do ra. */
  document.querySelectorAll('a[href^="#sec-"], a[href="#dashTop"]').forEach(function(a){
    a.addEventListener("click", function(){
      expandSection(String(a.getAttribute("href") || "").slice(1));
    });
  });
}

/* ----- CSV ----- */
function csvField(v){
  return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
}
function buildCsv(headers, rows){
  let lines = [headers].concat(rows || []).map(function(r){
    return r.map(csvField).join(",");
  });
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
function csvFilename(type){
  let d = new Date();
  function p(n){ return (n < 10 ? "0" : "") + n; }
  return "anhdev-" + type + "-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + ".csv";
}
function downloadCsv(filename, text){
  let blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  let url = URL.createObjectURL(blob);
  let a = ce("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (typeof URL.revokeObjectURL === "function") {
    setTimeout(function(){ URL.revokeObjectURL(url); }, 4000);
  }
}

async function ensureSoldData(){
  if (soldLoaded) return soldCache;
  let d = await api("/api/admin/shop/sold");
  el("statSold").textContent = fmt(d.count);
  soldCache = d.sold || [];
  soldCache.forEach(function(x){
    if (x.check_status) soldCheckMap[x.code] = x.check_status;
  });
  soldLoaded = true;
  renderSold();
  return soldCache;
}
async function ensureUsersData(){
  if (usersLoaded) return usersCache;
  let d = await api("/api/admin/users");
  usersCache = d.users || [];
  usersLoaded = true;
  renderUsers();
  return usersCache;
}
async function ensureRevenueData(){
  if (revenueLoaded && revenueCache) return revenueCache;
  let d = await loadRevenue();
  if (!d || !revenueCache) throw new Error("Không tải được dữ liệu doanh thu.");
  return revenueCache;
}
async function ensureManualData(){
  if (manualLoadedAll) return manualCacheAll;
  let d = await api("/api/admin/shop/manual-orders");
  manualCacheAll = Array.isArray(d.orders) ? d.orders : [];
  manualLoadedAll = true;
  return manualCacheAll;
}

const CSV_EXPORTS = {
  sold: {
    file: "don-da-ban", label: "đơn đã bán",
    headers: ["Mã acc", "Người mua", "Giá (đ)", "Thời gian bán", "Trạng thái check"],
    rows: async function(){
      let list = await ensureSoldData();
      return list.map(function(x){
        return [x.code || "", x.username || "", x.price != null ? x.price : "",
          fmtTime(x.sold_at), checkBadge(soldCheckMap[x.code] || x.check_status).textContent];
      });
    }
  },
  revenue: {
    file: "doanh-thu", label: "doanh thu theo tháng",
    headers: ["Tháng", "Mã tháng", "Doanh thu web (đ)", "Doanh thu thủ công (đ)", "Tổng doanh thu (đ)", "Số đơn"],
    rows: async function(){
      let d = await ensureRevenueData();
      return (d.months || []).map(function(m){
        return [m.label || m.month || "", m.month || "", m.web_revenue || 0,
          m.manual_revenue || 0, m.revenue || 0, m.orders || 0];
      });
    }
  },
  users: {
    file: "nguoi-dung", label: "người dùng",
    headers: ["Tài khoản", "Vai trò", "Số dư (đ)", "Telegram", "Ngày tạo"],
    rows: async function(){
      let list = await ensureUsersData();
      return list.map(function(v){
        return [v.username || "", v.role || "", v.balance != null ? v.balance : "",
          v.telegram_id || "", fmtTime(v.created_at)];
      });
    }
  },
  stock: {
    file: "kho-acc", label: "tổng hợp kho",
    headers: ["Hạng mục", "Số lượng"],
    rows: async function(){
      let d = await ensureRevenueData();
      let k = d.stock_by_kind || {};
      let t = d.totals || {};
      return [
        ["Acc random còn bán", k.random || 0],
        ["Acc info còn bán", k.info || 0],
        ["Acc white còn bán", k.white || 0],
        ["Tổng kho còn bán", t.stock_available || 0],
        ["Đang giữ", t.stock_held || 0],
        ["Đã bán", t.stock_sold || 0]
      ];
    }
  },
  manual: {
    file: "don-thu-cong", label: "đơn thủ công",
    headers: ["Mã acc", "Khách", "Liên hệ", "Giá (đ)", "Trạng thái", "Ghi chú", "Thời gian tạo", "Hoàn thành lúc"],
    rows: async function(){
      let list = await ensureManualData();
      return list.map(function(x){
        return [x.code || "", x.buyer_name || "", x.contact || "",
          x.price != null ? x.price : "", manualStatusBadge(x.status).textContent,
          x.note || "", fmtTime(x.created_at), fmtTime(x.completed_at)];
      });
    }
  }
};

async function doExportCsv(kind, btn){
  let def = CSV_EXPORTS[kind];
  if (!def) return;
  lock(btn, true);
  try {
    let rows = await def.rows();
    downloadCsv(csvFilename(def.file), buildCsv(def.headers, rows));
    toast("Đã xuất CSV " + def.label + " (" + fmt(rows.length) + " dòng).", true);
  } catch (e) {
    toast("Không xuất được CSV " + def.label + ": " + manualErrText(e), false);
  } finally { lock(btn, false); }
}
function wireExportButtons(){
  document.querySelectorAll("[data-export]").forEach(function(b){
    b.addEventListener("click", function(){ doExportCsv(b.getAttribute("data-export"), b); });
  });
}

/* ----- Chart phu (SVG DOM, neon violet/cyan) ----- */
function svgNode(tag, attrs, text){
  let n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (let k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}
function dayLabel(x){
  if (x.label) return x.label;
  let m = String(x.date || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? (m[3] + "/" + m[2]) : String(x.date || "");
}
function renderOrdersChart(list){
  let wrap = el("revOrdersChart");
  if (!wrap) return;
  clr(wrap);
  list = Array.isArray(list) ? list : [];
  let W = 720, H = 280, base = 232, top = 34;
  let svg = svgNode("svg", { "class": "rev-chart", viewBox: "0 0 " + W + " " + H, role: "img" });
  let totalOrders = list.reduce(function(s, x){ return s + (Number(x.orders) || 0); }, 0);
  let totalRev = list.reduce(function(s, x){ return s + (Number(x.revenue) || 0); }, 0);
  svg.appendChild(svgNode("title", {}, "Biểu đồ đơn theo ngày, 14 ngày gần nhất"));
  svg.appendChild(svgNode("desc", {}, list.length
    ? "Tổng " + fmt(totalOrders) + " đơn, doanh thu " + fmt(totalRev) + "đ trong " + list.length + " ngày. " +
      list.map(function(x){
        return dayLabel(x) + ": " + fmt(x.orders || 0) + " đơn, " + fmt(x.revenue || 0) + "đ";
      }).join(". ") + "."
    : "Chưa có dữ liệu đơn theo ngày."));
  let defs = svgNode("defs", {});
  let grad = svgNode("linearGradient", { id: "revGradDay", x1: "0", y1: "0", x2: "0", y2: "1" });
  grad.appendChild(svgNode("stop", { offset: "0%", "stop-color": "#22D3EE" }));
  grad.appendChild(svgNode("stop", { offset: "100%", "stop-color": "#8B5CF6" }));
  defs.appendChild(grad);
  svg.appendChild(defs);
  svg.appendChild(svgNode("line", { "class": "rev-axis", x1: "12", y1: String(base), x2: String(W - 12), y2: String(base) }));
  let max = list.reduce(function(s, x){ return Math.max(s, Number(x.orders) || 0); }, 0);
  let slot = list.length ? (W - 24) / list.length : W - 24;
  let bw = Math.min(34, slot * 0.62);
  list.forEach(function(x, i){
    let v = Number(x.orders) || 0;
    let h = max > 0 ? Math.max(2, Math.round((base - top) * v / max)) : 2;
    let bx = 12 + slot * i + (slot - bw) / 2;
    let cx = 12 + slot * i + slot / 2;
    let bar = svgNode("rect", {
      "class": "rev-bar rev-day-bar", x: String(Math.round(bx)), y: String(base - h),
      width: String(Math.round(bw)), height: String(h), rx: "5", fill: "url(#revGradDay)"
    });
    bar.appendChild(svgNode("title", {}, dayLabel(x) + ": " + fmt(v) + " đơn · " + fmt(x.revenue || 0) + "đ"));
    svg.appendChild(bar);
    svg.appendChild(svgNode("text", {
      "class": "rev-val", x: String(Math.round(cx)), y: String(base - h - 7), "text-anchor": "middle"
    }, fmt(v)));
    svg.appendChild(svgNode("text", {
      "class": "rev-month", x: String(Math.round(cx)), y: String(base + 22), "text-anchor": "middle"
    }, dayLabel(x)));
  });
  if (!list.length) {
    svg.appendChild(svgNode("text", {
      "class": "rev-month", x: String(W / 2), y: String(H / 2), "text-anchor": "middle"
    }, "Chưa có dữ liệu đơn theo ngày."));
  }
  wrap.appendChild(svg);
}
function renderStockChart(byKind){
  let wrap = el("revStockChart");
  if (!wrap) return;
  clr(wrap);
  byKind = byKind || {};
  let kinds = [
    ["random", "Random", "#8B5CF6"],
    ["info", "Info", "#22D3EE"],
    ["white", "White", "#D946EF"]
  ].map(function(z){
    return { key: z[0], name: z[1], color: z[2], n: Math.max(0, Number(byKind[z[0]]) || 0) };
  });
  let total = kinds.reduce(function(s, z){ return s + z.n; }, 0);
  let svg = svgNode("svg", { "class": "rev-donut", viewBox: "0 0 200 200", role: "img" });
  svg.appendChild(svgNode("title", {}, "Biểu đồ kho theo loại acc"));
  svg.appendChild(svgNode("desc", {}, total
    ? "Tổng " + fmt(total) + " acc còn bán: " + kinds.map(function(z){
        return z.name + " " + fmt(z.n);
      }).join(", ") + "."
    : "Chưa có acc nào trong kho."));
  let R = 70, C = 2 * Math.PI * R;
  svg.appendChild(svgNode("circle", {
    cx: "100", cy: "100", r: String(R), fill: "none",
    stroke: "#94A3B8", "stroke-opacity": "0.25", "stroke-width": "26"
  }));
  let offset = 0;
  kinds.forEach(function(z){
    if (!z.n || !total) return;
    let seg = C * z.n / total;
    svg.appendChild(svgNode("circle", {
      "class": "donut-seg", "data-kind": z.key,
      cx: "100", cy: "100", r: String(R), fill: "none",
      stroke: z.color, "stroke-width": "26",
      "stroke-dasharray": seg.toFixed(2) + " " + (C - seg).toFixed(2),
      "stroke-dashoffset": (C * 0.25 - offset).toFixed(2)
    }));
    offset += seg;
  });
  svg.appendChild(svgNode("text", {
    "class": "donut-total", x: "100", y: "100", "text-anchor": "middle"
  }, fmt(total)));
  svg.appendChild(svgNode("text", {
    "class": "donut-sub", x: "100", y: "120", "text-anchor": "middle"
  }, "acc còn bán"));
  wrap.appendChild(svg);
  let legend = ce("div", "rev-legend");
  kinds.forEach(function(z){
    let item = ce("div", "rev-legend-item");
    let dot = ce("span", "rev-legend-dot");
    dot.style.backgroundColor = z.color;
    item.appendChild(dot);
    item.appendChild(ce("span", "", z.name));
    let pct = total ? Math.round(1000 * z.n / total) / 10 : 0;
    item.appendChild(ce("b", "", fmt(z.n) + " · " + String(pct).replace(".", ",") + "%"));
    legend.appendChild(item);
  });
  wrap.appendChild(legend);
  if (!total) wrap.appendChild(ce("p", "note", "Chưa có acc nào trong kho."));
}

/* ----- Tim chuc nang (khong dau) + ma acc ----- */
const ADMIN_SECTIONS = [
  { id: "dashTop", name: "Tổng quan", aliases: ["tong quan", "dashboard", "trang chu", "overview"] },
  { id: "sec-revenue", name: "Doanh thu", aliases: ["doanh thu", "bao cao", "thong ke", "revenue", "bieu do", "xuat csv", "csv"] },
  { id: "sec-stock", name: "Kho acc", aliases: ["kho acc", "tim acc", "kho", "tim kiem acc", "stock", "random"] },
  { id: "sec-bulk", name: "Thêm acc", aliases: ["them acc", "them tai khoan", "nhap acc", "bulk", "them"] },
  { id: "sec-sold", name: "Đơn đã bán", aliases: ["don da ban", "da ban", "sold"] },
  { id: "sec-manual", name: "Đơn thủ công", aliases: ["don thu cong", "thu cong", "manual"] },
  { id: "sec-check", name: "Check acc", aliases: ["check acc", "kiem tra ban", "check ban", "ban"] },
  { id: "sec-loginhist", name: "Lịch sử đăng nhập", aliases: ["lich su dang nhap", "dang nhap", "login history"] },
  { id: "sec-users", name: "Người dùng", aliases: ["nguoi dung", "tai khoan web", "so du", "users", "doi mat khau"] },
  { id: "sec-seller", name: "Seller / gian hàng", aliases: ["seller", "gian hang", "duyet gian hang", "duyet seller"] },
  { id: "sec-fee", name: "Phí gian hàng", aliases: ["phi gian hang", "phi seller", "phi"] },
  { id: "sec-music", name: "Nhạc", aliases: ["nhac", "music", "bai hat"] },
  { id: "sec-revenue", name: "Bảo trì", aliases: ["bao tri", "maintenance", "dong shop", "mo ban"] }
];
function normalizeSearchText(s){
  return String(s == null ? "" : s).toLowerCase().replace(/đ/g, "d")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ").trim();
}
function searchAdminSections(q){
  let nq = normalizeSearchText(q);
  if (!nq) return [];
  let tokens = nq.split(" ");
  let scored = [];
  ADMIN_SECTIONS.forEach(function(sec, idx){
    let names = [sec.name].concat(sec.aliases).map(normalizeSearchText);
    let joined = names.join(" ");
    let score = 0;
    names.forEach(function(n){
      if (n === nq) score = Math.max(score, 100);
      else if (n.indexOf(nq) === 0) score = Math.max(score, 80);
      else if (n.indexOf(nq) !== -1) score = Math.max(score, 60);
    });
    if (!score && tokens.every(function(t){ return joined.indexOf(t) !== -1; })) score = 40;
    if (score) scored.push({ sec: sec, score: score, idx: idx });
  });
  scored.sort(function(a, b){ return (b.score - a.score) || (a.idx - b.idx); });
  return scored.map(function(z){ return z.sec; });
}
function isAccountCode(q){
  return /^lq\d+$/i.test(String(q || "").trim());
}

let gsItems = [];
let gsActive = -1;
let highlightTimer = null;
function closeSearchResults(){
  let box = el("globalSearchResults");
  if (box) { clr(box); box.classList.add("hidden"); }
  el("globalSearch").setAttribute("aria-expanded", "false");
  gsItems = [];
  gsActive = -1;
}
function scrollToSection(id){
  expandSection(id);
  let sec = el(id);
  if (!sec) return;
  if (typeof sec.scrollIntoView === "function") {
    try { sec.scrollIntoView({ behavior: "smooth", block: "start" }); }
    catch (e) { sec.scrollIntoView(); }
  }
  document.querySelectorAll(".sec-highlight").forEach(function(n){
    n.classList.remove("sec-highlight");
  });
  sec.classList.add("sec-highlight");
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = setTimeout(function(){ sec.classList.remove("sec-highlight"); }, 1800);
}
function routeStockSearch(q){
  closeSearchResults();
  el("q").value = q;
  scrollToSection("sec-stock");
  if (T) doSearch();
}
function chooseSearchItem(item, q){
  if (!item) return;
  if (item.type === "stock") { routeStockSearch(q); return; }
  closeSearchResults();
  scrollToSection(item.id);
}
function setGsActive(i){
  gsActive = i;
  let box = el("globalSearchResults");
  Array.from(box.querySelectorAll(".gs-item")).forEach(function(b, j){
    b.classList.toggle("gs-active", j === i);
  });
}
function renderSearchResults(){
  let q = el("globalSearch").value.trim();
  let box = el("globalSearchResults");
  clr(box);
  gsItems = [];
  gsActive = -1;
  if (!q) { box.classList.add("hidden"); el("globalSearch").setAttribute("aria-expanded", "false"); return; }
  box.classList.remove("hidden");
  el("globalSearch").setAttribute("aria-expanded", "true");
  function addItem(item, label, hint, extraClass){
    let b = ce("button", "gs-item" + (extraClass ? " " + extraClass : ""));
    b.type = "button";
    b.setAttribute("role", "option");
    b.appendChild(ce("span", "", label));
    if (hint) b.appendChild(ce("span", "gs-hint", hint));
    let idx = gsItems.length;
    gsItems.push(item);
    b.addEventListener("click", function(){ chooseSearchItem(item, q); });
    b.addEventListener("mouseenter", function(){ setGsActive(idx); });
    box.appendChild(b);
  }
  if (isAccountCode(q)) {
    addItem({ type: "stock" }, "Tìm acc " + q.toUpperCase() + " trong kho", "Kho acc");
    return;
  }
  let matches = searchAdminSections(q);
  if (!matches.length) {
    box.appendChild(ce("p", "gs-empty", "Không tìm thấy chức năng nào"));
  } else {
    matches.slice(0, 8).forEach(function(sec){
      addItem({ type: "section", id: sec.id }, sec.name, "Chức năng");
    });
  }
  addItem({ type: "stock" }, "Tìm “" + q + "” trong kho acc", "Kho acc", "gs-stock");
}
function wireGlobalSearch(){
  let input = el("globalSearch");
  input.addEventListener("input", renderSearchResults);
  input.addEventListener("focus", function(){ if (input.value.trim()) renderSearchResults(); });
  input.addEventListener("keydown", function(e){
    if (e.key === "Escape") { closeSearchResults(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if (!gsItems.length) renderSearchResults();
    if (!gsItems.length) return;
    e.preventDefault();
    let n = gsItems.length;
    setGsActive(e.key === "ArrowDown"
      ? (gsActive + 1) % n
      : (gsActive - 1 + n) % n);
  });
  el("globalSearchForm").addEventListener("submit", function(ev){
    ev.preventDefault();
    let q = input.value.trim();
    if (!q) return;
    if (isAccountCode(q)) { routeStockSearch(q.toUpperCase()); return; }
    if (gsActive >= 0 && gsItems[gsActive]) { chooseSearchItem(gsItems[gsActive], q); return; }
    let matches = searchAdminSections(q);
    if (matches.length) {
      closeSearchResults();
      scrollToSection(matches[0].id);
      return;
    }
    renderSearchResults();
  });
  document.addEventListener("click", function(e){
    let form = el("globalSearchForm");
    if (form && !form.contains(e.target)) closeSearchResults();
  });
}

initCollapsible();
wireExportButtons();
wireGlobalSearch();
window.AnhDevAdminCsv = { buildCsv: buildCsv, csvField: csvField, csvFilename: csvFilename };
window.AnhDevAdminSearch = {
  normalizeSearchText: normalizeSearchText,
  searchAdminSections: searchAdminSections,
  sections: ADMIN_SECTIONS
};


/* ---------- Vo giao dien TailAdmin: theme, sidebar, tim kiem ---------- */

/* Theme sang/toi chi doi trong phien (khong luu storage — trang admin
   giu nguyen chinh sach khong luu gi o trinh duyet). Mac dinh theo
   he thong qua CSS prefers-color-scheme. */
function toggleTheme(){
  let root = document.documentElement;
  let cur = root.getAttribute("data-theme");
  let dark = cur === "dark" ||
    (!cur && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.setAttribute("data-theme", dark ? "light" : "dark");
}
/* Hamburger: desktop thu gon/mo sidebar (tuyet doi khong overlay —
   overlay desktop che nut, bam lan 2 khong an); mobile mo drawer +
   overlay, nut bien thanh X. */
function isMobileSidebar(){
  return !!(window.matchMedia &&
    window.matchMedia("(max-width: 1024px)").matches);
}
function sidebarVisible(){
  return isMobileSidebar()
    ? document.body.classList.contains("sidebar-open")
    : !document.body.classList.contains("sidebar-collapsed");
}
function syncSidebarBtn(){
  let b = el("sidebarBtn");
  if (!b) return;
  let open = sidebarVisible();
  b.setAttribute("aria-expanded", open ? "true" : "false");
  b.setAttribute("aria-label", open ? "Đóng menu" : "Mở menu");
  b.classList.toggle("is-open", isMobileSidebar() && open);
  b.classList.toggle("is-collapsed", !isMobileSidebar() && !open);
}
function setSidebar(open){
  if (isMobileSidebar()) {
    document.body.classList.remove("sidebar-collapsed");
    document.body.classList.toggle("sidebar-open", !!open);
    el("sidebarOverlay").classList.toggle("hidden", !open);
  } else {
    document.body.classList.remove("sidebar-open");
    document.body.classList.toggle("sidebar-collapsed", !open);
    el("sidebarOverlay").classList.add("hidden");
  }
  syncSidebarBtn();
}
function toggleSidebar(){ setSidebar(!sidebarVisible()); }
/* Danh dau muc sidebar dang xem theo vi tri cuon. */
function wireScrollspy(){
  let items = document.querySelectorAll(".nav-item[data-nav]");
  if (!items.length || typeof IntersectionObserver === "undefined") return;
  let map = {};
  items.forEach(function(a){ map[a.getAttribute("data-nav")] = a; });
  let io = new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if (!en.isIntersecting) return;
      items.forEach(function(a){ a.classList.remove("active"); });
      let a = map[en.target.id];
      if (a) a.classList.add("active");
    });
  }, { rootMargin: "-30% 0px -60% 0px" });
  ["dashTop", "sec-revenue", "sec-manual", "sec-stock", "sec-bulk", "sec-sold", "sec-check", "sec-loginhist", "sec-users", "sec-seller", "sec-fee", "sec-music"].forEach(function(id){
    let n = el(id);
    if (n) io.observe(n);
  });
}

el("loginForm").addEventListener("submit", doLogin);
el("logoutBtn").addEventListener("click", doLogout);
el("searchBtn").addEventListener("click", doSearch);
el("clearBtn").addEventListener("click", function(){ el("q").value = ""; clr(el("searchOut")); });
el("q").addEventListener("keydown", function(e){ if (e.key === "Enter") doSearch(); });
el("editBtn").addEventListener("click", doEdit);
el("setBalBtn").addEventListener("click", function(){ doBal("set"); });
el("addBalBtn").addEventListener("click", function(){ doBal("add"); });
el("checkBalBtn").addEventListener("click", doCheck);
el("usersBtn").addEventListener("click", function(){ loadUsers(false); });
el("loginHistFilterBtn").addEventListener("click", loadLoginHistory);
el("loginHistRefreshBtn").addEventListener("click", function(){ el("loginHistUser").value = ""; loadLoginHistory(); });
el("loginHistUser").addEventListener("keydown", function(e){ if (e.key === "Enter") loadLoginHistory(); });
el("roleFilterAll").addEventListener("click", function(){ setRoleFilter("all"); });
el("roleFilterUser").addEventListener("click", function(){ setRoleFilter("user"); });
el("roleFilterAdmin").addEventListener("click", function(){ setRoleFilter("admin"); });
el("roleFilterSeller").addEventListener("click", function(){ setRoleFilter("seller"); });
el("sellerReqBtn").addEventListener("click", loadSellerRequests);
el("feeLoadBtn").addEventListener("click", loadSellerFee);
el("feeSaveBtn").addEventListener("click", saveSellerFee);
el("pwBtn").addEventListener("click", doChangePassword);
el("bulkTabChat").addEventListener("click", function(){ setBulkTab("chat"); });
el("bulkTabJson").addEventListener("click", function(){ setBulkTab("json"); });
el("bulkTabTxt").addEventListener("click", function(){ setBulkTab("txt"); });
el("bulkChatBtn").addEventListener("click", sendBulkChat);
el("bulkJsonBtn").addEventListener("click", sendBulkJson);
el("bulkTxtBtn").addEventListener("click", sendBulkTxt);
el("bulkJsonFile").addEventListener("change", function(){ loadBulkFile(el("bulkJsonFile").files && el("bulkJsonFile").files[0], el("bulkJson")); });
el("bulkTxtFile").addEventListener("change", function(){ loadBulkFile(el("bulkTxtFile").files && el("bulkTxtFile").files[0], el("bulkTxt")); });
el("musicUploadBtn").addEventListener("click", function(){ doMusicUpload(); });
el("musicRefreshBtn").addEventListener("click", loadMusic);
el("previewVol").addEventListener("input", function(){
  let a = getPreviewAudio();
  a.volume = Number(el("previewVol").value) / 100;
});
/* Keo-tha file nhac: tha file vao vung drop-zone thi upload luon; bam vao
   vung thi mo hop chon file (thay cho input file rieng). */
(function(){
  let z = el("musicDrop");
  if (!z) return;
  ["dragenter", "dragover"].forEach(function(ev){
    z.addEventListener(ev, function(e){ e.preventDefault(); z.classList.add("drag-over"); });
  });
  ["dragleave", "drop"].forEach(function(ev){
    z.addEventListener(ev, function(e){ e.preventDefault(); z.classList.remove("drag-over"); });
  });
  z.addEventListener("drop", function(e){
    let f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) doMusicUpload(f);
  });
  z.addEventListener("click", function(){ el("musicFile").click(); });
  z.addEventListener("keydown", function(e){
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el("musicFile").click(); }
  });
})();

el("themeBtn").addEventListener("click", toggleTheme);
el("sidebarBtn").addEventListener("click", toggleSidebar);
el("sidebarCloseBtn").addEventListener("click", function(){ setSidebar(false); });
el("sidebarOverlay").addEventListener("click", function(){ setSidebar(false); });
document.addEventListener("keydown", function(e){
  if (e.key === "Escape" && isMobileSidebar() && sidebarVisible()) {
    setSidebar(false);
    el("sidebarBtn").focus();
  }
});
/* Doi kich thuoc qua moc 1024px: don trang thai cua che do kia. */
let sidebarWasMobile = isMobileSidebar();
window.addEventListener("resize", function(){
  let m = isMobileSidebar();
  if (m === sidebarWasMobile) { syncSidebarBtn(); return; }
  sidebarWasMobile = m;
  document.body.classList.remove("sidebar-open");
  document.body.classList.remove("sidebar-collapsed");
  el("sidebarOverlay").classList.add("hidden");
  syncSidebarBtn();
});
syncSidebarBtn();
document.querySelectorAll(".nav-item[data-nav]").forEach(function(a){
  a.addEventListener("click", function(){
    if (isMobileSidebar()) setSidebar(false);
    expandSection(a.getAttribute("data-nav"));
  });
});
el("dashRefreshBtn").addEventListener("click", loadDash);
el("manualForm").addEventListener("submit", doManualCreate);
el("manualFilter").addEventListener("change", loadManual);
el("maintenanceToggle").addEventListener("change", doMaintenanceToggle);
el("soldSearch").addEventListener("input", renderSold);
el("soldSortBtn").addEventListener("click", function(){
  soldSortAsc = !soldSortAsc;
  el("soldSortBtn").textContent = soldSortAsc ? "Mới nhất trước" : "Cũ nhất trước";
  el("soldSortBtn").setAttribute("aria-pressed", soldSortAsc ? "true" : "false");
  renderSold();
});
el("soldCheckAllBtn").addEventListener("click", loadSoldCheckAll);
el("checkViewBtn").addEventListener("click", doCheckView);
el("checkRunBtn").addEventListener("click", doCheckRun);
el("rangeStartBtn").addEventListener("click", doRangeStart);
el("rangeStopBtn").addEventListener("click", doRangeStop);
el("checkCode").addEventListener("keydown", function(e){ if (e.key === "Enter") doCheckView(); });
el("usersSearch").addEventListener("input", renderUsers);
el("histFilterAll").addEventListener("click", function(){ setHistFilter("all"); });
el("histFilterOk").addEventListener("click", function(){ setHistFilter("ok"); });
el("histFilterFail").addEventListener("click", function(){ setHistFilter("fail"); });
wireScrollspy();
window.addEventListener("pagehide", clearToken);
checkSession();

/* Chú thích biến (QT-48):
   A = URL API backend · T = JWT phiên admin (chỉ RAM) · U = user đang đăng nhập
   el = lấy phần tử theo id · ce = tạo phần tử (thẻ, class, chữ) · clr = xóa hết con
   fmt = định dạng số vi-VN · err = gán chữ lỗi · ic = tạo icon SVG
   tbl = dựng bảng (tiêu đề, hàng) · kv = đổi cặp khóa/giá trị thành hàng bảng
   emptyBox = khối trạng thái rỗng · api = gọi API (trả JSON, lỗi thì throw)
   toast = thông báo nổi · lock = khóa nút khi gửi · skel = khung xương tải
   r = Response fetch · d = dữ liệu JSON · e = lỗi · n = số · s = phần tử
   b = nút bấm · u = tên user · p = mật khẩu · f = mật khẩu nhập lại · q = từ khóa tìm kiếm
   doChangePassword = đổi mật khẩu web (POST /api/admin/users/:u/password)
   h = headers · o = tùy chọn gọi API / phần tử đích · m = thông báo
   t0 = thời điểm bắt đầu đo · ms = mili giây · c = mã acc · k = khóa
   a = mảng (icon, hàng) / thead · v = 1 bản ghi · x = nút / lỗi · w = khung chứa
   t = phần tử bảng · y = tbody · b = hàng tiêu đề · q = 1 hàng dữ liệu · g = nút Xóa
   parseChatLines = parse dòng chat thành accounts + lỗi · parseJsonText = parse mảng JSON thành accounts + lỗi
   doBulkAdd = gửi bulk-add (POST /api/admin/shop/stock/bulk-add) · setBulkTab = đổi tab chế độ nhập
   loadBulkFile = đọc file .json/.txt vào textarea · sendBulkChat/Json/Txt = gửi theo từng chế độ
   g = lỗi parse client · m = chế độ tab (chat/json/txt) · z = bộ 3 [chế độ, id tab, id pane] · i = ô file input
   f = file đã chọn · x = nội dung file/text · y = tổng lỗi (server + parse) · c = dòng mã đã thêm
   apiUpload = gọi API upload file multipart (chỉ gắn Bearer, không set Content-Type)
   normMusic = chuẩn hoá danh sách nhạc (tracks/music/items/files/data, chuỗi hoặc object)
   fmtSize = định dạng dung lượng B/KB/MB · loadMusic = tải danh sách nhạc (GET /api/music/list)
   doMusicUpload = tải file nhạc lên (POST /api/admin/music/upload) · delMusic = xóa 1 bài nhạc (DELETE /api/admin/music/:filename)
   usersCache = danh sach user da load (loc client-side) · usersLoaded = da tai danh sach lan nao chua
   roleFilter = bo loc role hien tai (all/user/admin/seller) · renderUsers = ve bang user tu cache theo roleFilter
   setRoleFilter = doi chip loc role (khong goi API) · normSellerRequests = chuan hoa list yeu cau mo gian hang
   sellerStatusText = dich status request (pending/approved/rejected) · loadSellerRequests = tai list yeu cau (GET /api/seller/requests)
   decideSellerRequest = duyet/tu choi yeu cau (POST /api/admin/seller/requests/:id/approve|reject)
   feeLabel = dinh dang phi (percent % / fixed đ) · loadSellerFee = tai phi hien tai (GET /api/seller/fee)
   saveSellerFee = luu phi moi (POST /api/admin/settings/seller-fee, chi nhan so nguyen, percent 0-100, fixed >= 0)
   loadLoginHistory = tai lich su dang nhap (GET /api/admin/login-history, loc theo username, gio VN bang fmtTime)
   badge/roleBadge/checkBadge = pill trang thai kieu TailAdmin · copyBtn/codeCell = nut copy ma acc
   soldCache/soldLoaded/soldSortAsc/soldCheckMap = cache don da ban + trang thai check theo ma
   renderSold/loadSoldCheckAll = ve bang don da ban (loc/sap xep) + tai trang thai check toan bo don
   histCache/histLoaded/histFilter/renderLoginHistory/setHistFilter = cache + loc ket qua lich su dang nhap
   doCheckView/doCheckRun/pollCheck/fetchCheckProgress/renderCheckResult/gotoCheck = muc Check acc
     (GET /api/check/progress cong khai; POST /api/admin/shop/stock/:code/check-ban cho moi acc)
   toggleTheme/setSidebar/wireScrollspy = vo giao dien TailAdmin (theme trong phien, sidebar, scrollspy)
   isMobileSidebar/sidebarVisible/syncSidebarBtn/toggleSidebar = hamburger (desktop thu gon khong overlay, mobile drawer + X, Escape dong)
   loadRevenue/renderRevenueChart/renderRecentOrders = muc Doanh thu (GET /api/admin/shop/revenue, bieu do SVG 6 thang)
   loadManual/renderManual/manualActions/doManualCreate/doManualTransition = don thu cong
     (GET/POST /api/admin/shop/manual-orders, PATCH .../:id {status}; gia trong = khong gui price, lay gia kho)
   manualStatusBadge/sourceBadge/manualErrText = badge trang thai/nguon + dich loi backend sang tieng Viet
   loadStockStat = tai so kho random (GET /api/admin/random-index) · refreshAfterManual = tai lai manual+revenue+sold+kho
   NS = namespace SVG · W/H/base/top/slot/bw/cx = kich thuoc bieu do · z = bo [trang thai, nhan nut, class nut]
   COLLAPSIBLE_SECTIONS/collapseState/setSectionCollapsed/expandSection/initCollapsible = thu gon muc dai
     (nhac mac dinh thu gon, chi RAM; sec-stock chi thu gon ket qua #searchOut)
   revenueCache/revenueLoaded/manualCacheAll/manualLoadedAll = cache de xuat CSV khong goi lai API
   csvField/buildCsv/csvFilename/downloadCsv/CSV_EXPORTS/doExportCsv = xuat CSV Blob (BOM, CRLF, nhay kep doi)
   ensureSoldData/ensureUsersData/ensureRevenueData/ensureManualData = lay du lieu xuat, thieu thi fetch endpoint cu
   renderOrdersChart/renderStockChart/svgNode/dayLabel = chart don 14 ngay + donut kho theo loai acc
   ADMIN_SECTIONS/normalizeSearchText/searchAdminSections/isAccountCode = tim chuc nang khong dau + ma LQxxxx
   gsItems/gsActive/renderSearchResults/chooseSearchItem/routeStockSearch/scrollToSection = dropdown tim kiem + highlight */
