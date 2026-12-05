/* ============================================================================
   Test frontend — Lich su dang nhap + ten nguoi mua trong don da ban (jsdom)
   ----------------------------------------------------------------------------
   Chay:  NODE_PATH=/tmp/node_modules node tests/test-login-history.js
   (tu thu muc files/admin-page/)
   Can: jsdom (da co o /tmp/node_modules).

   Nap admin.html + admin.js THAT tu files/admin-page/ vao jsdom, mock fetch
   de gia lap backend. Moi username trong file nay deu la FAKE
   (fakeuser7, fakeadmin7, fakebuyer7, ...), chi dung de test hien thi,
   khong phai tai khoan that.

   Kich ban:
     a. section Lich su dang nhap ton tai (input loc, nut Loc, nut Lam moi,
        div output); loadDash tu tai lich su (khong can bam nut).
     b. bang hien du 5 cot (Tai khoan | Thoi gian | IP | Thiet bi | Ket qua),
        du 3 dong; gio UTC "2026-12-03 05:58:08" hien thanh gio VN
        "2026-12-03 12:58:08" (fmtTime +07); dong that bai hien "That bai",
        dong thanh cong hien "Thanh cong".
     c. loc theo username: go "fakeuser7" + bam Loc -> API duoc goi voi
        ?username=fakeuser7, bang chi con 2 dong cua fakeuser7.
     d. bam Lam moi -> o loc bi xoa, API goi lai khong co username, bang
        ve du 3 dong.
     e. loc username khong co lich su -> hien thong bao rong, khong vo trang.
     f. bang Don da ban co cot "Nguoi mua" + moi nhat o tren (API tra
        cu-truoc, frontend sort giam dan theo sold_at): dong LQ9002
        (ban sau, username null) o tren hien "—", dong LQ9001 hien
        fakebuyer7; gio ban van doi sang gio VN.
     g. admin.html/admin.js khong chua innerHTML/onclick/localStorage.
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
let hist = [
  { username: "fakeuser7", ip: "192.0.2.10", device: "Chrome 120 · Windows 10",
    user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0",
    success: true, created_at: "2026-12-03 05:58:08" },
  { username: "fakeuser7", ip: "192.0.2.11", device: "Safari 17 · iPhone",
    user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) Version/17.1 Safari/604.1",
    success: false, created_at: "2026-12-03 06:30:00" },
  { username: "fakeadmin7", ip: "203.0.113.5", device: "Chrome 120 · Android",
    user_agent: "Mozilla/5.0 (Linux; Android 13) Chrome/120.0.6099.144",
    success: true, created_at: "2026-12-02 15:00:00" }
];
let sold = [
  { code: "LQ9001", sold_at: "2026-12-03 05:00:00", username: "fakebuyer7" },
  { code: "LQ9002", sold_at: "2026-12-03 06:00:00", username: null }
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
    return Promise.resolve(makeResp(200, { ok: true, count: sold.length, sold: sold }));
  if (u.indexOf("/api/admin/login-history") !== -1){
    const m = u.match(/[?&]username=([^&]*)/);
    const name = m ? decodeURIComponent(m[1]) : "";
    const items = name ? hist.filter(function(x){ return x.username === name; }) : hist.slice();
    return Promise.resolve(makeResp(200, { ok: true, items: items, total: items.length }));
  }
  if (u.indexOf("/api/music/list") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, songs: [] }));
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
function histCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/login-history") !== -1; });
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
function rows(d, outId){
  return Array.from(d.querySelectorAll("#" + outId + " tbody tr"));
}
function heads(d, outId){
  return Array.from(d.querySelectorAll("#" + outId + " thead th")).map(function(t){ return t.textContent.trim(); }).join("|");
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. section Lich su dang nhap ton tai, loadDash tu tai ==");
  check("a1. dang nhap fake thanh cong, bang dieu khien hien",
    d.querySelector("#dashSec").classList.contains("hidden") === false);
  check("a2. input loc + nut Loc + nut Lam moi + div output ton tai",
    !!d.querySelector("#loginHistUser") && !!d.querySelector("#loginHistFilterBtn") &&
    !!d.querySelector("#loginHistRefreshBtn") && !!d.querySelector("#loginHistOut"));
  check("a3. loadDash da goi GET /api/admin/login-history?limit=100 (khong username)",
    histCalls().length >= 1 && histCalls()[0].url.indexOf("limit=100") !== -1 &&
    histCalls()[0].url.indexOf("username=") === -1,
    JSON.stringify(histCalls()));

  console.log("== b. bang lich su: du cot, du dong, gio VN, ket qua ==");
  check("b1. tieu de du 5 cot: Tai khoan|Thoi gian|IP|Thiet bi|Ket qua",
    heads(d, "loginHistOut") === "Tài khoản|Thời gian|IP|Thiết bị|Kết quả",
    heads(d, "loginHistOut"));
  check("b2. bang hien du 3 dong lich su",
    rows(d, "loginHistOut").length === 3, "tim thay " + rows(d, "loginHistOut").length + " dong");
  check("b3. gio UTC 2026-12-03 05:58:08 hien thanh gio VN 2026-12-03 12:58:08",
    rows(d, "loginHistOut")[0].textContent.indexOf("2026-12-03 12:58:08") !== -1,
    rows(d, "loginHistOut")[0].textContent);
  check("b4. dong 1: fakeuser7, IP 192.0.2.10, Chrome 120 · Windows 10, Thanh cong",
    rows(d, "loginHistOut")[0].textContent.indexOf("fakeuser7") !== -1 &&
    rows(d, "loginHistOut")[0].textContent.indexOf("192.0.2.10") !== -1 &&
    rows(d, "loginHistOut")[0].textContent.indexOf("Chrome 120 · Windows 10") !== -1 &&
    rows(d, "loginHistOut")[0].textContent.indexOf("Thành công") !== -1,
    rows(d, "loginHistOut")[0].textContent);
  check("b5. dong 2 (that bai): Safari 17 · iPhone, gio 13:30:00, hien 'That bai'",
    rows(d, "loginHistOut")[1].textContent.indexOf("Safari 17 · iPhone") !== -1 &&
    rows(d, "loginHistOut")[1].textContent.indexOf("2026-12-03 13:30:00") !== -1 &&
    rows(d, "loginHistOut")[1].textContent.indexOf("Thất bại") !== -1,
    rows(d, "loginHistOut")[1].textContent);
  check("b6. dong 3: fakeadmin7, gio VN 2026-12-02 22:00:00",
    rows(d, "loginHistOut")[2].textContent.indexOf("fakeadmin7") !== -1 &&
    rows(d, "loginHistOut")[2].textContent.indexOf("2026-12-02 22:00:00") !== -1,
    rows(d, "loginHistOut")[2].textContent);

  console.log("== c. loc theo username ==");
  calls = [];
  d.querySelector("#loginHistUser").value = "fakeuser7";
  d.querySelector("#loginHistFilterBtn").click();
  await sleep(300);
  check("c1. API duoc goi voi ?username=fakeuser7",
    histCalls().length === 1 && histCalls()[0].url.indexOf("username=fakeuser7") !== -1,
    JSON.stringify(histCalls()));
  check("c2. bang chi con 2 dong cua fakeuser7",
    rows(d, "loginHistOut").length === 2 &&
    rows(d, "loginHistOut").every(function(tr){ return tr.textContent.indexOf("fakeuser7") !== -1; }),
    "tim thay " + rows(d, "loginHistOut").length + " dong");

  console.log("== d. Lam moi ==");
  calls = [];
  d.querySelector("#loginHistRefreshBtn").click();
  await sleep(300);
  check("d1. o loc bi xoa sau khi bam Lam moi",
    d.querySelector("#loginHistUser").value === "",
    JSON.stringify(d.querySelector("#loginHistUser").value));
  check("d2. API goi lai khong co username",
    histCalls().length === 1 && histCalls()[0].url.indexOf("username=") === -1,
    JSON.stringify(histCalls()));
  check("d3. bang ve du 3 dong",
    rows(d, "loginHistOut").length === 3, "tim thay " + rows(d, "loginHistOut").length + " dong");

  console.log("== e. loc username khong co lich su ==");
  d.querySelector("#loginHistUser").value = "khong-co-ai";
  d.querySelector("#loginHistFilterBtn").click();
  await sleep(300);
  check("e1. hien thong bao rong (khong vo trang, khong co bang)",
    d.querySelector("#loginHistOut").textContent.indexOf("Không có lần đăng nhập nào") !== -1 &&
    rows(d, "loginHistOut").length === 0,
    d.querySelector("#loginHistOut").textContent);
  d.querySelector("#loginHistRefreshBtn").click();
  await sleep(300);

  console.log("== f. bang Don da ban co cot Nguoi mua ==");
  check("f1. tieu de du 3 cot: Ma acc|Nguoi mua|Thoi gian ban",
    heads(d, "soldOut") === "Mã acc|Người mua|Giá|Thời gian bán|Trạng thái check|",
    heads(d, "soldOut"));
  check("f2. bang hien du 2 dong don da ban",
    rows(d, "soldOut").length === 2, "tim thay " + rows(d, "soldOut").length + " dong");
  check("f3. moi nhat o tren: dong dau la LQ9002 (ban 06:00 UTC) truoc LQ9001 (05:00 UTC), du API tra cu-truoc",
    rows(d, "soldOut")[0].textContent.indexOf("LQ9002") !== -1 &&
    rows(d, "soldOut")[1].textContent.indexOf("LQ9001") !== -1,
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));
  check("f4. dong LQ9001 hien nguoi mua fakebuyer7 + gio VN 2026-12-03 12:00:00",
    rows(d, "soldOut")[1].textContent.indexOf("LQ9001") !== -1 &&
    rows(d, "soldOut")[1].textContent.indexOf("fakebuyer7") !== -1 &&
    rows(d, "soldOut")[1].textContent.indexOf("2026-12-03 12:00:00") !== -1,
    rows(d, "soldOut")[1].textContent);
  check("f5. dong LQ9002 (username null) hien '—' thay vi rong, gio VN 13:00:00",
    rows(d, "soldOut")[0].textContent.indexOf("LQ9002") !== -1 &&
    rows(d, "soldOut")[0].textContent.indexOf("—") !== -1 &&
    rows(d, "soldOut")[0].textContent.indexOf("2026-12-03 13:00:00") !== -1,
    rows(d, "soldOut")[0].textContent);

  console.log("== g. khong dung innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("g. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("g. admin.html không chứa '" + bad + "'", adminHtmlSrc.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
