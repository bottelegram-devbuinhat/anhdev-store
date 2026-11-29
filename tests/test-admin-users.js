/* ============================================================================
   Test frontend — Admin sửa user trong bảng (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-users.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp admin.html + admin.js THẬT từ files/admin-page/ vào jsdom, mock fetch
   để giả lập backend. Mọi username trong file này đều là FAKE
   (fakeuser7, fakeadmin7, ...), chỉ dùng để test luồng sửa user,
   không phải tài khoản thật.

   Kịch bản:
     a. phần tử Tài khoản web tồn tại (usersBtn, usersOut, usersErr).
     b. bấm Tải danh sách -> bảng hiện đúng 2 user, đủ 6 cột (5 cột cũ +
        cột Sửa), nút Sửa mỗi dòng.
     c. bấm Sửa -> dòng đó thành chế độ sửa: ô Số dư thành input number
        điền sẵn số dư, ô Vai trò thành select user/admin chọn đúng role
        hiện tại, nút Sửa thành Lưu + Hủy.
     d. Lưu khi chỉ đổi số dư -> POST /api/admin/update-balance
        {username, action:"set", amount}; KHÔNG gọi endpoint role; toast
        thành công; danh sách tải lại.
     e. Lưu khi chỉ đổi vai trò -> POST /api/admin/users/<u>/role
        {role:"admin"}; KHÔNG gọi update-balance.
     f. Lưu khi đổi cả hai -> gọi cả 2 endpoint.
     g. Lưu khi không đổi gì -> KHÔNG gọi POST nào (chỉ tải lại danh sách).
     h. Hủy -> dòng trở lại như cũ (nút Sửa), KHÔNG gọi POST nào.
     i. Số dư sai (âm / thập phân / rỗng) -> usersErr báo lỗi, KHÔNG gọi POST.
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
const adminHtmlSrc = html;
const API_URL = "https://anhdev-store-backend.onrender.com";

/* ---------- fake backend -------------------------------------------------- */
let users = [
  { username: "fakeuser7", role: "user", balance: 250000, telegram_id: null, created_at: "2026-11-28 10:00:00" },
  { username: "fakeadmin7", role: "admin", balance: 500000, telegram_id: "111222333", created_at: "2026-11-28 09:00:00" }
];
let calls = [];           // {url, method, body, auth}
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
  calls.push({ url: u, method: opts.method || "GET", body: body, auth: auth });
  if (u.indexOf("/api/auth/login") !== -1)
    return Promise.resolve(makeResp(200, { token: "jwt-test-admin",
      user: { id: 1, username: "admin2", role: "admin" } }));
  if (u.indexOf("/api/auth/me") !== -1)
    return Promise.resolve(makeResp(200, { user: { id: 1, username: "admin2", role: "admin" } }));
  if (u.indexOf("/api/health") !== -1)
    return Promise.resolve(makeResp(200, { ok: true }));
  if (u.indexOf("/api/admin/random-index") !== -1)
    return Promise.resolve(makeResp(200, { total: 5 }));
  if (u.indexOf("/api/admin/shop/sold") !== -1)
    return Promise.resolve(makeResp(200, { count: 0, sold: [] }));
  if (u.indexOf("/api/music/list") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, songs: [] }));
  if (u.indexOf("/role") !== -1 && u.indexOf("/api/admin/users/") !== -1){
    const name = decodeURIComponent(u.split("/api/admin/users/")[1].split("/role")[0]);
    const v = users.find(function(x){ return x.username === name; });
    if (!v) return Promise.resolve(makeResp(404, { ok: false, error: "user_not_found" }));
    v.role = body.role;
    return Promise.resolve(makeResp(200, { ok: true, username: v.username, role: v.role }));
  }
  if (u.indexOf("/api/admin/update-balance") !== -1){
    const v = users.find(function(x){ return x.username === body.username; });
    if (!v) return Promise.resolve(makeResp(404, { ok: false, error: "user_not_found" }));
    const old = v.balance;
    v.balance = body.action === "set" ? body.amount : v.balance + body.amount;
    return Promise.resolve(makeResp(200, { ok: true, action: body.action,
      username: v.username, balance: v.balance, old_balance: old }));
  }
  if (u.indexOf("/api/admin/users") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, users: users }));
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
function balCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/update-balance") !== -1; });
}
function roleCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/role") !== -1; });
}
function listCalls(){
  return calls.filter(function(c){
    return c.url.indexOf("/api/admin/users") !== -1 && c.url.indexOf("/role") === -1 && c.method === "GET";
  });
}
function toasts(w){
  return Array.from(w.document.querySelectorAll(".toast-item")).map(function(t){ return t.textContent; });
}
async function makePage(){
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/admin.html",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = fakeFetch;
  w.confirm = function(){ return true; };
  dom.window.eval(adminJs);
  const d = w.document;
  d.querySelector("#loginUser").value = "admin2";
  d.querySelector("#loginPass").value = "test-admin-pass";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(300);
  return { dom: dom, w: w };
}
function rows(d){
  return Array.from(d.querySelectorAll("#usersOut tbody tr"));
}
function btnByText(tr, txt){
  return Array.from(tr.querySelectorAll("button")).find(function(b){ return b.textContent.trim() === txt; });
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. phần tử Tài khoản web ==");
  check("a1. đăng nhập fake thành công, bảng điều khiển hiện",
    d.querySelector("#dashSec").classList.contains("hidden") === false);
  check("a2. usersBtn + usersOut + usersErr tồn tại",
    !!d.querySelector("#usersBtn") && !!d.querySelector("#usersOut") &&
    !!d.querySelector("#usersErr"));

  console.log("== b. tải danh sách user ==");
  d.querySelector("#usersBtn").click();
  await sleep(300);
  check("b1. bảng hiện đúng 2 dòng user",
    rows(d).length === 2, "tim thay " + rows(d).length + " dong");
  check("b2. dòng 1: username fakeuser7, role user, số dư 250.000",
    rows(d)[0].textContent.indexOf("fakeuser7") !== -1 &&
    rows(d)[0].textContent.indexOf("user") !== -1 &&
    rows(d)[0].textContent.indexOf("250.000") !== -1,
    rows(d)[0].textContent);
  check("b3. dòng 2: fakeadmin7, role admin, số dư 500.000, telegram 111222333",
    rows(d)[1].textContent.indexOf("fakeadmin7") !== -1 &&
    rows(d)[1].textContent.indexOf("admin") !== -1 &&
    rows(d)[1].textContent.indexOf("500.000") !== -1 &&
    rows(d)[1].textContent.indexOf("111222333") !== -1,
    rows(d)[1].textContent);
  check("b4. mỗi dòng có nút Sửa",
    !!btnByText(rows(d)[0], "Sửa") && !!btnByText(rows(d)[1], "Sửa"));
  check("b5. tiêu đề đủ 6 cột, cột cuối là cột Sửa (rỗng)",
    Array.from(d.querySelectorAll("#usersOut thead th")).map(function(t){ return t.textContent.trim(); }).join("|") ===
    "Tài khoản|Vai trò|Số dư (đ)|Telegram|Ngày tạo|",
    Array.from(d.querySelectorAll("#usersOut thead th")).map(function(t){ return t.textContent.trim(); }).join("|"));

  console.log("== c. bấm Sửa -> chế độ sửa ==");
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  let tr = rows(d)[0];
  let balIn = tr.querySelector("input[type=number]");
  let roleSel = tr.querySelector("select");
  check("c1. ô Số dư thành input number điền sẵn 250000",
    !!balIn && balIn.value === "250000", balIn ? balIn.value : "khong co input");
  check("c2. ô Vai trò thành select, chọn đúng user (3 lựa chọn user/admin/seller theo thiết kế §3)",
    !!roleSel && roleSel.value === "user" &&
    Array.from(roleSel.options).map(function(o){ return o.value; }).join(",") === "user,admin,seller",
    roleSel ? roleSel.value : "khong co select");
  check("c3. nút Sửa thành Lưu + Hủy",
    !!btnByText(tr, "Lưu") && !!btnByText(tr, "Hủy") && !btnByText(tr, "Sửa"));

  console.log("== d. Lưu khi chỉ đổi số dư ==");
  calls = [];
  balIn.value = "200000";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("d1. POST update-balance 1 lần, body {username, action set, amount 200000}",
    balCalls().length === 1 && balCalls()[0].body.username === "fakeuser7" &&
    balCalls()[0].body.action === "set" && balCalls()[0].body.amount === 200000,
    JSON.stringify(balCalls()));
  check("d2. KHÔNG gọi endpoint role",
    roleCalls().length === 0, JSON.stringify(roleCalls()));
  check("d3. toast 'Đã cập nhật fakeuser7.'",
    toasts(w).some(function(t){ return t.indexOf("Đã cập nhật fakeuser7.") !== -1; }),
    JSON.stringify(toasts(w)));
  check("d4. danh sách tải lại, số dư mới 200.000 hiện trong bảng",
    rows(d).length === 2 && rows(d)[0].textContent.indexOf("200.000") !== -1,
    rows(d)[0] ? rows(d)[0].textContent : "khong co dong");

  console.log("== e. Lưu khi chỉ đổi vai trò ==");
  calls = [];
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  tr = rows(d)[0];
  roleSel = tr.querySelector("select");
  roleSel.value = "admin";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("e1. POST role 1 lần, body {role: admin}, URL đúng user",
    roleCalls().length === 1 && roleCalls()[0].body.role === "admin" &&
    roleCalls()[0].url.indexOf("/api/admin/users/fakeuser7/role") !== -1,
    JSON.stringify(roleCalls()));
  check("e2. KHÔNG gọi update-balance",
    balCalls().length === 0, JSON.stringify(balCalls()));
  check("e3. danh sách tải lại, role mới admin hiện trong bảng",
    rows(d)[0].textContent.indexOf("admin") !== -1,
    rows(d)[0].textContent);

  console.log("== f. Lưu khi đổi cả hai ==");
  calls = [];
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  tr = rows(d)[0];
  tr.querySelector("input[type=number]").value = "300000";
  tr.querySelector("select").value = "user";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("f1. gọi cả update-balance (300000) và role (user)",
    balCalls().length === 1 && balCalls()[0].body.amount === 300000 &&
    roleCalls().length === 1 && roleCalls()[0].body.role === "user",
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));

  console.log("== g. Lưu khi không đổi gì ==");
  calls = [];
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  tr = rows(d)[0];
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("g1. KHÔNG gọi POST nào",
    balCalls().length === 0 && roleCalls().length === 0,
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));
  check("g2. danh sách vẫn tải lại (GET users)",
    listCalls().length >= 1, "GET users: " + listCalls().length);
  check("g3. dòng trở lại chế độ xem (nút Sửa)",
    !!btnByText(rows(d)[0], "Sửa"));

  console.log("== h. Hủy ==");
  calls = [];
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  tr = rows(d)[0];
  tr.querySelector("input[type=number]").value = "999999";
  tr.querySelector("select").value = "admin";
  btnByText(tr, "Hủy").click();
  await sleep(400);
  check("h1. KHÔNG gọi POST nào sau khi Hủy",
    balCalls().length === 0 && roleCalls().length === 0,
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));
  check("h2. dòng trở lại như cũ: số dư 300.000, role user, nút Sửa",
    rows(d)[0].textContent.indexOf("300.000") !== -1 &&
    rows(d)[0].textContent.indexOf("user") !== -1 &&
    !!btnByText(rows(d)[0], "Sửa"),
    rows(d)[0].textContent);

  console.log("== i. Số dư sai -> báo lỗi, không gọi POST ==");
  calls = [];
  btnByText(rows(d)[0], "Sửa").click();
  await sleep(100);
  tr = rows(d)[0];
  tr.querySelector("input[type=number]").value = "-5";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("i1. số dư âm -> usersErr báo lỗi số nguyên >= 0",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("i2. KHÔNG gọi POST khi số dư âm",
    balCalls().length === 0 && roleCalls().length === 0);
  tr.querySelector("input[type=number]").value = "10.5";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("i3. số dư thập phân -> usersErr báo lỗi",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("i4. KHÔNG gọi POST khi số dư thập phân",
    balCalls().length === 0 && roleCalls().length === 0);
  tr.querySelector("input[type=number]").value = "";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("i5. số dư rỗng -> usersErr báo lỗi",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("i6. KHÔNG gọi POST khi số dư rỗng, vẫn ở chế độ sửa (còn nút Lưu)",
    balCalls().length === 0 && roleCalls().length === 0 &&
    !!btnByText(rows(d)[0], "Lưu"));

  console.log("== j. không dùng innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("j. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("j. admin.html không chứa '" + bad + "'", adminHtmlSrc.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
