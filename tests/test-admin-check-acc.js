/* ============================================================================
   Test frontend — Muc Check acc + bo sung UI admin (jsdom)
   ----------------------------------------------------------------------------
   Chay:  NODE_PATH=/tmp/node_modules node tests/test-admin-check-acc.js
   (tu thu muc files/admin-page/)
   Can: jsdom (da co o /tmp/node_modules).

   Nap admin.html + admin.js THAT vao jsdom, mock fetch gia lap backend.
   Moi ma acc/username trong file nay deu la FAKE (LQ9001..., fakebuyer8),
   chi dung de test hien thi, khong phai tai khoan that.

   Kich ban:
     a. muc Check acc ton tai (input ma, nut Xem ket qua, nut Kiem tra
        ngay, thanh tien do); sidebar/theme toggle ton tai.
     b. Xem ket qua acc da check clean -> badge "Khong ban".
     c. Xem ket qua acc chua check (404 no_check) -> badge "Chua check".
     d. Xem ket qua ma khong co don (404 not_found) -> badge "Chua co don"
        + ghi chu backend chua ho tro check acc trong kho.
     e. Kiem tra ngay don cua admin: POST check-ban 202 -> poll progress
        running -> done banned -> badge "Bi ban" + ghi chu khong hoan tien.
     f. Kiem tra ngay ma khong phai don cua admin (404 order_not_found)
        -> thong bao ro gioi han, khong gia lap ket qua.
     g. Bang don da ban: loc theo ma/nguoi mua, doi thu tu sap xep,
        tai trang thai check toan bo don -> badge dung tung dong.
     h. Loc lich su dang nhap theo ket qua (that bai) khong goi API moi.
     i. admin.html/admin.js khong chua innerHTML/onclick/localStorage.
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

/* ---------- fake backend -------------------------------------------------- */
let sold = [
  { code: "LQ9001", sold_at: "2026-12-03 05:00:00", username: "fakebuyer8", price: 18000, check_status: "clean" },
  { code: "LQ9002", sold_at: "2026-12-03 06:00:00", username: null, price: 3000, check_status: null },
  { code: "LQ9003", sold_at: "2026-12-03 07:00:00", username: "fakebuyer8", price: 32000, check_status: "skipped" }
];
let hist = [
  { username: "fakeuser8", ip: "192.0.2.20", device: "Chrome 120 · Windows 10",
    user_agent: "Mozilla/5.0", success: true, created_at: "2026-12-03 05:58:08" },
  { username: "fakeuser8", ip: "192.0.2.21", device: "Safari 17 · iPhone",
    user_agent: "Mozilla/5.0", success: false, created_at: "2026-12-03 06:30:00" }
];
let calls = [];
let progressPolls = {};   // code -> so lan poll da goi
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push({ url: u, method: opts.method || "GET", body: body });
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
  if (u.indexOf("/api/admin/login-history") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, items: hist, total: hist.length }));
  if (u.indexOf("/api/music/list") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, songs: [] }));
  /* Check acc: POST chay check moi */
  let mRun = u.match(/\/api\/admin\/shop\/stock\/([^/]+)\/check-ban/);
  if (mRun && (opts.method || "GET") === "POST") {
    const code = decodeURIComponent(mRun[1]);
    if (code === "LQ9003" || code === "LQ9001") {
      progressPolls[code] = 0;
      return Promise.resolve(makeResp(202, { ok: true, code: code, check_status: "pending" }));
    }
    return Promise.resolve(makeResp(404, { ok: false, error: "account_not_found",
      message: "Khong tim thay acc nay trong kho." }));
  }
  /* Check theo khoang: POST start + GET progress + POST cancel */
  if (u.indexOf("/api/admin/shop/check-range/progress") !== -1) {
    progressPolls.range = (progressPolls.range || 0) + 1;
    if (progressPolls.range < 2)
      return Promise.resolve(makeResp(200, { ok: true, running: true,
        total: 2, done: 1, current: "LQ9002", cancelled: false,
        counts: { clean: 1, banned: 0, unknown: 0, error: 0 },
        results: [{ code: "LQ9001", result: "clean" }],
        skipped: ["LQ9004"] }));
    return Promise.resolve(makeResp(200, { ok: true, running: false,
      total: 2, done: 2, current: null, cancelled: false,
      counts: { clean: 1, banned: 1, unknown: 0, error: 0 },
      results: [{ code: "LQ9001", result: "clean" },
                { code: "LQ9002", result: "banned" }],
      skipped: ["LQ9004"] }));
  }
  if (u.indexOf("/api/admin/shop/check-range/cancel") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, cancelled: true }));
  if (u.indexOf("/api/admin/shop/check-range") !== -1 &&
      (opts.method || "GET") === "POST") {
    if (body && body.from_code === "LQ0001" && body.to_code === "LQ0200")
      return Promise.resolve(makeResp(400, { ok: false,
        error: "range_too_large", max: 100 }));
    progressPolls.range = 0;
    return Promise.resolve(makeResp(202, { ok: true, total: 2,
      skipped: ["LQ9004"], from_code: "LQ9001", to_code: "LQ9002" }));
  }
  /* Check acc: GET tien do/ket qua */
  if (u.indexOf("/api/check/progress") !== -1) {
    const m = u.match(/[?&]code=([^&]*)/);
    const code = m ? decodeURIComponent(m[1]) : "";
    if (code === "LQ9001")
      return Promise.resolve(makeResp(200, { step: "done", percent: 100,
        message: "Hoan tat", status: "done", code: code, result: "clean" }));
    if (code === "LQ9002")
      return Promise.resolve(makeResp(404, { ok: false, error: "no_check",
        message: "Don nay khong co lan kiem tra nao." }));
    if (code === "LQ9003") {
      progressPolls[code] = (progressPolls[code] || 0) + 1;
      if (progressPolls[code] < 2)
        return Promise.resolve(makeResp(200, { step: "check_ban", percent: 60,
          message: "Dang kiem tra ban", status: "running", code: code }));
      return Promise.resolve(makeResp(200, { step: "done", percent: 100,
        message: "Hoan tat", status: "done", code: code, result: "banned" }));
    }
    return Promise.resolve(makeResp(404, { ok: false, error: "not_found",
      message: "Khong tim thay don hang nay." }));
  }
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
  d.querySelector("#loginUser").value = "admin2";
  d.querySelector("#loginPass").value = "test-admin-pass";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(300);
  return { dom: dom, w: w };
}
function rows(d, outId){
  return Array.from(d.querySelectorAll("#" + outId + " tbody tr"));
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. muc Check acc + vo giao dien ton tai ==");
  check("a1. input ma + nut Xem ket qua + nut Kiem tra ngay + thanh tien do",
    !!d.querySelector("#checkCode") && !!d.querySelector("#checkViewBtn") &&
    !!d.querySelector("#checkRunBtn") && !!d.querySelector("#checkProgressWrap") &&
    !!d.querySelector("#checkOut") && !!d.querySelector("#checkErr"));
  check("a2. sidebar + nut theme + o tim kiem tong ton tai",
    !!d.querySelector("#sidebar") && !!d.querySelector("#themeBtn") &&
    !!d.querySelector("#globalSearch") && !!d.querySelector("#sidebarBtn"));
  check("a3. bang don da ban co 3 dong, moi nhat (LQ9003) o tren",
    rows(d, "soldOut").length === 3 &&
    rows(d, "soldOut")[0].textContent.indexOf("LQ9003") !== -1,
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));

  console.log("== b. Xem ket qua acc clean ==");
  d.querySelector("#checkCode").value = "LQ9001";
  d.querySelector("#checkViewBtn").click();
  await sleep(300);
  check("b1. hien badge Khong ban + ma acc",
    d.querySelector("#checkOut").textContent.indexOf("LQ9001") !== -1 &&
    d.querySelector("#checkOut").textContent.indexOf("Không ban") !== -1,
    d.querySelector("#checkOut").textContent);
  check("b2. dong LQ9001 trong bang don da ban cap nhat badge Khong ban",
    rows(d, "soldOut").some(function(tr){
      return tr.textContent.indexOf("LQ9001") !== -1 &&
             tr.textContent.indexOf("Không ban") !== -1;
    }),
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));

  console.log("== c. Xem ket qua acc chua check (no_check) ==");
  d.querySelector("#checkCode").value = "LQ9002";
  d.querySelector("#checkViewBtn").click();
  await sleep(300);
  check("c1. hien badge Chua check",
    d.querySelector("#checkOut").textContent.indexOf("Chưa check") !== -1,
    d.querySelector("#checkOut").textContent);

  console.log("== d. Ma khong co don (not_found) ==");
  d.querySelector("#checkCode").value = "LQ9999";
  d.querySelector("#checkViewBtn").click();
  await sleep(300);
  check("d1. hien badge Chua co don + ghi chu bam Kiem tra ngay",
    d.querySelector("#checkOut").textContent.indexOf("Chưa có đơn") !== -1 &&
    d.querySelector("#checkOut").textContent.indexOf("Kiểm tra ngay") !== -1,
    d.querySelector("#checkOut").textContent);

  console.log("== e. Kiem tra ngay don cua admin -> poll -> banned ==");
  calls = [];
  d.querySelector("#checkCode").value = "LQ9003";
  d.querySelector("#checkRunBtn").click();
  await sleep(1600);
  check("e1. da POST /api/admin/shop/stock/LQ9003/check-ban",
    calls.some(function(c){
      return c.method === "POST" && c.url.indexOf("/api/admin/shop/stock/LQ9003/check-ban") !== -1;
    }), JSON.stringify(calls));
  check("e2. poll progress toi khi done, hien badge Bi ban",
    d.querySelector("#checkOut").textContent.indexOf("Bị ban") !== -1,
    d.querySelector("#checkOut").textContent);
  check("e3. ghi chu check tay khong hoan tien",
    d.querySelector("#checkOut").textContent.indexOf("không hoàn tiền") !== -1,
    d.querySelector("#checkOut").textContent);
  check("e4. thanh tien do an sau khi xong",
    d.querySelector("#checkProgressWrap").classList.contains("hidden"));

  console.log("== f. Kiem tra ngay ma khong ton tai trong kho ==");
  d.querySelector("#checkCode").value = "LQ9999";
  d.querySelector("#checkRunBtn").click();
  await sleep(300);
  check("f1. bao ro khong tim thay acc trong kho, khong gia lap ket qua",
    d.querySelector("#checkErr").textContent.indexOf("Không tìm thấy acc LQ9999 trong kho") !== -1,
    d.querySelector("#checkErr").textContent);
  check("f2. cot Gia hien dung dinh dang VND (32.000d dong LQ9003)",
    rows(d, "soldOut").some(function(tr){
      return tr.textContent.indexOf("LQ9003") !== -1 &&
             tr.textContent.indexOf("32.000đ") !== -1;
    }),
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));
  check("f3. badge check lay san tu check_status cua API (LQ9001 Khong ban)",
    rows(d, "soldOut").some(function(tr){
      return tr.textContent.indexOf("LQ9001") !== -1 &&
             tr.textContent.indexOf("Không ban") !== -1;
    }),
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));

  console.log("== g. Bang don da ban: loc, sap xep, tai trang thai check ==");
  d.querySelector("#soldSearch").value = "fakebuyer8";
  d.querySelector("#soldSearch").dispatchEvent(new w.Event("input", { bubbles: true }));
  await sleep(100);
  check("g1. loc theo nguoi mua con 2 dong",
    rows(d, "soldOut").length === 2,
    "tim thay " + rows(d, "soldOut").length + " dong");
  d.querySelector("#soldSearch").value = "";
  d.querySelector("#soldSearch").dispatchEvent(new w.Event("input", { bubbles: true }));
  await sleep(100);
  d.querySelector("#soldSortBtn").click();
  await sleep(100);
  check("g2. doi sap xep: cu nhat (LQ9001) len tren",
    rows(d, "soldOut")[0].textContent.indexOf("LQ9001") !== -1,
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));
  d.querySelector("#soldSortBtn").click();
  await sleep(100);
  check("g3. doi lai: moi nhat (LQ9003) len tren",
    rows(d, "soldOut")[0].textContent.indexOf("LQ9003") !== -1,
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));
  d.querySelector("#soldCheckAllBtn").click();
  await sleep(600);
  check("g4. tai trang thai check: LQ9002 hien Chua check, LQ9003 hien Bi ban",
    rows(d, "soldOut").some(function(tr){
      return tr.textContent.indexOf("LQ9002") !== -1 &&
             tr.textContent.indexOf("Chưa check") !== -1;
    }) &&
    rows(d, "soldOut").some(function(tr){
      return tr.textContent.indexOf("LQ9003") !== -1 &&
             tr.textContent.indexOf("Bị ban") !== -1;
    }),
    rows(d, "soldOut").map(function(tr){ return tr.textContent; }).join(" // "));

  console.log("== h. Loc lich su dang nhap theo ket qua ==");
  calls = [];
  d.querySelector("#histFilterFail").click();
  await sleep(100);
  check("h1. chi con 1 dong that bai, khong goi API moi",
    rows(d, "loginHistOut").length === 1 &&
    rows(d, "loginHistOut")[0].textContent.indexOf("Thất bại") !== -1 &&
    calls.length === 0,
    rows(d, "loginHistOut").map(function(tr){ return tr.textContent; }).join(" // "));
  d.querySelector("#histFilterAll").click();
  await sleep(100);
  check("h2. ve Tat ca: du 2 dong",
    rows(d, "loginHistOut").length === 2,
    "tim thay " + rows(d, "loginHistOut").length + " dong");

  console.log("== j. Check theo khoang ma ==");
  check("j1. co o tu ma/den ma + nut check khoang + nut dung",
    !!d.querySelector("#rangeFrom") && !!d.querySelector("#rangeTo") &&
    !!d.querySelector("#rangeStartBtn") && !!d.querySelector("#rangeStopBtn"));
  d.querySelector("#rangeFrom").value = "LQ0001";
  d.querySelector("#rangeTo").value = "LQ0200";
  d.querySelector("#rangeStartBtn").click();
  await sleep(300);
  check("j2. khoang qua lon -> bao loi toi da 100 acc",
    d.querySelector("#rangeErr").textContent.indexOf("tối đa 100 acc") !== -1,
    d.querySelector("#rangeErr").textContent);
  calls = [];
  d.querySelector("#rangeFrom").value = "LQ9001";
  d.querySelector("#rangeTo").value = "LQ9002";
  d.querySelector("#rangeStartBtn").click();
  await sleep(2600);
  check("j3. da POST /api/admin/shop/check-range dung from/to",
    calls.some(function(c){
      return c.method === "POST" &&
        c.url.indexOf("/api/admin/shop/check-range") !== -1 &&
        c.body && c.body.from_code === "LQ9001" && c.body.to_code === "LQ9002";
    }), JSON.stringify(calls));
  check("j4. hien tong ket + bang ket qua 2 acc + bo qua 1 ma",
    d.querySelector("#rangeOut").textContent.indexOf("Đã check 2/2") !== -1 &&
    d.querySelector("#rangeOut").textContent.indexOf("Bỏ qua 1 mã") !== -1 &&
    rows(d, "rangeOut").length === 2 &&
    d.querySelector("#rangeOut").textContent.indexOf("Bị ban") !== -1,
    d.querySelector("#rangeOut").textContent);
  check("j5. thanh tien do 100% + nut dung an khi xong",
    d.querySelector("#rangeProgressBar").style.width === "100%" &&
    d.querySelector("#rangeStopBtn").classList.contains("hidden"));

  console.log("== i. khong dung innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("i. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("i. admin.html không chứa '" + bad + "'", adminHtmlSrc.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
