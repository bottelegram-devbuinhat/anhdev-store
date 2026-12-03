"use strict";
/* A = URL API backend. T = JWT phiên (chỉ RAM, không lưu trữ). U = user đang đăng nhập.
   R = true khi admin mở trang ở chế độ chỉ xem (read-only). */

const A = "https://anhdev-store-backend.onrender.com";
let T = "";
let U = null;
let R = false;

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
     giữ nguyên dạng đầy đủ để bảng không đổi cột. */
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

function clearToken(){ T = ""; U = null; R = false; }

/* o.noLogout: lỗi 401/403 KHÔNG đá về login (dùng cho /api/seller/me:
   user thường chưa phải seller thì backend trả 403 là chuyện bình
   thường, không phải phiên hết hạn). */
async function api(p, o){
  o = o || {};
  let h = { "Content-Type": "application/json" };
  if (T) h["Authorization"] = "Bearer " + T;
  let r = await fetch(A + p, { method: o.method || "GET", headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
  let d = null;
  try { d = await r.json(); } catch (e) { d = null; }
  if (!r.ok) {
    if (!o.noLogout && (r.status === 401 || r.status === 403)) { clearToken(); showLogin(); }
    let m = (d && (d.message || d.error)) || ("Lỗi " + r.status);
    let x = new Error(m);
    x.status = r.status;
    x.data = d;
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
}
function showDash(){
  el("loginSec").classList.add("hidden");
  el("dashSec").classList.remove("hidden");
  el("chip").classList.remove("hidden");
  el("who").textContent = U.username + " · " + U.role;
}

function showRegister(){
  el("regSec").classList.remove("hidden");
  el("sellerSec").classList.add("hidden");
  el("adminNote").classList.add("hidden");
}
function showSeller(){
  el("regSec").classList.add("hidden");
  el("sellerSec").classList.remove("hidden");
}

async function checkSession(){
  if (!T) { showLogin(); return; }
  try {
    let d = await api("/api/auth/me");
    U = d.user;
    if (U.role === "seller") {
      R = false;
      showDash();
      loadSeller();
    } else if (U.role === "admin") {
      R = true;
      showDash();
      loadAdmin();
    } else {
      R = false;
      showDash();
      showRegister();
      probeRequest();
    }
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
    T = d.token;
    U = d.user;
    toast("Đăng nhập thành công. Chào " + U.username + ".", true);
    checkSession();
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

/* ---------- Đăng ký mở gian hàng (user thường) ---------- */

/* Hiện trạng thái yêu cầu: pending / approved / rejected. approved thì
   tải lại dashboard seller (gian hàng đã mở); rejected thì vẫn để form
   để gửi lại tên shop khác. */
function showRegStatus(st){
  let w = el("regStatus");
  w.classList.remove("hidden");
  w.classList.remove("ok");
  w.classList.remove("bad");
  if (st === "pending") {
    w.textContent = "Yêu cầu mở gian hàng của bạn đang chờ admin duyệt. Admin duyệt xong, gian hàng sẽ hiện lên store.";
  } else if (st === "approved") {
    w.classList.add("ok");
    w.textContent = "Yêu cầu đã được duyệt — gian hàng của bạn đã mở. Đang tải trang quản lý…";
    loadSeller();
  } else if (st === "rejected") {
    w.classList.add("bad");
    w.textContent = "Yêu cầu mở gian hàng đã bị từ chối. Bạn có thể gửi lại với tên shop khác.";
  } else {
    w.classList.add("hidden");
  }
}

/* User thường tải lại trang thì trạng thái yêu cầu chỉ biết được qua
   GET /api/seller/requests/mine (trả request mới nhất {id, shop_name,
   status, created_at} hoặc 404 nếu chưa gửi yêu cầu nào). 404 = chưa có
   yêu cầu: để nguyên form đăng ký, không báo lỗi. Backend KHÔNG kèm
   request trong /api/seller/me nên không dò qua /me được nữa. */
async function probeRequest(){
  try {
    let d = await api("/api/seller/requests/mine", { noLogout: true });
    let q = d && (d.request || d);
    if (q && q.status) showRegStatus(q.status);
  } catch (e) {
    if (e.status === 404) { /* chưa gửi yêu cầu nào: để nguyên form */ return; }
    /* lỗi khác (mạng, 500...): để nguyên form, không báo lỗi */
  }
}

async function doRegister(){
  let b = el("regBtn");
  let n = el("shopName").value.trim();
  err("regErr", "");
  if (!n) { err("regErr", "Nhập tên gian hàng bạn muốn mở."); return; }
  if (n.length > 60) { err("regErr", "Tên gian hàng tối đa 60 ký tự."); return; }
  lock(b, true);
  try {
    let d = await api("/api/seller/requests", { method: "POST", body: { shop_name: n } });
    let st = (d && d.request && d.request.status) || (d && d.status) || "pending";
    showRegStatus(st);
    toast("Đã gửi yêu cầu mở gian hàng “" + n + "”.", true);
  } catch (e) {
    if (e.status === 409) {
      showRegStatus("pending");
      err("regErr", "Bạn đã có yêu cầu đang chờ duyệt (hoặc đã là seller).");
    } else {
      err("regErr", e.status === 400 ? e.message : ("Lỗi: " + e.message));
    }
  } finally { lock(b, false); }
}

/* ---------- Dashboard seller ---------- */

function feeText(f){
  if (!f) return "";
  let t = f.fee_type || f.type;
  let v = (f.fee_value != null) ? f.fee_value : f.value;
  if (t === "percent") return "Phí bán: " + v + "% mỗi acc bán được";
  if (t === "fixed") return "Phí bán: " + fmt(v) + "đ mỗi acc bán được";
  return "";
}

/* Chuẩn hoá /api/seller/me: backend có thể trả shop ở d.shop hoặc dẹp
   ở d (shop_name...), thống kê ở d.stats, acc ở d.listings, đơn ở d.sales,
   phí ở d.fee. Thiếu trường nào thì suy ra từ list còn lại. */
function normMe(d){
  d = d || {};
  let shop = d.shop || null;
  if (!shop && d.shop_name) shop = { shop_name: d.shop_name, shop_slug: d.shop_slug, status: d.shop_status || d.status, username: d.username };
  let st = d.stats || d.statistics || {};
  let listings = d.listings || d.accounts || [];
  if (!Array.isArray(listings)) listings = [];
  let sales = d.sales || d.history || [];
  if (!Array.isArray(sales)) sales = [];
  let fee = d.fee || d.seller_fee || null;
  let revenue = (typeof st.revenue === "number") ? st.revenue
    : (typeof st.total_revenue === "number") ? st.total_revenue
    : sales.reduce(function(s, x){ return s + (Number(x.price) || 0); }, 0);
  let fees = (typeof st.fees === "number") ? st.fees
    : (typeof st.total_fees === "number") ? st.total_fees
    : (typeof st.total_fee === "number") ? st.total_fee
    : sales.reduce(function(s, x){ return s + (Number(x.fee) || 0); }, 0);
  return {
    shop: shop,
    selling: (typeof st.selling === "number") ? st.selling
      : (typeof st.listing_count === "number") ? st.listing_count
      : (typeof st.active_count === "number") ? st.active_count : listings.length,
    sold: (typeof st.sold === "number") ? st.sold
      : (typeof st.sold_count === "number") ? st.sold_count : sales.length,
    revenue: revenue,
    fees: fees,
    listings: listings,
    sales: sales,
    fee: fee
  };
}

function renderFee(f){
  let w = el("feeLine");
  let t = feeText(f);
  w.textContent = t || "Chưa tải được phí bán hàng hiện hành.";
}

async function loadFee(){
  try {
    let d = await api("/api/seller/fee", { noLogout: true });
    renderFee(d);
  } catch (e) { renderFee(null); }
}

function renderListings(a){
  let o = el("listingsOut");
  clr(o);
  if (!a.length) {
    o.appendChild(emptyBox("Chưa có acc nào đang bán. Đăng acc ở mục bên dưới để bắt đầu bán.", [
      ["path", { d: "M3 9.5 12 3l9 6.5" }],
      ["path", { d: "M5 10v10h14V10" }]
    ]));
    return;
  }
  let r = a.map(function(v){
    return [
      { t: v.code || "", c: "code" },
      { t: v.kind || "" },
      { t: v.rank || "" },
      { t: fmt(v.price), c: "num" }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Mã acc" }, { t: "Loại" }, { t: "Rank" }, { t: "Giá (đ)", c: "num" }],
    r
  ));
}

function renderSales(a){
  let o = el("salesOut");
  clr(o);
  if (!a.length) {
    o.appendChild(emptyBox("Chưa có đơn nào bán được.", [
      ["path", { d: "M6 2h12v20l-3-2-3 2-3-2-3 2z" }],
      ["path", { d: "M9 8h6M9 12h6" }]
    ]));
    return;
  }
  let r = a.map(function(v){
    return [
      { t: v.order_code || v.code || "", c: "code" },
      { t: fmt(v.price), c: "num" },
      { t: fmt(v.fee), c: "num" },
      { t: fmtTime(v.sold_at), c: "mono" }
    ];
  });
  o.appendChild(tbl(
    [{ t: "Mã đơn" }, { t: "Giá bán (đ)", c: "num" }, { t: "Phí (đ)", c: "num" }, { t: "Thời gian bán" }],
    r
  ));
}

async function loadSeller(){
  showSeller();
  el("listSec").classList.toggle("hidden", R);
  el("listingsRefreshBtn").classList.toggle("hidden", false);
  skel("listingsOut", 3);
  skel("salesOut", 3);
  try {
    let d = await api("/api/seller/me", { noLogout: true });
    let m = normMe(d);
    if (m.shop) {
      el("shopNameHead").textContent = m.shop.shop_name || "—";
      el("shopMeta").textContent = (m.shop.username ? "@" + m.shop.username + " · " : "") + "slug: " + (m.shop.shop_slug || "—");
      let s = el("shopStatus");
      let st = m.shop.status || "active";
      s.textContent = st === "active" ? "Đang hoạt động" : (st === "suspended" ? "Tạm khóa" : st);
      s.className = "status-pill " + (st === "active" ? "ok" : st === "suspended" ? "bad" : "warn");
    } else {
      el("shopNameHead").textContent = U.username;
      el("shopMeta").textContent = "Chưa có thông tin gian hàng.";
      let s = el("shopStatus");
      s.textContent = "Chưa mở";
      s.className = "status-pill warn";
    }
    el("statSelling").textContent = fmt(m.selling);
    el("statSold").textContent = fmt(m.sold);
    el("statRevenue").textContent = fmt(m.revenue) + "đ";
    el("statFees").textContent = fmt(m.fees) + "đ";
    renderListings(m.listings);
    renderSales(m.sales);
    if (m.fee) renderFee(m.fee);
    else loadFee();
  } catch (e) {
    clr(el("listingsOut"));
    el("listingsOut").appendChild(ce("p", "err", "Không tải được gian hàng: " + e.message));
    clr(el("salesOut"));
    el("salesOut").appendChild(ce("p", "err", "Không tải được lịch sử bán: " + e.message));
    loadFee();
  }
}

/* Admin mở seller.html: chỉ xem, không đăng acc hộ. Ẩn form đăng acc;
   thử tải /me (admin không có shop riêng thì hiện ghi chú). */
function loadAdmin(){
  el("adminNote").classList.remove("hidden");
  el("regSec").classList.add("hidden");
  loadSeller();
}

/* ---------- Đăng acc bán (seller, tối đa 100/lần) ---------- */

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

function setListTab(m){
  [["chat", "listTabChat", "listChatPane"], ["json", "listTabJson", "listJsonPane"]].forEach(function(z){
    el(z[1]).classList.toggle("active", z[0] === m);
    el(z[1]).setAttribute("aria-selected", z[0] === m ? "true" : "false");
    el(z[2]).classList.toggle("hidden", z[0] !== m);
  });
}

async function doListAdd(a, g, b){
  err("listErr", "");
  let o = el("listOut");
  if (!a.length) { err("listErr", "Không có acc hợp lệ để gửi. Kiểm tra lại định dạng mỗi dòng."); return; }
  if (a.length > 100) { err("listErr", "Tối đa 100 acc/lần — bạn đã nhập " + a.length + " acc. Chia nhỏ ra rồi gửi lại."); return; }
  lock(b, true);
  try {
    let d = await api("/api/seller/listings", { method: "POST", body: { accounts: a } });
    clr(o);
    let s = ce("p", "note mb-3");
    s.appendChild(document.createTextNode("Đã đăng "));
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
      c.textContent = "Mã đã đăng: " + d.codes.slice(0, 20).join(", ") + (d.codes.length > 20 ? " … (+" + (d.codes.length - 20) + " mã)" : "");
      o.appendChild(c);
    }
    if (y.length) {
      let r = y.map(function(v){
        return [{ t: v.code || "—", c: "code" }, { t: v.reason || "" }];
      });
      o.appendChild(tbl([{ t: "Mã" }, { t: "Lý do" }], r));
    }
    toast("Đã đăng " + fmt(d.added || 0) + " acc lên gian hàng.", true);
    loadSeller();
  } catch (e) {
    err("listErr", e.status === 403 ? "Tài khoản này không có quyền đăng acc bán." : ("Lỗi: " + e.message));
  } finally { lock(b, false); }
}

function sendListChat(){
  let r = parseChatLines(el("listChat").value);
  doListAdd(r.accounts, r.errors, el("listChatBtn"));
}
function sendListJson(){
  let r = parseJsonText(el("listJson").value);
  doListAdd(r.accounts, r.errors, el("listJsonBtn"));
}

el("loginForm").addEventListener("submit", doLogin);
el("logoutBtn").addEventListener("click", doLogout);
el("regBtn").addEventListener("click", doRegister);
el("listingsRefreshBtn").addEventListener("click", loadSeller);
el("listTabChat").addEventListener("click", function(){ setListTab("chat"); });
el("listTabJson").addEventListener("click", function(){ setListTab("json"); });
el("listChatBtn").addEventListener("click", sendListChat);
el("listJsonBtn").addEventListener("click", sendListJson);
window.addEventListener("pagehide", clearToken);
checkSession();

/* Chú thích biến (QT-48):
   A = URL API backend · T = JWT phiên (chỉ RAM) · U = user đang đăng nhập
   R = admin xem read-only · el = lấy phần tử theo id · ce = tạo phần tử
   clr = xóa hết con · fmt = định dạng số vi-VN · err = gán chữ lỗi
   ic = tạo icon SVG · tbl = dựng bảng · kv = đổi cặp khóa/giá trị thành hàng
   emptyBox = khối trạng thái rỗng · api = gọi API (trả JSON, lỗi thì throw)
   toast = thông báo nổi · lock = khóa nút khi gửi · skel = khung xương tải
   showRegStatus = hiện trạng thái yêu cầu mở gian hàng
   probeRequest = dò trạng thái yêu cầu cũ qua GET /api/seller/requests/mine (404 = chưa gửi)
   doRegister = gửi yêu cầu mở gian hàng (POST /api/seller/requests)
   feeText = câu phí bán ("10%" / "5.000đ mỗi acc") · normMe = chuẩn hoá /api/seller/me
   renderFee = hiện phí hiện hành · loadFee = tải phí (GET /api/seller/fee)
   renderListings = bảng acc đang bán · renderSales = bảng lịch sử bán + phí
   loadSeller = tải dashboard seller (GET /api/seller/me)
   loadAdmin = admin xem read-only (ẩn form đăng acc)
   parseChatLines = parse dòng chat thành accounts + lỗi
   parseJsonText = parse mảng JSON thành accounts + lỗi
   setListTab = đổi tab chế độ nhập · doListAdd = đăng acc bán (POST /api/seller/listings)
   sendListChat/Json = gửi theo từng chế độ · a = mảng accounts · g = lỗi parse
   d = dữ liệu JSON · e = lỗi · n = số / tên shop · s = phần tử · b = nút bấm
   u = tên user · p = mật khẩu · m = dữ liệu đã chuẩn hoá / chế độ tab
   st = trạng thái (pending/approved/rejected) · q = yêu cầu seller cũ
   f = phí bán · r = 1 hàng bảng / 1 acc parse · v = 1 bản ghi · w = khung chứa
   t = phần tử bảng · y = tbody / tổng lỗi · x = lỗi parse · z = bộ 3 tab */
