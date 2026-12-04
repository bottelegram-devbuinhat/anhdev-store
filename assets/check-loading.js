/* ============================================================================
   CheckLoading — man hinh cho kiem tra ban acc, dung trong store (modal).
   ----------------------------------------------------------------------------
   Lay tu loading.html goc (files/check-ban/loading.html: cung 4 buoc, cung
   contract JSON GET /api/check/progress?code=, cung cach poll 1s/lan),
   chuyen sang dang modal trong trang de giu nguyen phien mua (tk|mk chi nam
   trong RAM — mo sang trang khac la mat). Theme: CSS dung bien cua store
   (check-loading.css) nen tu theo sang/toi, khong can JS theme o day.

   Cach dung (app.js):
     CheckLoading.shouldAutoCheck(p)     // true neu mua acc co thong tin
     CheckLoading.probeCheck(code)       // thu poll 1 lan: co check dang
                                         // chay khong? 404 = khong co check
     CheckLoading.open({ code, mode, onSkip, onDone, onTimeout, timeoutMs })
     CheckLoading.startManualCheck(code, token) // POST
                                         // /api/shop/orders/<code>/check-ban
                                         // (check thu cong cho acc random,
                                         // chi xem)
     CheckLoading.close()

   mode "buy": mua acc co thong tin — ket qua ban = backend da hoan tien +
   xoa acc (frontend chi hien thi, khong tu hoan tien). nut "Bo qua" hoac
   dong modal giua chung = xem acc ngay (onSkip).
   mode "manual": bam nut "Kiem tra ban" o don random — chi xem ket qua,
   KHONG hoan tien, KHONG xoa acc. Dong modal giua chung chi dung poll.

   Backend can co (xem files/check-ban/PROGRESS_CONTRACT.md):
     GET  /api/check/progress?code=LQxxxx -> {step,percent,message,status,
                                              code,result?,account_url?,shop_url?}
     POST /api/shop/orders/<code>/check-ban (JWT chu don, 5/gio) -> 202
          pending | 409 check_in_progress (van mo modal poll tiep) |
          409 order_refunded | 429 rate_limited | 503 checker_disabled |
          404 order_not_found
   Neu backend chua co endpoint manual, startManualCheck tra
   {started:false} va app.js bao "khong kiem tra duoc luc nay", khong mo modal.
   ========================================================================== */
(function () {
  "use strict";

  var STEPS = [
    { id: "connect_proxy", label: "Kết nối proxy", from: 0, to: 15 },
    { id: "login", label: "Đăng nhập Garena", from: 15, to: 45 },
    { id: "check_ban", label: "Kiểm tra tình trạng", from: 45, to: 75 },
    { id: "skins", label: "Lấy thông tin tướng/skin", from: 75, to: 95 },
    { id: "done", label: "Hoàn tất", from: 100, to: 100 }
  ];
  var PROBE_TIMEOUT_MS = 2500;   // thu poll 1 lan sau khi mua: lau hon thi coi nhu khong co check
  var FETCH_TIMEOUT_MS = 10000;  // timeout moi lan fetch progress (khop loading.html)
  var POLL_INTERVAL_MS = 1000;   // poll 1s/lan (khop loading.html)
  var POLL_TIMEOUT_MS = 300000;  // 5 phut chay ma chua xong -> hien trang thai timeout, cho user chon

  var ICON_CHECK = '<svg class="chk-check" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_CROSS = '<svg class="chk-cross" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var ICON_CORE_OK = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_CORE_BAD = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var ICON_CORE = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 3 1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8L12 3Z" fill="currentColor"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" fill="currentColor"/></svg>';

  function backendBase() {
    var b = (typeof window !== "undefined" && window.ANHDEV_BACKEND_URL) || "";
    return String(b).replace(/\/$/, "");
  }
  function progressUrl(code) {
    return backendBase() + "/api/check/progress?code=" + encodeURIComponent(code);
  }
  function manualCheckUrl(code) {
    return backendBase() + "/api/shop/orders/" + encodeURIComponent(code) + "/check-ban";
  }

  /* Acc co thong tin = acc API co ma, nam o muc "detail" (san thong tin).
     Backend chi kick-off check tu dong cho kind="info" (shop.py: if
     kind == "info") — acc TRANG (cat "white") KHONG tu check nen
     frontend cung khong mo modal cho white (probe se 404 no_check).
     Acc random (cat random-tele / random-lq), goi pack demo (kind
     "pack") va san pham so (kind "product", khong co code) thi KHONG
     tu check sau khi mua.
     Luu y: apiProduct() tra kind:"acc" cho MOI acc live nen phai xet cat,
     khong xet kind. */
  function shouldAutoCheck(p) {
    return !!p && !!p.api && !!p.code && p.cat === "detail";
  }

  function stepIndex(id) {
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return i;
    return -1;
  }
  function stepFromPercent(pct) {
    if (pct >= 100) return 4;
    if (pct >= 75) return 3;
    if (pct >= 45) return 2;
    if (pct >= 15) return 1;
    return 0;
  }
  function clampPct(p) {
    p = Number(p);
    if (!isFinite(p)) return 0;
    return Math.max(0, Math.min(100, Math.round(p)));
  }
  function verdictOf(data) {
    if (!data) return "unknown";
    if (data.result === "banned" || data.result === "clean" || data.result === "unknown") return data.result;
    if (data.banned === true) return "banned";
    if (data.banned === false) return "clean";
    return "unknown";
  }

  function fetchJson(url, timeoutMs) {
    var ctrl = null, timer = null;
    try {
      ctrl = new AbortController();
      timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    } catch (e) { ctrl = null; }
    var opts = { cache: "no-store" };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (resp) {
      if (timer) clearTimeout(timer);
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return resp.json();
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  /* Thu poll 1 lan sau khi mua: co check dang chay (hoac da xong) thi mo
     modal; 404 / loi mang / timeout / JSON sai = khong co check -> app.js
     hien ket qua mua nhu cu, kem ghi chu "chua kiem tra duoc". */
  function probeCheck(code) {
    return fetchJson(progressUrl(code), PROBE_TIMEOUT_MS).then(function (data) {
      if (data && (data.status === "running" || data.status === "done" || data.status === "error")) {
        return { available: true, data: data };
      }
      return { available: false };
    }).catch(function () {
      return { available: false };
    });
  }

  /* Bat dau 1 lan check thu cong (acc random): POST
     /api/shop/orders/<code>/check-ban (JWT chu don, kem header
     Authorization — token truyen tu app.js, khong doc sessionStorage
     o day). Backend tra 202 nhan viec, 409 check_in_progress la da co
     check dang chay cho code nay roi (van mo modal poll tiep).
     Moi truong hop khac = khong bat dau duoc (kem reason de app.js
     bao dung loi: rate_limited / checker_disabled / refunded /
     not_found). */
  function startManualCheck(code, token) {
    var ctrl = null, timer = null;
    try {
      ctrl = new AbortController();
      timer = setTimeout(function () { ctrl.abort(); }, 8000);
    } catch (e) { ctrl = null; }
    var headers = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = "Bearer " + token;
    var opts = {
      method: "POST",
      headers: headers,
      body: JSON.stringify({})
    };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(manualCheckUrl(code), opts).then(function (resp) {
      if (timer) clearTimeout(timer);
      if (resp.status === 202 || resp.status === 200) return { started: true, already: false };
      return resp.json().catch(function () { return {}; }).then(function (data) {
        var err = (data && data.error) || "";
        if (resp.status === 409 && err === "check_in_progress") return { started: true, already: true };
        if (resp.status === 409 && err === "order_refunded") return { started: false, reason: "refunded" };
        if (resp.status === 429) return { started: false, reason: "rate_limited" };
        if (resp.status === 503) return { started: false, reason: "checker_disabled" };
        if (resp.status === 404) return { started: false, reason: "not_found" };
        return { started: false, reason: err || "error" };
      });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return { started: false, reason: "network" };
    });
  }

  /* ---------------- Modal ---------------- */
  var el = null;
  var state = {
    active: false, code: "", mode: "buy", stopped: false,
    silentClose: false, startedAt: 0, timeoutMs: POLL_TIMEOUT_MS,
    timer: null, lastData: null, onSkip: null, onDone: null, onTimeout: null
  };

  function getEls() {
    if (el) return el;
    var root = document.getElementById("checkModal");
    if (!root) return null;
    el = {
      root: root,
      title: document.getElementById("chkTitle"),
      subtitle: document.getElementById("chkSubtitle"),
      stepLabel: document.getElementById("chkStepLabel"),
      pctText: document.getElementById("chkPctText"),
      track: document.getElementById("chkTrack"),
      bar: document.getElementById("chkBar"),
      conn: document.getElementById("chkConn"),
      result: document.getElementById("chkResult"),
      actions: document.getElementById("chkActions"),
      btnPrimary: document.getElementById("chkBtnPrimary"),
      btnSecondary: document.getElementById("chkBtnSecondary"),
      skip: document.getElementById("chkSkip"),
      btnSkip: document.getElementById("chkBtnSkip"),
      loader: document.getElementById("chkLoader"),
      core: document.getElementById("chkCore"),
      liveBadge: document.getElementById("chkLiveBadge"),
      liveText: document.getElementById("chkLiveText"),
      footText: document.getElementById("chkFootText"),
      stepItems: Array.prototype.slice.call(root.querySelectorAll("#chkSteps li"))
    };
    return el;
  }

  function codeSuffix() {
    return state.code ? " " + state.code : "";
  }

  function setSteps(currentIdx, errorIdx) {
    el.stepItems.forEach(function (li, i) {
      var ic = li.querySelector(".chk-st-ic");
      var st = li.querySelector(".chk-st-st");
      li.classList.remove("active", "done", "error");
      li.removeAttribute("aria-current");
      if (errorIdx >= 0 && i === errorIdx) {
        li.classList.add("error");
        ic.innerHTML = ICON_CROSS;
        st.textContent = "Lỗi";
      } else if (i < currentIdx || currentIdx >= STEPS.length - 1) {
        li.classList.add("done");
        ic.innerHTML = ICON_CHECK;
        st.textContent = "Xong";
      } else if (i === currentIdx) {
        li.classList.add("active");
        li.setAttribute("aria-current", "step");
        ic.innerHTML = '<span class="chk-spin" aria-hidden="true"></span>';
        st.textContent = "Đang chạy";
      } else {
        ic.innerHTML = '<span class="chk-dot" aria-hidden="true"></span>';
        st.textContent = "Chờ";
      }
    });
  }

  function showActions(primaryLabel, primaryFn, secondaryLabel, secondaryFn) {
    el.btnPrimary.textContent = primaryLabel;
    el.btnPrimary.onclick = primaryFn;
    if (secondaryLabel) {
      el.btnSecondary.style.display = "";
      el.btnSecondary.textContent = secondaryLabel;
      el.btnSecondary.onclick = secondaryFn;
    } else {
      el.btnSecondary.style.display = "none";
      el.btnSecondary.onclick = null;
    }
    el.actions.classList.add("show");
  }

  function hideActions() {
    el.actions.classList.remove("show");
  }

  function finishLoader(kind) {
    el.loader.classList.add("stopped");
    el.liveBadge.classList.add("done");
    el.liveText.textContent = "Hoàn tất";
    if (kind === "ok") {
      el.core.classList.add("ok");
      el.core.innerHTML = ICON_CORE_OK;
    } else if (kind === "bad") {
      el.core.classList.add("bad");
      el.core.innerHTML = ICON_CORE_BAD;
    }
  }

  function resetLoader() {
    el.loader.classList.remove("stopped");
    el.core.classList.remove("ok", "bad");
    el.core.innerHTML = ICON_CORE;
    el.liveBadge.classList.remove("done", "err");
    el.liveText.textContent = "Đang kiểm tra";
  }

  function showResult(kind, title, body) {
    el.result.className = "chk-result show " + kind;
    el.result.textContent = "";
    var t = document.createElement("strong");
    t.textContent = title;
    var b = document.createElement("span");
    b.textContent = body;
    el.result.appendChild(t);
    el.result.appendChild(b);
  }

  function hideResult() {
    el.result.className = "chk-result";
    el.result.textContent = "";
  }

  function showSkip(show, label) {
    el.btnSkip.textContent = label || (state.mode === "buy" ? "Bỏ qua, xem acc ngay" : "Đóng");
    el.skip.classList.toggle("show", !!show);
  }

  function finish(verdict) {
    var data = state.lastData;
    var cb = state.onDone;
    close(true);
    if (typeof cb === "function") cb(verdict, data);
  }

  function skip() {
    var cb = state.onSkip;
    close(true);
    if (typeof cb === "function") cb();
  }

  function render(data) {
    data = data || {};
    var status = data.status || "running";
    var pct = clampPct(data.percent);
    var idx = stepIndex(data.step);
    if (idx < 0) idx = stepFromPercent(pct);
    var stepLabel = data.message || STEPS[idx].label;

    el.bar.style.setProperty("--progress", pct + "%");
    el.bar.classList.remove("done", "bad");
    el.track.setAttribute("aria-valuenow", String(pct));
    el.pctText.textContent = pct + "%";
    el.stepLabel.textContent = stepLabel;

    if (status === "running") {
      el.title.textContent = "Đang kiểm tra tài khoản" + codeSuffix();
      setSteps(idx, -1);
      return;
    }

    if (status === "done") {
      var verdict = verdictOf(data);
      state.lastData = data;
      setSteps(STEPS.length - 1, -1);
      el.bar.classList.add(verdict === "banned" ? "bad" : "done");
      showSkip(false);
      if (verdict === "clean") {
        finishLoader("ok");
        el.title.textContent = "Tài khoản an toàn";
        el.subtitle.textContent = "Không phát hiện lệnh cấm trên acc" + codeSuffix() + ". Bạn có thể dùng acc bình thường.";
        showResult("ok", "KHÔNG BAN — Tài khoản an toàn",
          "Acc dùng bình thường. Thông tin đăng nhập đã hiển thị ở trang đơn hàng.");
        if (state.mode === "buy") {
          showActions("Xem tài khoản ngay", function () { finish("clean"); });
        } else {
          showActions("Đóng", function () { close(true); });
        }
        el.footText.textContent = "Kiểm tra hoàn tất";
      } else if (verdict === "banned") {
        finishLoader("bad");
        el.title.textContent = "Tài khoản đã bị ban";
        el.subtitle.textContent = "Acc" + codeSuffix() + " đã bị Garena khóa.";
        if (state.mode === "buy") {
          showResult("bad", "ĐÃ BAN — Đã hoàn tiền",
            "Đã hoàn tiền, acc đã bị xóa khỏi hệ thống.");
          showActions("Đã hiểu", function () { finish("banned"); });
          el.footText.textContent = "Tiền đã về ví của bạn";
        } else {
          showResult("bad", "ĐÃ BAN — Tài khoản bị khóa",
            "Acc này đã bị Garena khóa. Acc random không được hoàn tiền.");
          showActions("Đóng", function () { close(true); });
          el.footText.textContent = "Kiểm tra hoàn tất";
        }
      } else {
        finishLoader(null);
        el.title.textContent = "Chưa xác định được";
        el.subtitle.textContent = "Hệ thống chưa đọc được tình trạng acc" + codeSuffix() + ". Acc vẫn giữ nguyên, chưa hoàn tiền.";
        showResult("warn", "CHƯA XÁC ĐỊNH — Cần kiểm tra lại",
          "Garena không trả về dữ liệu cấm. Bạn có thể bấm kiểm tra lại sau ít phút.");
        if (state.mode === "buy") {
          showActions("Xem tài khoản ngay", function () { finish("unknown"); },
            "Kiểm tra lại", function () { retry(); });
        } else {
          showActions("Đóng", function () { close(true); },
            "Kiểm tra lại", function () { retry(); });
        }
        el.footText.textContent = "Kiểm tra chưa kết luận được";
      }
      return;
    }

    /* status === "error" */
    finishLoader("bad");
    el.liveBadge.classList.remove("done");
    el.liveBadge.classList.add("err");
    el.liveText.textContent = "Lỗi";
    el.bar.classList.add("bad");
    setSteps(idx, idx);
    state.lastData = data;
    el.title.textContent = "Không kiểm tra được";
    el.subtitle.textContent = data.message || data.error || "Đã xảy ra lỗi trong lúc kiểm tra. Acc chưa bị trừ tiền, chưa bị xóa.";
    showResult("bad", "LỖI KIỂM TRA",
      data.message || data.error || "Không kết nối được máy chủ kiểm tra. Vui lòng thử lại.");
    showSkip(false);
    if (state.mode === "buy") {
      showActions("Xem tài khoản ngay", function () { finish("error"); },
        "Kiểm tra lại", function () { retry(); });
    } else {
      showActions("Đóng", function () { close(true); },
        "Kiểm tra lại", function () { retry(); });
    }
    el.footText.textContent = "Bạn có thể thử lại ngay";
  }

  function renderTimeout() {
    state.stopped = true;
    finishLoader(null);
    el.liveBadge.classList.add("done");
    el.liveText.textContent = "Quá lâu";
    el.title.textContent = "Kiểm tra quá lâu";
    el.subtitle.textContent = "Máy chủ kiểm tra chưa trả kết quả sau " + Math.round(state.timeoutMs / 60000) + " phút. Bạn có thể thử lại hoặc xem acc ngay — acc vẫn giữ nguyên.";
    showResult("warn", "KIỂM TRA QUÁ LÂU",
      "Tiến độ bị treo. Thử lại sẽ bắt đầu lần kiểm tra mới.");
    showSkip(false);
    if (state.mode === "buy") {
      showActions("Thử lại", function () { retry(); },
        "Bỏ qua, xem acc ngay", function () { skip(); });
    } else {
      showActions("Thử lại", function () { retry(); },
        "Đóng", function () { close(true); });
    }
    el.footText.textContent = "Bạn không bị kẹt ở màn này";
    if (typeof state.onTimeout === "function") state.onTimeout();
  }

  function showConn(show) {
    el.conn.classList.toggle("show", show);
  }

  function poll() {
    if (state.stopped || !state.active) return;
    if (Date.now() - state.startedAt > state.timeoutMs) {
      renderTimeout();
      return;
    }
    fetchJson(progressUrl(state.code), FETCH_TIMEOUT_MS).then(function (data) {
      if (state.stopped || !state.active) return;
      showConn(false);
      if (data && data.code) state.code = String(data.code);
      state.lastData = data;
      render(data);
      if (data && (data.status === "done" || data.status === "error")) {
        state.stopped = true;
        return;
      }
      state.timer = setTimeout(poll, POLL_INTERVAL_MS);
    }).catch(function () {
      if (state.stopped || !state.active) return;
      showConn(true);
      state.timer = setTimeout(poll, POLL_INTERVAL_MS);
    });
  }

  function retry() {
    if (!state.active) return;
    state.stopped = false;
    state.startedAt = Date.now();
    resetLoader();
    hideResult();
    hideActions();
    showConn(false);
    showSkip(true);
    render({ step: "connect_proxy", percent: 0, status: "running", code: state.code });
    poll();
  }

  function open(opts) {
    opts = opts || {};
    if (!getEls()) return false;
    if (state.active) close(true);
    state.active = true;
    state.stopped = false;
    state.code = String(opts.code || "");
    state.mode = opts.mode === "manual" ? "manual" : "buy";
    state.timeoutMs = opts.timeoutMs || POLL_TIMEOUT_MS;
    state.onSkip = typeof opts.onSkip === "function" ? opts.onSkip : null;
    state.onDone = typeof opts.onDone === "function" ? opts.onDone : null;
    state.onTimeout = typeof opts.onTimeout === "function" ? opts.onTimeout : null;
    state.startedAt = Date.now();
    state.lastData = null;
    resetLoader();
    hideResult();
    hideActions();
    showConn(false);
    showSkip(true);
    el.title.textContent = "Đang kiểm tra tài khoản" + codeSuffix();
    el.subtitle.textContent = "Hệ thống đang đăng nhập Garena và kiểm tra tình trạng acc. Vui lòng không tắt trang trong lúc chờ.";
    el.footText.textContent = "Vui lòng không tắt trang trong lúc kiểm tra";
    el.root.classList.add("open");
    render({ step: "connect_proxy", percent: 0, status: "running", code: state.code });
    poll();
    return true;
  }

  function close(silent) {
    if (!state.active && !el) return;
    state.active = false;
    state.stopped = true;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    if (!el) return;
    if (silent) state.silentClose = true;
    el.root.classList.remove("open");
    if (silent) {
      /* Observer doc class async — tra co lai sau 1 tick. */
      setTimeout(function () { state.silentClose = false; }, 0);
    }
  }

  function isOpen() {
    return !!(el && el.root.classList.contains("open"));
  }

  function getState() {
    return {
      active: state.active, code: state.code, mode: state.mode,
      stopped: state.stopped, open: isOpen()
    };
  }

  /* Dong modal bang X / bam nen / Esc (app.js gan san cho .modal-wrap):
     neu check dang chay thi coi nhu user bo qua (buy) hoac chi dung poll
     (manual) — khong de user ket o modal mua dang "dang xu ly" phia sau.
     close(silent=true) noi bo thi bo qua observer nho co silentClose. */
  function watchExternalClose() {
    var root = document.getElementById("checkModal");
    if (!root || typeof MutationObserver === "undefined") return;
    var obs = new MutationObserver(function () {
      if (root.classList.contains("open")) return;
      if (!state.active || state.silentClose) return;
      if (state.mode === "buy") skip();
      else close(true);
    });
    obs.observe(root, { attributes: true, attributeFilter: ["class"] });
  }

  function bindStatic() {
    var root = document.getElementById("checkModal");
    if (!root) return;
    getEls();
    el.btnSkip.addEventListener("click", function () {
      if (state.mode === "buy") skip();
      else close(true);
    });
    watchExternalClose();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindStatic);
  } else {
    bindStatic();
  }

  window.CheckLoading = {
    STEPS: STEPS,
    PROBE_TIMEOUT_MS: PROBE_TIMEOUT_MS,
    FETCH_TIMEOUT_MS: FETCH_TIMEOUT_MS,
    POLL_INTERVAL_MS: POLL_INTERVAL_MS,
    POLL_TIMEOUT_MS: POLL_TIMEOUT_MS,
    verdictOf: verdictOf,
    stepFromPercent: stepFromPercent,
    clampPct: clampPct,
    shouldAutoCheck: shouldAutoCheck,
    progressUrl: progressUrl,
    probeCheck: probeCheck,
    startManualCheck: startManualCheck,
    open: open,
    close: close,
    retry: retry,
    isOpen: isOpen,
    getState: getState
  };
})();
