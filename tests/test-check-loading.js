/* ============================================================================
   Test — Man hinh cho kiem tra ban acc (check-loading.js + loading.html)
   ----------------------------------------------------------------------------
   Chay:  NODE_PATH=/tmp/node_modules node tests/test-check-loading.js
   (tu thu muc files/store-upgrade/)

   Kich ban:
     1. helper thuan: shouldAutoCheck / verdictOf / stepFromPercent /
        clampPct / progressUrl.
     2. probeCheck: 200 running|done -> co check; 404 / loi mang -> khong.
     3. startManualCheck: 202 -> bat dau; 409 -> da chay roi (van mo
        modal); 500 / loi mang -> khong bat dau duoc.
     4. modal DOM (jsdom, fetch gia lap): clean / banned (buy + manual) /
        unknown / error / nut Bo qua / dong ngoai (X/nen/Esc) / timeout
        5 phut (doi timeoutMs ngan) / nut Kiem tra lai (retry).
     5. theme: check-loading.css chi dung bien theme cua store (khong co
        mau Teal Studio / Design System cung); loading.html roi: ?theme=,
        localStorage anhdev_theme, su kien storage doi theme theo tab store.
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const chkJs = fs.readFileSync(path.join(ROOT, "assets/check-loading.js"), "utf8");
const chkCss = fs.readFileSync(path.join(ROOT, "assets/check-loading.css"), "utf8");
const loadingHtml = fs.readFileSync(
  path.join(__dirname, "..", "..", "check-ban", "loading.html"), "utf8");

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}

/* fetch gia lap cho modal: hang doi progress tra theo thu tu goi;
   het hang thi lap lai phan tu cuoi (check van dang chay). */
let progressQueue = [];
let progressCalls = 0;
let startMode = "ok"; // ok (202) | already (409 check_in_progress) | fail (500) | rate (429) | disabled (503) | network
let startCalls = 0;
let startAuth = "";
function stubFetch(url, opts){
  const u = String(url);
  if (u.indexOf("/api/shop/orders/") !== -1 && u.indexOf("/check-ban") !== -1){
    startCalls++;
    startAuth = (opts.headers && opts.headers.Authorization) || "";
    if (startMode === "network") return Promise.reject(new TypeError("Failed to fetch"));
    if (startMode === "already") return Promise.resolve(makeResp(409, { ok: false, error: "check_in_progress" }));
    if (startMode === "fail") return Promise.resolve(makeResp(500, { ok: false, error: "server_error" }));
    if (startMode === "rate") return Promise.resolve(makeResp(429, { ok: false, error: "rate_limited" }));
    if (startMode === "disabled") return Promise.resolve(makeResp(503, { ok: false, error: "checker_disabled" }));
    return Promise.resolve(makeResp(202, { ok: true, code: "LQ9001", check_status: "pending" }));
  }
  if (u.indexOf("/api/check/progress") !== -1){
    progressCalls++;
    const next = progressQueue.length > 1 ? progressQueue.shift() : progressQueue[0];
    if (!next) return Promise.resolve(makeResp(404, { ok: false, error: "not_found" }));
    if (next === "network") return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(makeResp(next.status || 200, next.body));
  }
  return Promise.resolve(makeResp(404, { ok: false, error: "not found: " + u }));
}
function running(step, pct){ return { status: 200, body: { step: step, percent: pct, message: "dang chay", status: "running", code: "LQ0275" } }; }
function done(result){ return { status: 200, body: { step: "done", percent: 100, message: "xong", status: "done", code: "LQ0275", result: result } }; }
function errResp(){ return { status: 200, body: { step: "login", percent: 30, message: "Loi mang roi", status: "error", code: "LQ0275", error: "Loi mang roi" } }; }

function makePage(){
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = stubFetch;
  w.ANHDEV_BACKEND_URL = "https://api.test.local";
  dom.window.eval(chkJs);
  return { dom: dom, w: w, C: w.CheckLoading };
}
function modalText(w, sel){
  const el = w.document.querySelector(sel);
  return el ? el.textContent : "";
}
async function waitFor(w, fn, timeoutMs){
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 5000)){
    if (fn()) return true;
    await sleep(100);
  }
  return fn();
}

(async function(){
  console.log("== 1. helper thuan ==");
  const p0 = makePage();
  const C = p0.C;
  check("1a. shouldAutoCheck: detail = true (backend chi kick-off kind=info)",
    C.shouldAutoCheck({ api: true, code: "LQ1", cat: "detail" }));
  check("1b. shouldAutoCheck: white / random-tele / random-lq / pack / product = false",
    !C.shouldAutoCheck({ api: true, code: "LQ1", cat: "white" })
    && !C.shouldAutoCheck({ api: true, code: "LQ1", cat: "random-tele" })
    && !C.shouldAutoCheck({ api: true, code: "LQ1", cat: "random-lq" })
    && !C.shouldAutoCheck({ api: false, code: null, cat: "random-tele", kind: "pack" })
    && !C.shouldAutoCheck({ api: true, code: null, cat: "products", kind: "product" })
    && !C.shouldAutoCheck(null) && !C.shouldAutoCheck({}));
  check("1c. verdictOf: result thang + banned boolean",
    C.verdictOf({ result: "banned" }) === "banned"
    && C.verdictOf({ result: "clean" }) === "clean"
    && C.verdictOf({ result: "unknown" }) === "unknown"
    && C.verdictOf({ banned: true }) === "banned"
    && C.verdictOf({ banned: false }) === "clean"
    && C.verdictOf({}) === "unknown" && C.verdictOf(null) === "unknown");
  check("1d. stepFromPercent: 0/14->0, 15->1, 45->2, 75->3, 100->4",
    C.stepFromPercent(0) === 0 && C.stepFromPercent(14) === 0
    && C.stepFromPercent(15) === 1 && C.stepFromPercent(44) === 1
    && C.stepFromPercent(45) === 2 && C.stepFromPercent(74) === 2
    && C.stepFromPercent(75) === 3 && C.stepFromPercent(99) === 3
    && C.stepFromPercent(100) === 4);
  check("1e. clampPct: -5->0, 150->100, NaN->0, '42'->42",
    C.clampPct(-5) === 0 && C.clampPct(150) === 100
    && C.clampPct(NaN) === 0 && C.clampPct("42") === 42);
  check("1f. progressUrl dung ANHDEV_BACKEND_URL, cat dau / thua",
    C.progressUrl("LQ0275") === "https://api.test.local/api/check/progress?code=LQ0275");
  p0.w.ANHDEV_BACKEND_URL = "";
  check("1g. progressUrl khong co backend -> duong dan tuong doi",
    C.progressUrl("LQ0275") === "/api/check/progress?code=LQ0275");
  p0.dom.window.close();

  console.log("== 2. probeCheck ==");
  const p2 = makePage();
  progressQueue = [running("login", 30)];
  check("2a. probe 200 running -> available:true",
    (await p2.C.probeCheck("LQ0275")).available === true);
  progressQueue = [done("clean")];
  check("2b. probe 200 done -> available:true",
    (await p2.C.probeCheck("LQ0275")).available === true);
  progressQueue = [];
  check("2c. probe 404 -> available:false",
    (await p2.C.probeCheck("LQ0275")).available === false);
  progressQueue = ["network"];
  check("2d. probe loi mang -> available:false",
    (await p2.C.probeCheck("LQ0275")).available === false);
  p2.dom.window.close();

  console.log("== 3. startManualCheck ==");
  const p3 = makePage();
  startMode = "ok"; startCalls = 0; startAuth = "";
  let r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3a. start 202 -> started:true, already:false + gui Authorization Bearer",
    r3.started === true && r3.already === false
    && startAuth === "Bearer jwt-webbuyer" && startCalls === 1);
  startMode = "already";
  r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3b. start 409 check_in_progress -> started:true, already:true (van mo modal)",
    r3.started === true && r3.already === true);
  startMode = "fail";
  r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3c. start 500 -> started:false, reason server_error", r3.started === false && r3.reason === "server_error");
  startMode = "rate";
  r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3d. start 429 -> started:false, reason rate_limited", r3.started === false && r3.reason === "rate_limited");
  startMode = "disabled";
  r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3e. start 503 -> started:false, reason checker_disabled", r3.started === false && r3.reason === "checker_disabled");
  startMode = "network";
  r3 = await p3.C.startManualCheck("LQ9001", "jwt-webbuyer");
  check("3f. start loi mang -> started:false, reason network", r3.started === false && r3.reason === "network");
  p3.dom.window.close();

  console.log("== 4. modal DOM: clean (buy) ==");
  const p4 = makePage();
  progressQueue = [running("login", 30), running("check_ban", 60), done("clean")];
  let done4 = null, skip4 = false;
  p4.C.open({ code: "LQ0275", mode: "buy",
    onDone: function(v){ done4 = v; }, onSkip: function(){ skip4 = true; } });
  check("4a. mo modal: class open + nut Bo qua hien",
    p4.C.isOpen() && p4.w.document.querySelector("#chkSkip").classList.contains("show"));
  await waitFor(p4.w, function(){ return modalText(p4.w, "#chkTitle") === "Tài khoản an toàn"; });
  check("4b. clean -> tieu de 'Tài khoản an toàn' + banner KHONG BAN",
    modalText(p4.w, "#chkTitle") === "Tài khoản an toàn"
    && modalText(p4.w, "#chkResult").indexOf("KHÔNG BAN") !== -1);
  check("4c. clean (buy) -> nut chinh 'Xem tài khoản ngay', khong co nut phu",
    modalText(p4.w, "#chkBtnPrimary") === "Xem tài khoản ngay"
    && p4.w.document.querySelector("#chkBtnSecondary").style.display === "none");
  check("4d. thanh tien do 100%", p4.w.document.querySelector("#chkPctText").textContent === "100%");
  p4.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(100);
  check("4e. bam nut chinh -> onDone('clean') + modal dong",
    done4 === "clean" && !p4.C.isOpen() && skip4 === false);
  p4.dom.window.close();

  console.log("== 5. modal DOM: banned (buy vs manual) ==");
  const p5 = makePage();
  progressQueue = [running("login", 30), done("banned")];
  let done5 = null;
  p5.C.open({ code: "LQ0275", mode: "buy", onDone: function(v){ done5 = v; } });
  await waitFor(p5.w, function(){ return modalText(p5.w, "#chkTitle") === "Tài khoản đã bị ban"; });
  check("5a. banned (buy) -> banner 'Đã hoàn tiền' + nut 'Đã hiểu'",
    modalText(p5.w, "#chkResult").indexOf("Đã hoàn tiền") !== -1
    && modalText(p5.w, "#chkBtnPrimary") === "Đã hiểu");
  p5.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(100);
  check("5b. bam 'Đã hiểu' -> onDone('banned')", done5 === "banned");
  p5.dom.window.close();
  const p5b = makePage();
  progressQueue = [done("banned")];
  p5b.C.open({ code: "LQ9001", mode: "manual" });
  await waitFor(p5b.w, function(){ return modalText(p5b.w, "#chkTitle") === "Tài khoản đã bị ban"; });
  check("5c. banned (manual) -> ghi ro 'không được hoàn tiền', nut 'Đóng'",
    modalText(p5b.w, "#chkResult").indexOf("không được hoàn tiền") !== -1
    && modalText(p5b.w, "#chkBtnPrimary") === "Đóng");
  p5b.dom.window.close();

  console.log("== 6. modal DOM: unknown / error + Kiem tra lai ==");
  const p6 = makePage();
  progressQueue = [done("unknown")];
  let done6 = null;
  p6.C.open({ code: "LQ0275", mode: "buy", onDone: function(v){ done6 = v; } });
  await waitFor(p6.w, function(){ return modalText(p6.w, "#chkTitle") === "Chưa xác định được"; });
  check("6a. unknown -> banner vang + nut phu 'Kiểm tra lại'",
    modalText(p6.w, "#chkResult").indexOf("CHƯA XÁC ĐỊNH") !== -1
    && modalText(p6.w, "#chkBtnSecondary") === "Kiểm tra lại");
  progressQueue = [running("login", 30)];
  p6.w.document.querySelector("#chkBtnSecondary").click();
  await sleep(200);
  check("6b. bam 'Kiểm tra lại' -> quay ve trang thai dang chay + nut Bo qua lai hien",
    modalText(p6.w, "#chkTitle").indexOf("Đang kiểm tra") === 0
    && p6.w.document.querySelector("#chkSkip").classList.contains("show"));
  p6.C.close(true);
  progressQueue = [errResp()];
  let done6e = null;
  p6.C.open({ code: "LQ0275", mode: "buy", onDone: function(v){ done6e = v; } });
  await waitFor(p6.w, function(){ return modalText(p6.w, "#chkTitle") === "Không kiểm tra được"; });
  check("6c. error -> tieu de 'Không kiểm tra được' + nut phu 'Kiểm tra lại'",
    modalText(p6.w, "#chkResult").indexOf("LỖI KIỂM TRA") !== -1
    && modalText(p6.w, "#chkBtnSecondary") === "Kiểm tra lại");
  p6.w.document.querySelector("#chkBtnPrimary").click();
  await sleep(100);
  check("6d. error (buy) -> nut chinh ve xem acc, onDone('error')", done6e === "error");
  p6.dom.window.close();

  console.log("== 7. modal DOM: Bo qua + dong ngoai + timeout ==");
  const p7 = makePage();
  progressQueue = [running("login", 30)];
  let skip7 = false, done7 = null;
  p7.C.open({ code: "LQ0275", mode: "buy",
    onSkip: function(){ skip7 = true; }, onDone: function(v){ done7 = v; } });
  p7.w.document.querySelector("#chkBtnSkip").click();
  await sleep(100);
  check("7a. bam 'Bỏ qua, xem acc ngay' -> onSkip + modal dong, khong onDone",
    skip7 === true && done7 === null && !p7.C.isOpen());
  progressQueue = [running("login", 30)];
  let skip7b = false;
  p7.C.open({ code: "LQ0275", mode: "buy", onSkip: function(){ skip7b = true; } });
  await sleep(200);
  p7.w.document.querySelector("#checkModal").classList.remove("open"); // gia lap X / bam nen / Esc
  await sleep(300);
  check("7b. dong ngoai giua chung (buy) -> coi nhu Bo qua (onSkip)",
    skip7b === true && !p7.C.getState().active);
  progressQueue = [running("login", 30)];
  let timeout7 = false;
  p7.C.open({ code: "LQ0275", mode: "buy", timeoutMs: 200,
    onTimeout: function(){ timeout7 = true; } });
  await waitFor(p7.w, function(){ return modalText(p7.w, "#chkTitle") === "Kiểm tra quá lâu"; }, 6000);
  check("7c. poll treo qua timeoutMs -> trang thai 'Kiểm tra quá lâu' + onTimeout",
    modalText(p7.w, "#chkTitle") === "Kiểm tra quá lâu" && timeout7 === true);
  check("7d. timeout -> co nut 'Thử lại' + 'Bỏ qua, xem acc ngay'",
    modalText(p7.w, "#chkBtnPrimary") === "Thử lại"
    && modalText(p7.w, "#chkBtnSecondary") === "Bỏ qua, xem acc ngay");
  p7.dom.window.close();

  console.log("== 8. theme: CSS modal + loading.html roi ==");
  check("8a. check-loading.css dung bien theme store (wine/gold/ink/surface)",
    chkCss.indexOf("var(--wine)") !== -1 && chkCss.indexOf("var(--gold)") !== -1
    && chkCss.indexOf("var(--ink)") !== -1 && chkCss.indexOf("var(--surface") !== -1);
  check("8b. check-loading.css KHONG co mau cung Teal Studio / Design System",
    chkCss.indexOf("#008080") === -1 && chkCss.indexOf("#6a5acd") === -1
    && chkCss.indexOf("#ff7f50") === -1 && chkCss.indexOf("#09090B") === -1
    && chkCss.indexOf("#FF5A1F") === -1);
  check("8c. check-loading.css co breakpoint 480px (390px) + modal max-width 480px",
    chkCss.indexOf("@media (max-width: 480px)") !== -1
    && chkCss.indexOf("#checkModal .modal { max-width: 480px; }") !== -1);
  check("8d. loading.html roi dung palette store (emerald dark / kem light)",
    loadingHtml.indexOf("--wine: #10b981") !== -1
    && loadingHtml.indexOf("--wine: #0c4a3b") !== -1
    && loadingHtml.indexOf("--bg: #090d0c") !== -1
    && loadingHtml.indexOf("--bg: #f6f4ee") !== -1);
  check("8e. loading.html roi KHONG con mau Teal Studio, co timeout 5 phut + skip",
    loadingHtml.indexOf("#008080") === -1 && loadingHtml.indexOf("#6a5acd") === -1
    && loadingHtml.indexOf("POLL_TIMEOUT_MS = 300000") !== -1
    && loadingHtml.indexOf('id="skipWrap"') !== -1
    && loadingHtml.indexOf('addEventListener("storage"') !== -1);

  // Trang loading.html roi chay that trong jsdom (script inline).
  function loadStandalone(url, savedTheme){
    const dom = new JSDOM(loadingHtml, { url: url, runScripts: "dangerously",
      pretendToBeVisual: true,
      beforeParse: function(w){
        w.matchMedia = function(){ return { matches: false, media: "", addEventListener: function(){}, removeEventListener: function(){} }; };
        if (savedTheme) w.localStorage.setItem("anhdev_theme", savedTheme);
      } });
    return dom;
  }
  const d8a = loadStandalone("https://x/loading.html?theme=light", null);
  check("8f. loading.html ?theme=light -> data-theme light",
    d8a.window.document.documentElement.getAttribute("data-theme") === "light");
  d8a.window.close();
  const d8b = loadStandalone("https://x/loading.html?theme=dark", "light");
  check("8g. loading.html ?theme=dark thang localStorage light",
    d8b.window.document.documentElement.getAttribute("data-theme") === "dark");
  d8b.window.close();
  const d8c = loadStandalone("https://x/loading.html", "dark");
  check("8h. loading.html khong co ?theme -> doc localStorage anhdev_theme=dark",
    d8c.window.document.documentElement.getAttribute("data-theme") === "dark");
  d8c.window.localStorage.setItem("anhdev_theme", "light");
  const ev = new d8c.window.Event("storage");
  ev.key = "anhdev_theme";
  d8c.window.dispatchEvent(ev);
  check("8i. su kien storage (doi theme o tab store) -> doi theo sang light",
    d8c.window.document.documentElement.getAttribute("data-theme") === "light");
  d8c.window.close();
  const d8d = loadStandalone("https://x/loading.html?demo=1&code=LQ0275", null);
  await sleep(300);
  check("8j. demo=1: chay gia lap, nut Bo qua hien, tieu de co ma acc",
    d8d.window.document.querySelector("#skipWrap").classList.contains("show")
    && d8d.window.document.querySelector("#title").textContent.indexOf("LQ0275") !== -1);
  d8d.window.close();

  console.log("\nKET QUA: " + pass + " PASS, " + fail + " FAIL");
  if (failures.length) console.log("FAILURES: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})();
