/* ============================================================================
   Test frontend — Admin sửa user trong bảng, chặn tự hạ cấp (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-user-edit.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp admin.html + admin.js THẬT từ files/admin-page/ vào jsdom, mock fetch
   để giả lập backend. Mọi username trong file này đều là FAKE
   (admin2/fakeuser7 là tên test, không phải tài khoản thật); admin đăng
   nhập là "admin2" và cũng có mặt trong danh sách user để test dòng
   của chính mình.

   Kịch bản:
     a. mỗi dòng user có nút "Sửa"; bấm Sửa -> ô Số dư thành input number
        điền sẵn số dư hiện tại, ô Vai trò thành select user/admin/seller
        chọn đúng role hiện tại, nút Sửa thành Lưu + Hủy.
     b. số dư sai (rỗng, thập phân, âm) -> usersErr báo lỗi, KHÔNG gọi fetch.
     c. Lưu khi không đổi gì -> KHÔNG gọi fetch, thoát chế độ sửa.
     d. chỉ đổi số dư -> POST duy nhất /api/admin/update-balance với
        {username, action: "set", amount}, KHÔNG gọi endpoint role.
     e. chỉ đổi vai trò -> POST duy nhất /api/admin/users/<u>/role với
        {role}, KHÔNG gọi update-balance.
     f. TỰ HẠ CẤP (regression): sửa dòng của chính admin đang đăng nhập
        (username === U.username) thì select vai trò bị disable + có hint
        không đổi được vai trò của chính mình; Lưu khi đổi role thì KHÔNG
        gọi fetch nào và usersErr hiện "Không thể đổi vai trò của chính
        mình."; sửa riêng số dư trên dòng của mình vẫn chạy bình thường.
     g. backend 404 khi lưu -> usersErr hiện
        "Không tìm thấy tài khoản web này.".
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
  { username: "admin2", role: "admin", balance: 500000, telegram_id: "111222333", created_at: "2026-11-28 09:00:00" },
  { username: "fakeuser7", role: "user", balance: 250000, telegram_id: null, created_at: "2026-11-28 10:00:00" }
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
function rowByUser(d, name){
  return rows(d).find(function(tr){ return tr.textContent.indexOf(name) !== -1; });
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. nút Sửa + chế độ sửa ==");
  d.querySelector("#usersBtn").click();
  await sleep(300);
  check("a1. bảng hiện đúng 2 dòng (admin2 + fakeuser7)",
    rows(d).length === 2, "tim thay " + rows(d).length + " dong");
  check("a2. mỗi dòng có nút Sửa",
    !!btnByText(rowByUser(d, "admin2"), "Sửa") && !!btnByText(rowByUser(d, "fakeuser7"), "Sửa"));
  btnByText(rowByUser(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  let tr = rowByUser(d, "fakeuser7");
  let balIn = tr.querySelector("input[type=number]");
  let roleSel = tr.querySelector("select");
  check("a3. ô Số dư thành input number điền sẵn 250000",
    !!balIn && balIn.value === "250000", balIn ? balIn.value : "khong co input");
  check("a4. ô Vai trò thành select user/admin/seller, chọn đúng user (3 lựa chọn theo thiết kế §3)",
    !!roleSel && roleSel.value === "user" &&
    Array.from(roleSel.options).map(function(o){ return o.value; }).join(",") === "user,admin,seller",
    roleSel ? roleSel.value : "khong co select");
  check("a5. nút Sửa thành Lưu + Hủy",
    !!btnByText(tr, "Lưu") && !!btnByText(tr, "Hủy") && !btnByText(tr, "Sửa"));

  console.log("== b. số dư sai -> báo lỗi, không gọi fetch ==");
  calls = [];
  balIn.value = "";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("b1. số dư rỗng -> usersErr báo lỗi số nguyên >= 0",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("b2. KHÔNG gọi fetch khi số dư rỗng",
    balCalls().length === 0 && roleCalls().length === 0);
  balIn.value = "10.5";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("b3. số dư thập phân -> usersErr báo lỗi",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("b4. KHÔNG gọi fetch khi số dư thập phân",
    balCalls().length === 0 && roleCalls().length === 0);
  balIn.value = "-5";
  btnByText(tr, "Lưu").click();
  await sleep(200);
  check("b5. số dư âm -> usersErr báo lỗi",
    d.querySelector("#usersErr").textContent.indexOf("số nguyên >= 0") !== -1,
    d.querySelector("#usersErr").textContent);
  check("b6. KHÔNG gọi fetch khi số dư âm, vẫn ở chế độ sửa (còn nút Lưu)",
    balCalls().length === 0 && roleCalls().length === 0 &&
    !!btnByText(rowByUser(d, "fakeuser7"), "Lưu"));

  console.log("== c. Lưu khi không đổi gì ==");
  calls = [];
  btnByText(rowByUser(d, "fakeuser7"), "Hủy").click();
  await sleep(300);
  btnByText(rowByUser(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  btnByText(rowByUser(d, "fakeuser7"), "Lưu").click();
  await sleep(400);
  check("c1. KHÔNG gọi fetch nào khi không đổi gì",
    balCalls().length === 0 && roleCalls().length === 0,
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));
  check("c2. thoát chế độ sửa (nút Sửa trở lại)",
    !!btnByText(rowByUser(d, "fakeuser7"), "Sửa"));

  console.log("== d. chỉ đổi số dư ==");
  calls = [];
  btnByText(rowByUser(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  tr = rowByUser(d, "fakeuser7");
  tr.querySelector("input[type=number]").value = "200000";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("d1. POST update-balance 1 lần, body {username fakeuser7, action set, amount 200000}",
    balCalls().length === 1 && balCalls()[0].body.username === "fakeuser7" &&
    balCalls()[0].body.action === "set" && balCalls()[0].body.amount === 200000,
    JSON.stringify(balCalls()));
  check("d2. KHÔNG gọi endpoint role",
    roleCalls().length === 0, JSON.stringify(roleCalls()));
  check("d3. toast 'Đã cập nhật fakeuser7.'",
    toasts(w).some(function(t){ return t.indexOf("Đã cập nhật fakeuser7.") !== -1; }),
    JSON.stringify(toasts(w)));
  check("d4. bảng tải lại, số dư mới 200.000",
    rowByUser(d, "fakeuser7").textContent.indexOf("200.000") !== -1,
    rowByUser(d, "fakeuser7").textContent);

  console.log("== e. chỉ đổi vai trò ==");
  calls = [];
  btnByText(rowByUser(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  tr = rowByUser(d, "fakeuser7");
  tr.querySelector("select").value = "admin";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("e1. POST role 1 lần, body {role: admin}, URL đúng fakeuser7",
    roleCalls().length === 1 && roleCalls()[0].body.role === "admin" &&
    roleCalls()[0].url.indexOf("/api/admin/users/fakeuser7/role") !== -1,
    JSON.stringify(roleCalls()));
  check("e2. KHÔNG gọi update-balance",
    balCalls().length === 0, JSON.stringify(balCalls()));
  check("e3. bảng tải lại, role mới admin",
    rowByUser(d, "fakeuser7").textContent.indexOf("admin") !== -1,
    rowByUser(d, "fakeuser7").textContent);

  console.log("== f. tự hạ cấp: dòng của chính admin đang đăng nhập ==");
  btnByText(rowByUser(d, "admin2"), "Sửa").click();
  await sleep(100);
  tr = rowByUser(d, "admin2");
  roleSel = tr.querySelector("select");
  balIn = tr.querySelector("input[type=number]");
  check("f1. select vai trò trên dòng của chính mình bị disable",
    !!roleSel && roleSel.disabled === true,
    roleSel ? "disabled=" + roleSel.disabled : "khong co select");
  check("f2. có hint không đổi được vai trò của chính mình (cạnh select hoặc usersErr)",
    (tr.querySelectorAll("td")[1].textContent.indexOf("Không thể đổi vai trò của chính mình") !== -1) ||
    (d.querySelector("#usersErr").textContent.indexOf("Không thể đổi vai trò của chính mình") !== -1),
    "o role: " + tr.querySelectorAll("td")[1].textContent + " | usersErr: " + d.querySelector("#usersErr").textContent);
  calls = [];
  roleSel.value = "user";   // ép đổi role dù select đã disable (mô phỏng can thiệp)
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("f3. Lưu khi đổi role của chính mình -> KHÔNG gọi fetch nào",
    balCalls().length === 0 && roleCalls().length === 0,
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));
  check("f4. usersErr hiện 'Không thể đổi vai trò của chính mình.'",
    d.querySelector("#usersErr").textContent.indexOf("Không thể đổi vai trò của chính mình.") !== -1,
    d.querySelector("#usersErr").textContent);
  check("f5. vẫn ở chế độ sửa sau khi bị chặn (còn nút Lưu), role backend không đổi",
    !!btnByText(rowByUser(d, "admin2"), "Lưu") &&
    users.find(function(x){ return x.username === "admin2"; }).role === "admin");
  calls = [];
  tr = rowByUser(d, "admin2");
  tr.querySelector("select").value = "admin";   // trả role về như cũ
  tr.querySelector("input[type=number]").value = "600000";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("f6. sửa riêng số dư trên dòng của mình vẫn chạy: POST update-balance 600000",
    balCalls().length === 1 && balCalls()[0].body.username === "admin2" &&
    balCalls()[0].body.amount === 600000,
    JSON.stringify(balCalls()));
  check("f7. sửa số dư dòng mình KHÔNG gọi endpoint role",
    roleCalls().length === 0, JSON.stringify(roleCalls()));
  check("f8. bảng tải lại, số dư mới 600.000, role vẫn admin",
    rowByUser(d, "admin2").textContent.indexOf("600.000") !== -1 &&
    rowByUser(d, "admin2").textContent.indexOf("admin") !== -1,
    rowByUser(d, "admin2").textContent);

  console.log("== g. backend 404 khi lưu ==");
  // Xóa fakeuser7 khỏi fake backend SAU khi bảng đã render, rồi lưu -> 404.
  btnByText(rowByUser(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  tr = rowByUser(d, "fakeuser7");
  tr.querySelector("input[type=number]").value = "123456";
  users = users.filter(function(x){ return x.username !== "fakeuser7"; });
  calls = [];
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("g1. usersErr hiện 'Không tìm thấy tài khoản web này.'",
    d.querySelector("#usersErr").textContent.indexOf("Không tìm thấy tài khoản web này.") !== -1,
    d.querySelector("#usersErr").textContent);
  check("g2. đã gọi update-balance (server trả 404), KHÔNG gọi role",
    balCalls().length === 1 && roleCalls().length === 0,
    "bal=" + JSON.stringify(balCalls()) + " role=" + JSON.stringify(roleCalls()));

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
