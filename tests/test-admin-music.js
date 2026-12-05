/* ============================================================================
   Test frontend — Admin quản lý nhạc (jsdom)
   ----------------------------------------------------------------------------
   Chạy:  NODE_PATH=/tmp/node_modules node tests/test-admin-music.js
   (từ thư mục files/admin-page/)
   Cần: jsdom (đã có ở /tmp/node_modules).

   Nạp admin.html + admin.js THẬT từ files/admin-page/ vào jsdom, mock fetch
   để giả lập backend. Mọi tên file nhạc trong file này đều là FAKE
   (nhac-test-1.mp3, ...), chỉ dùng để test luồng quản lý nhạc.

   Backend giả lập (theo hợp đồng đang triển khai):
     POST /api/admin/music/upload — multipart field "file", JWT admin.
     GET  /api/music/list — public, trả {tracks:[{filename,name,size}]}.
     DELETE /api/admin/music/<filename> — JWT admin.

   Kịch bản:
     a. các phần tử nhạc tồn tại; danh sách tự tải khi vào dashboard.
     b. danh sách 2 bài render đúng tên + dung lượng + nút Xóa.
     c. danh sách rỗng -> "Chưa có bài nhạc nào".
     d. upload thành công: POST đúng endpoint, Bearer, body FormData có
        field "file" đúng tên; toast thành công; ô file reset; danh sách
        được tải lại.
     e. bấm Tải lên khi chưa chọn file -> KHÔNG gọi fetch, báo lỗi.
     f. file sai định dạng (.txt) -> KHÔNG gọi fetch, báo lỗi.
     g. file > 20 MB -> KHÔNG gọi fetch, báo lỗi.
     h. bấm Xóa -> DELETE đúng endpoint kèm Bearer, toast, danh sách tải lại.
     i. bấm Hủy ở hộp xác nhận -> KHÔNG gọi fetch.
     j. server 500 khi upload -> báo lỗi, nút mở khóa lại.
     k. server 500 khi tải danh sách -> báo lỗi trong musicOut.
     l. tên file chứa mã HTML độc -> hiển thị dạng text, không tạo phần tử.
     m. normMusic chấp nhận nhiều dạng trả về (tracks/music/chuỗi).
     n. admin.html/admin.js không chứa innerHTML/onclick/localStorage.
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
let listMode = "ok";     // "ok" | "empty" | "500" | "xss"
let uploadMode = "ok";   // "ok" | "500"
let calls = [];          // {url, method, body, headers, auth}
function makeResp(status, obj){
  return { ok: status >= 200 && status < 300, status: status,
           text: function(){ return Promise.resolve(JSON.stringify(obj)); },
           json: function(){ return Promise.resolve(obj); } };
}
function fakeFetch(url, opts){
  opts = opts || {};
  const u = String(url);
  const h = opts.headers || {};
  const auth = h.Authorization || "";
  // FormData: KHÔNG JSON.parse (sẽ vỡ); ghi lại nguyên body để test soi.
  calls.push({ url: u, method: opts.method || "GET", body: opts.body || null,
               headers: h, auth: auth });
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
  if (u.indexOf("/api/admin/music/upload") !== -1){
    if (uploadMode === "500")
      return Promise.resolve(makeResp(500, { error: "Lỗi máy chủ nội bộ." }));
    return Promise.resolve(makeResp(200, { ok: true, filename: "nhac-test-3.mp3" }));
  }
  if (u.indexOf("/api/admin/music/") !== -1){
    if ((opts.method || "GET") === "DELETE")
      return Promise.resolve(makeResp(200, { ok: true }));
    return Promise.resolve(makeResp(404, { error: "not found: " + u }));
  }
  /* HEAD /api/music/<file> — lay dung luong qua Content-Length. */
  if ((opts.method || "GET") === "HEAD" && u.indexOf("/api/music/") !== -1){
    return Promise.resolve({ ok: true, status: 200,
      headers: { get: function(k){ return String(k).toLowerCase() === "content-length" ? "1234567" : null; } },
      text: function(){ return Promise.resolve(""); },
      json: function(){ return Promise.resolve({}); } });
  }
  if (u.indexOf("/api/music/list") !== -1){
    if (listMode === "500")
      return Promise.resolve(makeResp(500, { error: "Lỗi máy chủ nội bộ." }));
    if (listMode === "empty")
      return Promise.resolve(makeResp(200, { ok: true, songs: [] }));
    if (listMode === "xss")
      return Promise.resolve(makeResp(200, { ok: true,
        songs: [{ filename: "<img src=x onerror=alert(1)>.mp3", url: "/api/music/x.mp3", title: "<img src=x onerror=alert(1)>.mp3", size: 1234 }] }));
    /* Dang tra ve THAT cua backend: {ok, songs:[{filename, url, title}]} */
    return Promise.resolve(makeResp(200, { ok: true, songs: [
      { filename: "nhac-test-1.mp3", url: "/api/music/nhac-test-1.mp3", title: "nhac-test-1.mp3", size: 1234567 },
      { filename: "nhac-test-2.mp3", url: "/api/music/nhac-test-2.mp3", title: "nhac-test-2.mp3", size: 987654 }
    ] }));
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
function listCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/music/list") !== -1; });
}
function uploadCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/music/upload") !== -1; });
}
function deleteCalls(){
  return calls.filter(function(c){ return c.url.indexOf("/api/admin/music/") !== -1 &&
    c.url.indexOf("/upload") === -1 && c.method === "DELETE"; });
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
  /* Stub Audio: jsdom khong nap nhac that; dat src thi ban loadedmetadata
     voi duration gia 185s (3:05), play/pause dong bo. */
  function FakeAudio(){
    this.preload = "";
    this.volume = 1;
    this.paused = true;
    this.duration = 185;
    this._ls = {};
  }
  FakeAudio.prototype.addEventListener = function(ev, fn){
    (this._ls[ev] = this._ls[ev] || []).push(fn);
  };
  FakeAudio.prototype.removeAttribute = function(){};
  FakeAudio.prototype.load = function(){};
  FakeAudio.prototype.play = function(){ this.paused = false; return Promise.resolve(); };
  FakeAudio.prototype.pause = function(){ this.paused = true; };
  Object.defineProperty(FakeAudio.prototype, "src", {
    set: function(v){
      this._src = v;
      var self = this;
      setTimeout(function(){
        (self._ls.loadedmetadata || []).forEach(function(fn){ fn(); });
      }, 0);
    },
    get: function(){ return this._src; },
    configurable: true
  });
  w.Audio = FakeAudio;
  dom.window.eval(adminJs + "\n;window.__musicFns = { normMusic: normMusic, fmtSize: fmtSize, fmtDur: fmtDur };");
  const d = w.document;
  d.querySelector("#loginUser").value = "admin2";
  d.querySelector("#loginPass").value = "test-admin-pass";
  d.querySelector("#loginForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await sleep(400);
  return { dom: dom, w: w };
}
function setFile(w, inputId, name, content, type){
  const inp = w.document.querySelector(inputId);
  const f = new w.File([content], name, { type: type });
  Object.defineProperty(inp, "files", { value: [f], configurable: true });
  inp.dispatchEvent(new w.Event("change", { bubbles: true }));
  return f;
}

(async function(){
  const p = await makePage();
  const w = p.w, d = w.document;

  console.log("== a. phần tử nhạc ==");
  check("a1. đăng nhập fake thành công, bảng điều khiển hiện",
    d.querySelector("#dashSec").classList.contains("hidden") === false);
  check("a2. input file + nút Tải lên + nút Tải lại + musicErr + musicOut tồn tại",
    !!d.querySelector("#musicFile") && !!d.querySelector("#musicUploadBtn") &&
    !!d.querySelector("#musicRefreshBtn") && !!d.querySelector("#musicErr") &&
    !!d.querySelector("#musicOut"));
  check("a2b. vung keo-tha #musicDrop ton tai, chua input file, co chu huong dan",
    !!d.querySelector("#musicDrop") &&
    d.querySelector("#musicDrop").contains(d.querySelector("#musicFile")) &&
    (d.querySelector("#musicDrop").textContent || "").indexOf("Kéo thả") !== -1);
  check("a3. input file accept gồm .mp3/.wav/.ogg/.m4a",
    (d.querySelector("#musicFile").getAttribute("accept") || "").indexOf(".mp3") !== -1 &&
    (d.querySelector("#musicFile").getAttribute("accept") || "").indexOf(".wav") !== -1);
  check("a4. ghi chú cảnh báo file mất khi backend redeploy",
    d.querySelector("#dashSec").textContent.indexOf("mất khi backend redeploy") !== -1);
  check("a5. danh sách nhạc tự tải khi vào dashboard (GET /api/music/list)",
    listCalls().length >= 1, "listCalls=" + listCalls().length);
  check("a6. normMusic + fmtSize export được để unit-test",
    w.__musicFns && typeof w.__musicFns.normMusic === "function" &&
    typeof w.__musicFns.fmtSize === "function");

  console.log("== b. danh sách 2 bài ==");
  check("b1. musicOut hiện 'Có 2 bài nhạc.'",
    d.querySelector("#musicOut").textContent.indexOf("Có 2 bài nhạc.") !== -1,
    d.querySelector("#musicOut").textContent);
  check("b2. tên 2 bài hiện trong bảng",
    d.querySelector("#musicOut").textContent.indexOf("nhac-test-1.mp3") !== -1 &&
    d.querySelector("#musicOut").textContent.indexOf("nhac-test-2.mp3") !== -1,
    d.querySelector("#musicOut").textContent);
  check("b3. dung lượng định dạng đúng (1.2 MB, 964.5 KB)",
    d.querySelector("#musicOut").textContent.indexOf("1.2 MB") !== -1 &&
    d.querySelector("#musicOut").textContent.indexOf("964.5 KB") !== -1,
    d.querySelector("#musicOut").textContent);
  check("b4. có đúng 2 nút Xóa",
    d.querySelectorAll("#musicOut .btn-danger").length === 2,
    "n=" + d.querySelectorAll("#musicOut .btn-danger").length);
  check("b5. bang co cot Thoi luong + Dung luong + Nghe thu",
    d.querySelector("#musicOut").textContent.indexOf("Thời lượng") !== -1 &&
    d.querySelector("#musicOut").textContent.indexOf("Dung lượng") !== -1 &&
    d.querySelector("#musicOut").textContent.indexOf("Nghe thử") !== -1,
    d.querySelector("#musicOut").textContent);
  check("b6. co dung 2 nut Nghe thu",
    Array.from(d.querySelectorAll("#musicOut button")).filter(function(b){ return b.textContent.indexOf("Nghe thử") !== -1; }).length === 2);
  check("b7. thanh truot am luong nghe thu ton tai, mac dinh 80",
    !!d.querySelector("#previewVol") && d.querySelector("#previewVol").value === "80");
  await sleep(200);
  check("b8. thoi luong hien 3:05 (metadata gia 185s)",
    d.querySelector("#musicOut").textContent.indexOf("3:05") !== -1,
    d.querySelector("#musicOut").textContent);
  check("b9. bam Nghe thu: nut doi thanh Dung, bam lai ve Nghe thu",
    (function(){
      let b = Array.from(d.querySelectorAll("#musicOut button")).find(function(x){ return x.textContent.indexOf("Nghe thử") !== -1; });
      if (!b) return false;
      b.click();
      let t1 = b.textContent.indexOf("Dừng") !== -1;
      b.click();
      let t2 = b.textContent.indexOf("Nghe thử") !== -1;
      return t1 && t2;
    })());

  console.log("== c. danh sách rỗng ==");
  listMode = "empty";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);
  check("c1. danh sách rỗng -> 'Chưa có bài nhạc nào'",
    d.querySelector("#musicOut").textContent.indexOf("Chưa có bài nhạc nào") !== -1,
    d.querySelector("#musicOut").textContent);
  listMode = "ok";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);

  console.log("== d. upload thành công ==");
  calls = [];
  setFile(w, "#musicFile", "nhac-test-3.mp3", "FAKE-MP3-BYTES", "audio/mpeg");
  d.querySelector("#musicUploadBtn").click();
  await sleep(300);
  check("d1. POST đúng endpoint upload, 1 lần",
    uploadCalls().length === 1 &&
    uploadCalls()[0].url === API_URL + "/api/admin/music/upload" &&
    uploadCalls()[0].method === "POST",
    JSON.stringify(uploadCalls()[0] && { url: uploadCalls()[0].url, method: uploadCalls()[0].method }));
  check("d2. gửi kèm Bearer token admin",
    uploadCalls()[0] && uploadCalls()[0].auth === "Bearer jwt-test-admin",
    uploadCalls()[0] && uploadCalls()[0].auth);
  check("d3. KHÔNG set Content-Type thủ công (để trình duyệt gắn boundary)",
    uploadCalls()[0] && !uploadCalls()[0].headers["Content-Type"],
    JSON.stringify(uploadCalls()[0] && uploadCalls()[0].headers));
  check("d4. body là FormData, field 'file' đúng tên file đã chọn",
    uploadCalls()[0] && uploadCalls()[0].body && typeof uploadCalls()[0].body.get === "function" &&
    uploadCalls()[0].body.get("file") && uploadCalls()[0].body.get("file").name === "nhac-test-3.mp3",
    "body=" + (uploadCalls()[0] && uploadCalls()[0].body && typeof uploadCalls()[0].body.get === "function" ? uploadCalls()[0].body.get("file").name : "not-formdata"));
  check("d5. toast 'Đã tải lên nhac-test-3.mp3.'",
    toasts(w).some(function(t){ return t.indexOf("Đã tải lên nhac-test-3.mp3.") !== -1; }),
    JSON.stringify(toasts(w)));
  check("d6. ô file được reset sau khi tải lên",
    d.querySelector("#musicFile").value === "");
  check("d7. upload xong tự tải lại danh sách",
    listCalls().length >= 1, "listCalls=" + listCalls().length);

  console.log("== e. chưa chọn file ==");
  calls = [];
  // jsdom: mock files qua defineProperty nên input.value="" không xóa được
  // mock; reset tay để mô phỏng trình duyệt thật (value="" xóa file đã chọn).
  Object.defineProperty(d.querySelector("#musicFile"), "files", { value: [], configurable: true });
  d.querySelector("#musicUploadBtn").click();
  await sleep(200);
  check("e1. KHÔNG gọi fetch upload", uploadCalls().length === 0, "uploadCalls=" + uploadCalls().length);
  check("e2. musicErr báo 'Chọn 1 file nhạc để tải lên.'",
    d.querySelector("#musicErr").textContent.indexOf("Chọn 1 file nhạc để tải lên.") !== -1,
    d.querySelector("#musicErr").textContent);

  console.log("== f. sai định dạng ==");
  calls = [];
  setFile(w, "#musicFile", "ghi-chu.txt", "hello", "text/plain");
  d.querySelector("#musicUploadBtn").click();
  await sleep(200);
  check("f1. KHÔNG gọi fetch upload", uploadCalls().length === 0, "uploadCalls=" + uploadCalls().length);
  check("f2. musicErr báo chỉ nhận .mp3/.wav/.ogg/.m4a",
    d.querySelector("#musicErr").textContent.indexOf("Chỉ nhận file .mp3, .wav, .ogg, .m4a.") !== -1,
    d.querySelector("#musicErr").textContent);

  console.log("== g. file quá lớn ==");
  calls = [];
  setFile(w, "#musicFile", "lon.mp3", new ArrayBuffer(21 * 1024 * 1024), "audio/mpeg");
  d.querySelector("#musicUploadBtn").click();
  await sleep(200);
  check("g1. KHÔNG gọi fetch upload", uploadCalls().length === 0, "uploadCalls=" + uploadCalls().length);
  check("g2. musicErr báo 'File quá lớn (tối đa 20 MB).'",
    d.querySelector("#musicErr").textContent.indexOf("File quá lớn (tối đa 20 MB).") !== -1,
    d.querySelector("#musicErr").textContent);

  console.log("== h. xóa 1 bài ==");
  calls = [];
  d.querySelectorAll("#musicOut .btn-danger")[0].click();
  await sleep(300);
  check("h1. DELETE đúng endpoint kèm tên file đã encode",
    deleteCalls().length === 1 &&
    deleteCalls()[0].url === API_URL + "/api/admin/music/nhac-test-1.mp3" &&
    deleteCalls()[0].method === "DELETE",
    JSON.stringify(deleteCalls()[0]));
  check("h2. DELETE gửi kèm Bearer token admin",
    deleteCalls()[0] && deleteCalls()[0].auth === "Bearer jwt-test-admin",
    deleteCalls()[0] && deleteCalls()[0].auth);
  check("h3. toast 'Đã xóa nhac-test-1.mp3.'",
    toasts(w).some(function(t){ return t.indexOf("Đã xóa nhac-test-1.mp3.") !== -1; }),
    JSON.stringify(toasts(w)));
  check("h4. xóa xong tự tải lại danh sách",
    listCalls().length >= 1, "listCalls=" + listCalls().length);

  console.log("== i. hủy xác nhận xóa ==");
  calls = [];
  w.confirm = function(){ return false; };
  d.querySelectorAll("#musicOut .btn-danger")[0].click();
  await sleep(200);
  check("i1. bấm Hủy -> KHÔNG gọi DELETE", deleteCalls().length === 0, "deleteCalls=" + deleteCalls().length);
  w.confirm = function(){ return true; };

  console.log("== j. server 500 khi upload ==");
  calls = [];
  uploadMode = "500";
  setFile(w, "#musicFile", "nhac-test-3.mp3", "FAKE-MP3-BYTES", "audio/mpeg");
  d.querySelector("#musicUploadBtn").click();
  await sleep(300);
  check("j1. server 500 -> musicErr báo 'Tải lên lỗi: Lỗi máy chủ nội bộ.'",
    d.querySelector("#musicErr").textContent.indexOf("Tải lên lỗi: Lỗi máy chủ nội bộ.") !== -1,
    d.querySelector("#musicErr").textContent);
  check("j2. nút Tải lên mở khóa lại sau lỗi (không kẹt disabled)",
    d.querySelector("#musicUploadBtn").disabled === false);
  uploadMode = "ok";

  console.log("== k. server 500 khi tải danh sách ==");
  listMode = "500";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);
  check("k1. musicOut báo 'Không tải được danh sách nhạc:'",
    d.querySelector("#musicOut").textContent.indexOf("Không tải được danh sách nhạc:") !== -1,
    d.querySelector("#musicOut").textContent);
  listMode = "ok";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);

  console.log("== l. tên file chứa mã HTML độc ==");
  listMode = "xss";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);
  check("l1. KHÔNG tạo phần tử <img> từ tên file",
    d.querySelector("#musicOut img") === null);
  check("l2. tên file độc vẫn hiển thị dạng text",
    d.querySelector("#musicOut").textContent.indexOf("<img src=x onerror=alert(1)>.mp3") !== -1,
    d.querySelector("#musicOut").textContent);
  listMode = "ok";
  d.querySelector("#musicRefreshBtn").click();
  await sleep(300);

  console.log("== m. normMusic nhiều dạng trả về ==");
  const nm = w.__musicFns.normMusic;
  let r = nm({ music: [{ filename: "a.mp3", size: 1000 }, "b.mp3"] });
  check("m1. key 'music' + mục chuỗi -> 2 bài, tên đúng",
    r.length === 2 && r[0].filename === "a.mp3" && r[1].filename === "b.mp3" && r[1].name === "b.mp3",
    JSON.stringify(r));
  r = nm({ items: [{ url: "/api/music/c.mp3", name: "Bài C", size: 2048 }] });
  check("m2. mục chỉ có url -> filename lấy từ cuối url, name giữ nguyên",
    r.length === 1 && r[0].filename === "c.mp3" && r[0].name === "Bài C" && r[0].size === 2048,
    JSON.stringify(r));
  r = nm({ tracks: [] });
  check("m3. tracks rỗng -> mảng rỗng", Array.isArray(r) && r.length === 0);
  r = nm(null);
  check("m4. dữ liệu null -> mảng rỗng", Array.isArray(r) && r.length === 0);
  r = nm({ tracks: [null, 42, { filename: "d.mp3" }] });
  check("m5. mục null/số bị bỏ, mục đúng giữ lại",
    r.length === 1 && r[0].filename === "d.mp3", JSON.stringify(r));
  r = nm({ ok: true, songs: [
    { filename: "a.mp3", url: "/api/music/a.mp3", title: "Bai A" },
    { filename: "b.mp3", url: "/api/music/b.mp3", title: "Bai B" }
  ] });
  check("m5b. HÔI QUY: dang tra ve that cua backend {ok, songs:[{filename,url,title}]} -> 2 bai, ten = title",
    r.length === 2 && r[0].filename === "a.mp3" && r[0].name === "Bai A" && r[1].filename === "b.mp3" && r[1].name === "Bai B",
    JSON.stringify(r));
  check("m6. fmtSize: 500 B / 1.5 KB / 2.0 MB",
    w.__musicFns.fmtSize(500) === "500 B" &&
    w.__musicFns.fmtSize(1536) === "1.5 KB" &&
    w.__musicFns.fmtSize(2 * 1024 * 1024) === "2.0 MB",
    [w.__musicFns.fmtSize(500), w.__musicFns.fmtSize(1536), w.__musicFns.fmtSize(2 * 1024 * 1024)].join(","));
  check("m7. fmtDur: 0 -> 0:00, 65 -> 1:05, 185 -> 3:05, null -> ''",
    w.__musicFns.fmtDur(0) === "0:00" && w.__musicFns.fmtDur(65) === "1:05" &&
    w.__musicFns.fmtDur(185) === "3:05" && w.__musicFns.fmtDur(null) === "",
    [w.__musicFns.fmtDur(0), w.__musicFns.fmtDur(65), w.__musicFns.fmtDur(185), w.__musicFns.fmtDur(null)].join("|"));

  console.log("== n. không dùng innerHTML/onclick/localStorage ==");
  ["innerHTML", "outerHTML", "onclick", "localStorage", "document.write"].forEach(function(bad){
    check("n. admin.js không chứa '" + bad + "'", adminJs.indexOf(bad) === -1);
    check("n. admin.html không chứa '" + bad + "'", adminHtmlSrc.indexOf(bad) === -1);
  });

  console.log("== o. CSP cho phép audio (media-src) — HỒI QUY 28/11: thiếu media-src thì default-src 'none' chặn hết <audio> nghe thử + đo thời lượng ==");
  (function(){
    let m = adminHtmlSrc.match(/Content-Security-Policy" content="([^"]*)"/);
    let csp = m ? m[1] : "";
    check("o1. CSP có media-src trỏ backend Render", /media-src[^;]*anhdev-store-backend\.onrender\.com/.test(csp), csp.slice(0, 120));
    check("o2. CSP vẫn chặn default-src 'none'", /default-src 'none'/.test(csp));
  })();

  console.log("\n==== KẾT QUẢ: " + pass + " PASS, " + fail + " FAIL ====");
  if (failures.length) console.log("FAILED: " + failures.join(" | "));
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.error("HARNESS ERROR", e && e.stack || e); process.exit(2); });
