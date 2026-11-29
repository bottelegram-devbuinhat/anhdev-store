/* ============================================================================
   Test frontend — Admin lọc role + duyệt gian hàng + phí gian hàng (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-seller.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp admin.html + admin.js THẬT từ files/admin-page/ vào jsdom, mock fetch
   để giả lập backend. Mọi username/shop trong file này đều là FAKE
   (fakeuser7, fakeseller7, Shop Fake 7, ...), chỉ dùng để test luồng
   admin, không phải tài khoản thật. Admin đăng nhập là "admin2" và cũng
   có mặt trong danh sách user để test dòng của chính mình.

   Kịch bản:
     a. các phần tử mới tồn tại: 4 chip lọc role, mục Duyệt gian hàng
        (sellerReqBtn/sellerReqOut/sellerReqErr), mục Phí gian hàng
        (feeOut/feeType/feeValue/feeSaveBtn/feeErr).
     b. lọc role: tải danh sách 4 user (1 user, 2 admin, 1 seller) -> bấm
        từng chip chỉ hiện đúng role đó; bấm chip KHÔNG gọi API mới
        (lọc client-side trên cache); chip được bấm có class active.
     c. select role trong chế độ Sửa có 3 lựa chọn user/admin/seller;
        đổi fakeuser7 sang seller -> POST /api/admin/users/<u>/role
        {role:"seller"}; dòng của chính admin2 vẫn bị disable select
        (giữ fix tự hạ cấp của Track A).
     d. duyệt gian hàng: list 4 request (2 pending, 1 approved, 1
        rejected); chỉ dòng pending có nút Duyệt/Từ chối; bấm Duyệt ->
        POST approve, list tải lại, dòng đó thành "Đã duyệt" và mất nút;
        bấm Từ chối trên pending còn lại -> POST reject, thành
        "Đã từ chối".
     e. phí gian hàng: đăng nhập xong tự tải phí hiện tại (percent 10):
        feeOut hiện "10%", form điền sẵn percent/10. Giá trị sai
        (percent 150, fixed -5, rỗng, chữ) -> feeErr báo lỗi, KHÔNG gọi
        fetch. Đổi sang fixed 5000 -> POST /api/admin/settings/seller-fee
        {fee_type:"fixed", fee_value:5000}, feeOut hiện "5.000đ".
     g. phí thập phân (10.5%, 5000.5đ): backend chỉ nhận int nên
        frontend chặn ngay — feeErr báo lỗi số nguyên, KHÔNG gọi fetch.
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
  { username: "fakeuser7", role: "user", balance: 250000, telegram_id: null, created_at: "2026-11-28 10:00:00" },
  { username: "fakeseller7", role: "seller", balance: 100000, telegram_id: null, created_at: "2026-11-28 11:00:00" },
  { username: "fakeadmin7", role: "admin", balance: 500000, telegram_id: "222333444", created_at: "2026-11-28 09:30:00" }
];
let requests = [
  { id: 1, username: "fakeuser7", shop_name: "Shop Fake 7", status: "pending", created_at: "2026-11-29 00:30:00" },
  { id: 2, username: "fakeuser8", shop_name: "Shop Fake 8", status: "approved", created_at: "2026-11-29 00:10:00" },
  { id: 3, username: "fakeuser9", shop_name: "Shop Fake 9", status: "rejected", created_at: "2026-11-28 23:50:00" },
  { id: 4, username: "fakeuser10", shop_name: "Shop Fake 10", status: "pending", created_at: "2026-11-29 00:35:00" }
];
let fee = { fee_type: "percent", fee_value: 10 };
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
  if (u.indexOf("/api/admin/seller/requests/") !== -1){
    const m = u.match(/\/api\/admin\/seller\/requests\/(\d+)\/(approve|reject)/);
    if (!m) return Promise.resolve(makeResp(404, { ok: false, error: "not_found" }));
    const r = requests.find(function(x){ return x.id === Number(m[1]); });
    if (!r) return Promise.resolve(makeResp(404, { ok: false, error: "request_not_found" }));
    if (r.status !== "pending") return Promise.resolve(makeResp(409, { ok: false, error: "already_decided" }));
    r.status = m[2] === "approve" ? "approved" : "rejected";
    if (m[2] === "approve") {
      const v = users.find(function(x){ return x.username === r.username; });
      if (v) v.role = "seller";
    }
    return Promise.resolve(makeResp(200, { ok: true, id: r.id, status: r.status }));
  }
  if (u.indexOf("/api/seller/requests") !== -1)
    return Promise.resolve(makeResp(200, { ok: true, requests: requests }));
  if (u.indexOf("/api/admin/settings/seller-fee") !== -1){
    if (body.fee_type !== "percent" && body.fee_type !== "fixed")
      return Promise.resolve(makeResp(400, { ok: false, error: "invalid_fee_type" }));
    if (body.fee_type === "percent" && (body.fee_value < 0 || body.fee_value > 100))
      return Promise.resolve(makeResp(400, { ok: false, error: "invalid_fee_value" }));
    if (body.fee_type === "fixed" && body.fee_value < 0)
      return Promise.resolve(makeResp(400, { ok: false, error: "invalid_fee_value" }));
    fee = { fee_type: body.fee_type, fee_value: body.fee_value };
    return Promise.resolve(makeResp(200, { ok: true, fee_type: fee.fee_type, fee_value: fee.fee_value }));
  }
  if (u.indexOf("/api/seller/fee") !== -1)
    return Promise.resolve(makeResp(200, { fee_type: fee.fee_type, fee_value: fee.fee_value }));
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
function listCalls(){
  return calls.filter(function(c){
    return c.url.indexOf("/api/admin/users") !== -1 && c.url.indexOf("/role") === -1 && c.method === "GET";
  });
}
function roleCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/role") !== -1; });
}
function reqCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/seller/requests") !== -1; });
}
function decideCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/seller/requests/") !== -1; });
}
function feeCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/settings/seller-fee") !== -1; });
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
function userRows(d){
  return Array.from(d.querySelectorAll("#usersOut tbody tr"));
}
function reqRows(d){
  return Array.from(d.querySelectorAll("#sellerReqOut tbody tr"));
}
function btnByText(tr, txt){
  return Array.from(tr.querySelectorAll("button")).find(function(b){ return b.textContent.trim() === txt; });
}
function userRowByName(d, name){
  return userRows(d).find(function(tr){ return tr.textContent.indexOf(name) !== -1; });
}
function reqRowByShop(d, shop){
  return reqRows(d).find(function(tr){ return tr.textContent.indexOf(shop) !== -1; });
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. phần tử mới tồn tại ==");
  check("a1. 4 chip lọc role tồn tại (Tất cả/User/Admin/Seller)",
    !!d.querySelector("#roleFilterAll") && !!d.querySelector("#roleFilterUser") &&
    !!d.querySelector("#roleFilterAdmin") && !!d.querySelector("#roleFilterSeller"));
  check("a2. mục Duyệt gian hàng tồn tại (sellerReqBtn/sellerReqOut/sellerReqErr)",
    !!d.querySelector("#sellerReqBtn") && !!d.querySelector("#sellerReqOut") &&
    !!d.querySelector("#sellerReqErr"));
  check("a3. mục Phí gian hàng tồn tại (feeOut/feeType/feeValue/feeSaveBtn/feeErr)",
    !!d.querySelector("#feeOut") && !!d.querySelector("#feeType") &&
    !!d.querySelector("#feeValue") && !!d.querySelector("#feeSaveBtn") &&
    !!d.querySelector("#feeErr"));

  console.log("== b. lọc role client-side ==");
  d.querySelector("#usersBtn").click();
  await sleep(300);
  check("b1. tải danh sách: 4 dòng user",
    userRows(d).length === 4, "tim thay " + userRows(d).length + " dong");
  let nList = listCalls().length;
  d.querySelector("#roleFilterSeller").click();
  await sleep(100);
  check("b2. chip Seller -> chỉ 1 dòng fakeseller7, chip Seller active",
    userRows(d).length === 1 && userRows(d)[0].textContent.indexOf("fakeseller7") !== -1 &&
    d.querySelector("#roleFilterSeller").classList.contains("active") &&
    !d.querySelector("#roleFilterAll").classList.contains("active"),
    userRows(d).map(function(tr){ return tr.textContent; }).join(" | "));
  d.querySelector("#roleFilterAdmin").click();
  await sleep(100);
  check("b3. chip Admin -> 2 dòng (admin2 + fakeadmin7)",
    userRows(d).length === 2 &&
    userRows(d).some(function(tr){ return tr.textContent.indexOf("admin2") !== -1; }) &&
    userRows(d).some(function(tr){ return tr.textContent.indexOf("fakeadmin7") !== -1; }),
    userRows(d).map(function(tr){ return tr.textContent; }).join(" | "));
  d.querySelector("#roleFilterUser").click();
  await sleep(100);
  check("b4. chip User -> chỉ 1 dòng fakeuser7",
    userRows(d).length === 1 && userRows(d)[0].textContent.indexOf("fakeuser7") !== -1,
    userRows(d).map(function(tr){ return tr.textContent; }).join(" | "));
  d.querySelector("#roleFilterAll").click();
  await sleep(100);
  check("b5. chip Tất cả -> lại 4 dòng",
    userRows(d).length === 4, "tim thay " + userRows(d).length + " dong");
  check("b6. bấm 4 chip lọc KHÔNG gọi thêm API users (lọc client-side)",
    listCalls().length === nList, "truoc=" + nList + " sau=" + listCalls().length);

  console.log("== c. select role 3 lựa chọn + giữ fix tự hạ cấp ==");
  btnByText(userRowByName(d, "fakeuser7"), "Sửa").click();
  await sleep(100);
  let tr = userRowByName(d, "fakeuser7");
  let roleSel = tr.querySelector("select");
  check("c1. select role có đúng 3 option user,admin,seller",
    !!roleSel && Array.from(roleSel.options).map(function(o){ return o.value; }).join(",") === "user,admin,seller",
    roleSel ? Array.from(roleSel.options).map(function(o){ return o.value; }).join(",") : "khong co select");
  calls = [];
  roleSel.value = "seller";
  btnByText(tr, "Lưu").click();
  await sleep(400);
  check("c2. đổi fakeuser7 sang seller -> POST role 1 lần, body {role: seller}",
    roleCalls().length === 1 && roleCalls()[0].body.role === "seller" &&
    roleCalls()[0].url.indexOf("/api/admin/users/fakeuser7/role") !== -1,
    JSON.stringify(roleCalls()));
  check("c3. bảng tải lại, fakeuser7 hiện role seller",
    userRowByName(d, "fakeuser7").textContent.indexOf("seller") !== -1,
    userRowByName(d, "fakeuser7").textContent);
  btnByText(userRowByName(d, "admin2"), "Sửa").click();
  await sleep(100);
  tr = userRowByName(d, "admin2");
  check("c4. dòng của chính admin2: select role vẫn bị disable (fix Track A còn nguyên)",
    !!tr.querySelector("select") && tr.querySelector("select").disabled === true,
    tr.querySelector("select") ? "disabled=" + tr.querySelector("select").disabled : "khong co select");
  btnByText(tr, "Hủy").click();
  await sleep(300);

  console.log("== d. duyệt gian hàng ==");
  check("d1. đăng nhập xong đã tự tải list: 4 request",
    reqRows(d).length === 4, "tim thay " + reqRows(d).length + " dong");
  check("d2. 2 dòng pending có nút Duyệt + Từ chối",
    !!btnByText(reqRowByShop(d, "Shop Fake 7"), "Duyệt") &&
    !!btnByText(reqRowByShop(d, "Shop Fake 7"), "Từ chối") &&
    !!btnByText(reqRowByShop(d, "Shop Fake 10"), "Duyệt") &&
    !!btnByText(reqRowByShop(d, "Shop Fake 10"), "Từ chối"));
  check("d3. dòng đã duyệt/từ chối KHÔNG có nút, hiện trạng thái chữ",
    !btnByText(reqRowByShop(d, "Shop Fake 8"), "Duyệt") &&
    !btnByText(reqRowByShop(d, "Shop Fake 8"), "Từ chối") &&
    reqRowByShop(d, "Shop Fake 8").textContent.indexOf("Đã duyệt") !== -1 &&
    reqRowByShop(d, "Shop Fake 9").textContent.indexOf("Đã từ chối") !== -1,
    reqRowByShop(d, "Shop Fake 8").textContent + " | " + reqRowByShop(d, "Shop Fake 9").textContent);
  calls = [];
  btnByText(reqRowByShop(d, "Shop Fake 7"), "Duyệt").click();
  await sleep(400);
  check("d4. bấm Duyệt -> POST approve 1 lần, URL đúng id 1",
    decideCalls().length === 1 &&
    decideCalls()[0].url.indexOf("/api/admin/seller/requests/1/approve") !== -1,
    JSON.stringify(decideCalls()));
  check("d5. list tải lại: Shop Fake 7 thành 'Đã duyệt', không còn nút Duyệt/Từ chối",
    reqRowByShop(d, "Shop Fake 7").textContent.indexOf("Đã duyệt") !== -1 &&
    !btnByText(reqRowByShop(d, "Shop Fake 7"), "Duyệt") &&
    !btnByText(reqRowByShop(d, "Shop Fake 7"), "Từ chối"),
    reqRowByShop(d, "Shop Fake 7").textContent);
  calls = [];
  btnByText(reqRowByShop(d, "Shop Fake 10"), "Từ chối").click();
  await sleep(400);
  check("d6. bấm Từ chối -> POST reject 1 lần, URL đúng id 4",
    decideCalls().length === 1 &&
    decideCalls()[0].url.indexOf("/api/admin/seller/requests/4/reject") !== -1,
    JSON.stringify(decideCalls()));
  check("d7. list tải lại: Shop Fake 10 thành 'Đã từ chối', không còn nút",
    reqRowByShop(d, "Shop Fake 10").textContent.indexOf("Đã từ chối") !== -1 &&
    !btnByText(reqRowByShop(d, "Shop Fake 10"), "Duyệt") &&
    !btnByText(reqRowByShop(d, "Shop Fake 10"), "Từ chối"),
    reqRowByShop(d, "Shop Fake 10").textContent);

  console.log("== e. phí gian hàng ==");
  check("e1. đăng nhập xong đã tự tải phí: feeOut hiện '10%' + 'Theo % giá bán'",
    d.querySelector("#feeOut").textContent.indexOf("10%") !== -1 &&
    d.querySelector("#feeOut").textContent.indexOf("Theo % giá bán") !== -1,
    d.querySelector("#feeOut").textContent);
  check("e2. form phí điền sẵn theo phí hiện tại (percent / 10)",
    d.querySelector("#feeType").value === "percent" &&
    d.querySelector("#feeValue").value === "10",
    "type=" + d.querySelector("#feeType").value + " value=" + d.querySelector("#feeValue").value);
  calls = [];
  d.querySelector("#feeValue").value = "150";
  d.querySelector("#feeSaveBtn").click();
  await sleep(200);
  check("e3. percent 150 -> feeErr báo lỗi 0–100",
    d.querySelector("#feeErr").textContent.indexOf("0–100") !== -1,
    d.querySelector("#feeErr").textContent);
  check("e4. KHÔNG gọi fetch khi percent 150",
    feeCalls().length === 0, JSON.stringify(feeCalls()));
  d.querySelector("#feeType").value = "fixed";
  d.querySelector("#feeValue").value = "-5";
  d.querySelector("#feeSaveBtn").click();
  await sleep(200);
  check("e5. fixed -5 -> feeErr báo lỗi >= 0",
    d.querySelector("#feeErr").textContent.indexOf(">= 0") !== -1,
    d.querySelector("#feeErr").textContent);
  check("e6. KHÔNG gọi fetch khi fixed -5",
    feeCalls().length === 0, JSON.stringify(feeCalls()));
  d.querySelector("#feeValue").value = "";
  d.querySelector("#feeSaveBtn").click();
  await sleep(200);
  check("e7. giá trị rỗng -> feeErr báo lỗi, KHÔNG gọi fetch",
    d.querySelector("#feeErr").textContent.length > 0 && feeCalls().length === 0,
    d.querySelector("#feeErr").textContent);
  calls = [];
  d.querySelector("#feeType").value = "fixed";
  d.querySelector("#feeValue").value = "5000";
  d.querySelector("#feeSaveBtn").click();
  await sleep(400);
  check("e8. lưu fixed 5000 -> POST seller-fee 1 lần, body {fee_type: fixed, fee_value: 5000}",
    feeCalls().length === 1 && feeCalls()[0].body.fee_type === "fixed" &&
    feeCalls()[0].body.fee_value === 5000,
    JSON.stringify(feeCalls()));
  check("e9. feeOut tải lại hiện '5.000đ' + 'Cố định mỗi acc'",
    d.querySelector("#feeOut").textContent.indexOf("5.000đ") !== -1 &&
    d.querySelector("#feeOut").textContent.indexOf("Cố định mỗi acc") !== -1,
    d.querySelector("#feeOut").textContent);
  check("e10. toast 'Đã lưu phí gian hàng: 5.000đ mỗi acc.'",
    toasts(w).some(function(t){ return t.indexOf("Đã lưu phí gian hàng: 5.000đ mỗi acc.") !== -1; }),
    JSON.stringify(toasts(w)));

  console.log("== g. phí thập phân -> chặn ở frontend (backend chỉ nhận int) ==");
  calls = [];
  d.querySelector("#feeType").value = "percent";
  d.querySelector("#feeValue").value = "10.5";
  d.querySelector("#feeSaveBtn").click();
  await sleep(200);
  check("g1. percent 10.5 -> feeErr báo lỗi số nguyên",
    d.querySelector("#feeErr").textContent.indexOf("số nguyên") !== -1,
    d.querySelector("#feeErr").textContent);
  check("g2. KHÔNG gọi fetch khi percent 10.5",
    feeCalls().length === 0, JSON.stringify(feeCalls()));
  d.querySelector("#feeType").value = "fixed";
  d.querySelector("#feeValue").value = "5000.5";
  d.querySelector("#feeSaveBtn").click();
  await sleep(200);
  check("g3. fixed 5000.5 -> feeErr báo lỗi số nguyên",
    d.querySelector("#feeErr").textContent.indexOf("số nguyên") !== -1,
    d.querySelector("#feeErr").textContent);
  check("g4. KHÔNG gọi fetch khi fixed 5000.5",
    feeCalls().length === 0, JSON.stringify(feeCalls()));

  console.log("== f. không dùng innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("f. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("f. admin.html không chứa '" + bad + "'", adminHtmlSrc.indexOf(bad) === -1);
  });

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
