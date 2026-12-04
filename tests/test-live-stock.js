/* ============================================================================
   Test frontend — Kho live tu backend (GET /api/shop/stock) + fallback
   ve stock.json tinh [2026-11-29]
   ----------------------------------------------------------------------------
   Chay:  NODE_PATH=/tmp/node_modules node tests/test-live-stock.js
   (tu thu muc files/store-upgrade/)
   Can: jsdom (da co o /tmp/node_modules), stock.json that o
   ../stock-sync/stock.json.

   Kho live (fake backend) = stock.json that, bo 3 ma (gia lap acc da ban
   / khong con trong DB), chi giu field hien thi dang DB tra (code, price,
   kind, rank, level, heroes, skins, rare_skins, category, description,
   status) — KHONG photos / warranty_days / skin_tiers / tk|mk.

   Kich ban:
     a. Live OK -> luoi hien kho live (LIVE_TOTAL acc), banner "Kho live ·
        cập nhật lúc ...", request dung /api/shop/stock?per_page=20000,
        the acc trang tu kho live van tach rieng, khong lo mo ta goc
        ("acc ban") du payload live co description do.
     b. Live loi (500) -> fallback ve stock.json: luoi du TOTAL acc,
        banner "bản lưu" (saved), khong trang trang.
     c. Live loi + stock.json loi -> catalog mau, banner "catalog mẫu".
     d. Live OK nhung stock.json ve sau (cham 40ms) khong ghi de lai kho
        live moi hon (banner van "Kho live" sau khi doi them).
   ============================================================================ */
const fs = require("fs");
const path = require("path");
let JSDOM;
try { JSDOM = require("jsdom").JSDOM; }
catch (e) { JSDOM = require("/tmp/node_modules/jsdom").JSDOM; }

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "assets/app.js"), "utf8");
const animJs = fs.readFileSync(path.join(ROOT, "assets/animations.js"), "utf8");
const stock = JSON.parse(fs.readFileSync(
  path.join(__dirname, "..", "..", "stock-sync", "stock.json"), "utf8"));
// Fixture chup 27/11 — tuoi kho that (stockAgeOk <= 7 ngay) het han theo
// thoi gian thuc, khong phai do code loi: chuan hoa updated_at ve hien
// tai de kich ban (b) kiem tra dung duong fallback live-loi -> stock.json,
// khong kiem tra tuoi (khong co test rieng cho viec loai kho cu).
stock.updated_at = new Date().toISOString();
const API_URL = "https://api.test.local";
const ACCOUNTS = stock.accounts || [];
const TOTAL = ACCOUNTS.length; // 12116

// 3 ma "da ban" — co trong stock.json nhung KHONG co trong kho live.
const REMOVED = [ACCOUNTS[0].code, ACCOUNTS[1].code, ACCOUNTS[2].code];
const LIVE_ACCOUNTS = ACCOUNTS.filter(function(a){
  return REMOVED.indexOf(a.code) === -1;
}).map(function(a){
  // Chi field DB tra ve (mirror backend _PUBLIC_STOCK_FIELDS + status).
  return { code: a.code, price: a.price, kind: a.kind, rank: a.rank,
    level: a.level, heroes: a.heroes, skins: a.skins,
    rare_skins: a.rare_skins, category: a.category,
    description: a.description, status: "available" };
});
const LIVE_TOTAL = LIVE_ACCOUNTS.length;
const LIVE_CODES = {};
LIVE_ACCOUNTS.forEach(function(a){ LIVE_CODES[a.code] = true; });
const WHITE_LIVE = LIVE_ACCOUNTS.filter(function(a){ return a.kind === "white"; });

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra){
  if (cond){ pass++; console.log("  PASS " + name); }
  else { fail++; failures.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
}
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

/* ---------- fake backend (theo kich ban) ---------------------------------- */
let scenario = "ok";          // "ok" | "live-fail" | "both-fail"
let liveRequests = [];        // URL kho live da goi
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  const u = String(url);
  if (u.indexOf("/api/shop/stock") !== -1){
    liveRequests.push(u);
    if (scenario === "ok")
      return Promise.resolve(makeResp(200, { ok: true, total: LIVE_TOTAL,
        page: 1, per_page: 20000, total_pages: 1,
        updated_at: new Date().toISOString(), accounts: LIVE_ACCOUNTS }));
    return Promise.resolve(makeResp(500, { ok: false, error: "boom" }));
  }
  if (u.indexOf("stock.json") !== -1){
    if (scenario === "both-fail")
      return Promise.resolve(makeResp(500, { ok: false }));
    // Kich ban (a): stock.json ve CHAM hon kho live — kho live ve truoc
    // phai thang (liveDone chan stock.json ghi de lai).
    if (scenario === "ok")
      return new Promise(function(res){
        setTimeout(function(){ res(makeResp(200, stock)); }, 40);
      });
    return Promise.resolve(makeResp(200, stock));
  }
  if (u.indexOf("/api/shop/sold-codes") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, codes: [] }));
  return Promise.resolve(makeResp(404, { ok: false, error: "not found: " + u }));
}

async function makePage(){
  const appSrc = appJs.replace(/var API_BASE_URL = "[^"]*";/,
    'var API_BASE_URL = "' + API_URL + '";');
  const dom = new JSDOM(html, { url: "https://bottelegram-devbuinhat.github.io/anhdev-store/",
    runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = function(){ return { matches: false, media: "", addEventListener: function(){}, removeEventListener: function(){} }; };
  w.HTMLCanvasElement.prototype.getContext = function(){ return null; };
  w.fetch = fakeFetch;
  dom.window.eval(animJs);
  dom.window.eval(appSrc);
  return { dom: dom, w: w };
}
async function waitFor(w, fn, tries){
  for (let i = 0; i < (tries || 40); i++){
    await sleep(150);
    if (fn()) return true;
  }
  return false;
}
function prodCount(w){
  const el = w.document.querySelector("#prodCount");
  return el ? el.textContent : "";
}
function syncText(w){
  const el = w.document.querySelector("#syncStatus");
  return el ? el.textContent : "";
}
function pageCodes(w){
  return Array.from(w.document.querySelectorAll("#productArea [data-buy]"))
    .map(function(b){ return (b.getAttribute("data-buy") || "").replace(/^api-/, ""); })
    .filter(function(c){ return !!c; });
}
function clickChip(w, cat){
  const chip = w.document.querySelector('#catChips [data-cat="' + cat + '"]');
  if (!chip) return false;
  chip.click();
  return true;
}

(async function(){
  console.log("== a. Live OK -> luoi kho live, banner 'Kho live' ==");
  scenario = "ok"; liveRequests = [];
  const p1 = await makePage();
  const w = p1.w;
  const aReady = await waitFor(w, function(){
    return prodCount(w).indexOf(LIVE_TOTAL + " / " + LIVE_TOTAL) !== -1;
  });
  check("a0. luoi du " + LIVE_TOTAL + " acc kho live (khong phai " + TOTAL + " cua stock.json)",
    aReady, prodCount(w));
  check("a1. banner hien 'Kho live'",
    syncText(w).indexOf("Kho live") !== -1, syncText(w));
  check("a2. banner co gio cap nhat ('cập nhật lúc')",
    syncText(w).indexOf("cập nhật lúc") !== -1, syncText(w));
  check("a3. app goi dung /api/shop/stock?per_page=20000",
    liveRequests.length >= 1
    && liveRequests[0].indexOf("/api/shop/stock") !== -1
    && liveRequests[0].indexOf("per_page=20000") !== -1,
    liveRequests.join(" | "));
  const codes1 = pageCodes(w);
  check("a4. 12 the trang 1 deu thuoc kho live (khong co ma da ban)",
    codes1.length === 12
    && codes1.every(function(c){ return !!LIVE_CODES[c]; })
    && codes1.every(function(c){ return REMOVED.indexOf(c) === -1; }),
    codes1.slice(0, 5).join(","));
  check("a5. loc cat=white -> dung " + WHITE_LIVE.length + " acc trang tu kho live",
    clickChip(w, "white")
    && prodCount(w).indexOf(WHITE_LIVE.length + " / " + LIVE_TOTAL) !== -1,
    prodCount(w));
  const whiteCards = Array.from(w.document.querySelectorAll("#productArea .card"));
  check("a6. the acc trang tu kho live hien 'Acc trắng thông tin'",
    whiteCards.length > 0 && whiteCards.every(function(c){
      return c.querySelector(".desc") && c.querySelector(".desc").textContent.indexOf("Acc trắng thông tin") !== -1;
    }), "cards=" + whiteCards.length);
  check("a7. the acc trang tu kho live KHONG lo mo ta goc ('acc ban')",
    whiteCards.every(function(c){
      return !c.querySelector(".desc") || c.querySelector(".desc").textContent.indexOf("acc ban") === -1;
    }));
  // (d) stock.json ve sau (40ms) khong ghi de lai kho live.
  await sleep(800);
  check("a8. sau khi stock.json ve cham, banner VAN 'Kho live' (khong bi ghi de)",
    syncText(w).indexOf("Kho live") !== -1, syncText(w));
  check("a9. sau khi stock.json ve cham, luoi VAN " + LIVE_TOTAL + " acc live",
    clickChip(w, "all")
    && prodCount(w).indexOf(LIVE_TOTAL + " / " + LIVE_TOTAL) !== -1, prodCount(w));

  console.log("== b. Live loi -> fallback stock.json ==");
  scenario = "live-fail"; liveRequests = [];
  const p2 = await makePage();
  const w2 = p2.w;
  const bReady = await waitFor(w2, function(){
    return prodCount(w2).indexOf(TOTAL + " / " + TOTAL) !== -1;
  });
  check("b1. live 500 -> fallback stock.json, luoi du " + TOTAL + " acc",
    bReady, prodCount(w2));
  check("b2. banner fallback hien 'bản lưu' (khong phai 'Kho live')",
    syncText(w2).indexOf("bản lưu") !== -1
    && syncText(w2).indexOf("Kho live") === -1, syncText(w2));
  check("b3. the trang 1 co ca ma live da bo (chung to dang dung stock.json)",
    pageCodes(w2).length === 12, pageCodes(w2).slice(0, 3).join(","));

  console.log("== c. Live loi + stock.json loi -> catalog mau ==");
  scenario = "both-fail";
  const p3 = await makePage();
  const w3 = p3.w;
  const cReady = await waitFor(w3, function(){
    return syncText(w3).indexOf("catalog mẫu") !== -1;
  });
  check("c1. ca 2 nguon loi -> hien catalog mau, khong trang trang",
    cReady, syncText(w3) + " | " + prodCount(w3));
  check("c2. catalog mau khong phai kho that (" + TOTAL + " acc)",
    prodCount(w3).indexOf(TOTAL + " / " + TOTAL) === -1, prodCount(w3));

  console.log("\n" + pass + " PASS, " + fail + " FAIL");
  if (failures.length) console.log("FAILURES: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error(e); process.exit(1); });
