/* Frame-buster: chong clickjacking.
   GitHub Pages khong set duoc X-Frame-Options, va frame-ancestors trong
   <meta> CSP bi trinh duyet bo qua (chi co tac dung qua HTTP header).
   File rieng (khong inline) de khong vi pham CSP cua trang (script-src
   khong co 'unsafe-inline'). Chi chay khi trang BI NHUNG trong iframe —
   khong anh huong toi viec trang nhung Telegram (frame-src). */
(function () {
  "use strict";
  if (window.top !== window.self) {
    try { window.top.location.href = window.self.location.href; }
    catch (e) { /* iframe cross-origin/sandbox chan break-out: bo qua */ }
  }
})();
