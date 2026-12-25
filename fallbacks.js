// Defensive fallbacks for optional UI libraries. Kept external so CSP can block inline scripts.
if (typeof window.lucide === 'undefined') {
  window.lucide = { createIcons: function () {} };
}
if (typeof window.Chart === 'undefined') {
  window.Chart = function () {
    return { destroy: function () {}, update: function () {} };
  };
}
