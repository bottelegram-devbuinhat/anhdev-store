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
  try {
    let d = await api("/api/admin/random-index?limit=1");
    el("statStock").textContent = fmt(d.total);
  } catch (e) { el("statStock").textContent = "—"; }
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
    clr(o);
    if (!d.sold || d.sold.length === 0) {
      o.appendChild(emptyBox("Chưa có đơn nào bán qua web.", [
        ["path", { d: "M12 2 3 7v10l9 5 9-5V7l-9-5Z" }],
        ["path", { d: "M12 22V12" }]
      ]));
      return;
    }
    /* API tra ORDER BY sold_at ASC (cu nhat truoc) nhung subtitle ghi
       "moi nhat o tren" — sort lai giam dan theo sold_at o frontend de
       dung ca khi thu tu API thay doi. sold_at dang "YYYY-MM-DD HH:MM:SS"
       nen so sanh chuoi la dung thu tu thoi gian. */
    let soldRows = d.sold.slice().sort(function(a, b){
      let sa = String(a.sold_at || ""), sb = String(b.sold_at || "");
      return sa < sb ? 1 : (sa > sb ? -1 : 0);
    });
    let r = soldRows.map(function(x){
      return [{ t: x.code, c: "code" }, { t: x.username || "—" }, { t: fmtTime(x.sold_at), c: "mono" }];
    });
    o.appendChild(tbl([{ t: "Mã acc" }, { t: "Người mua" }, { t: "Thời gian bán" }], r));
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được danh sách đã bán: " + e.message));
  }
}

/* ---------- Lịch sử đăng nhập ---------- */

async function loadLoginHistory(){
  skel("loginHistOut", 3);
  let o = el("loginHistOut");
  let u = el("loginHistUser").value.trim();
  try {
    let q = "/api/admin/login-history?limit=100" + (u ? "&username=" + encodeURIComponent(u) : "");
    let d = await api(q);
    clr(o);
    if (!d.items || d.items.length === 0) {
      o.appendChild(emptyBox(u ? "Không có lần đăng nhập nào của “" + u + "”." : "Chưa có lần đăng nhập nào được ghi lại.", [
        ["path", { d: "M12 2 3 7v10l9 5 9-5V7l-9-5Z" }],
        ["path", { d: "M12 22V12" }]
      ]));
      return;
    }
    let r = d.items.map(function(x){
      return [
        { t: x.username, c: "code" },
        { t: fmtTime(x.created_at), c: "mono" },
        { t: x.ip || "—", c: "mono" },
        { t: x.device || "—" },
        { t: x.success ? "Thành công" : "Thất bại" }
      ];
    });
    o.appendChild(tbl(
      [{ t: "Tài khoản" }, { t: "Thời gian" }, { t: "IP" }, { t: "Thiết bị" }, { t: "Kết quả" }],
      r
    ));
  } catch (e) {
    clr(o);
    o.appendChild(ce("p", "err", "Không tải được lịch sử đăng nhập: " + e.message));
  }
}

async function doSearch(){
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
  let list = usersCache.filter(function(v){
    return roleFilter === "all" || v.role === roleFilter;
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
      { t: v.username, c: "code" },
      { t: v.role },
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
        act = ce("span", "", sellerStatusText(v.status));
      }
      return [
        { t: v.username, c: "code" },
        { t: v.shop_name || "" },
        { t: fmtTime(v.created_at), c: "mono" },
        { t: sellerStatusText(v.status) },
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
   loadLoginHistory = tai lich su dang nhap (GET /api/admin/login-history, loc theo username, gio VN bang fmtTime) */
