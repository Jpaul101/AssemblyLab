// page-transitions.js
// Fades page in on load and fades out on internal navigation clicks.
(function () {
  const DURATION = 320; // ms - matches CSS transition

  function isLocalLink(a) {
    if (!a || !a.getAttribute) return false;
    const href = a.getAttribute('href');
    if (!href) return false;
    if (href.startsWith('#')) return false;
    if (href.startsWith('mailto:') || href.startsWith('tel:')) return false;
    if (a.target === '_blank') return false;
    // external absolute URL (http/https) - allow if same origin
    try {
      const url = new URL(href, location.href);
      return url.origin === location.origin;
    } catch (e) {
      return true; // relative URL
    }
  }

  function init() {
    try {
      // Fade in
      requestAnimationFrame(() => {
        document.body.style.opacity = '1';
      });

      // Intercept clicks on anchor links
      document.addEventListener('click', function (ev) {
        const a = ev.target.closest && ev.target.closest('a');
        if (!a) return;
        if (!isLocalLink(a)) return;
        const href = a.getAttribute('href');
        if (!href) return;

        ev.preventDefault();
        // start fade-out
        document.body.style.opacity = '0';
        setTimeout(() => {
          location.href = href;
        }, DURATION);
      });

      // Also fade out on form submit navigation (non-AJAX)
      document.addEventListener('submit', function (ev) {
        const form = ev.target;
        if (!form || !form.action) return;
        // Let submission proceed but fade out first
        document.body.style.opacity = '0';
      }, true);
    } catch (e) {
      console.warn('page-transitions init failed', e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
