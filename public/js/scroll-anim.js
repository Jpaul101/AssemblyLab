(function(){
  // Scroll / reveal helper
  var DEFAULT = { containerSelector: '.results-list', itemSelector: '.result-item', threshold: 0.08, staggerMs: 60, maxDelayMs: 360 };

  function setIndices(container, itemSelector, staggerMs, maxDelayMs) {
    var items = Array.prototype.slice.call(container.querySelectorAll(itemSelector));
    items.forEach(function(it, i){
      // Cap delay so long lists do not feel sluggish.
      var d = Math.min(i * staggerMs, maxDelayMs);
      try { it.style.setProperty('--item-delay', String(d) + 'ms'); } catch(e){}
    });
  }

  function initContainer(container, cfg) {
    if (!container) return;
    var itemSel = cfg.itemSelector;
    // set initial indices
    setIndices(container, itemSel, cfg.staggerMs, cfg.maxDelayMs);

    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if (entry.isIntersecting) {
          entry.target.classList.add('show');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: cfg.threshold, rootMargin: '0px 0px -8% 0px' });

    // observe existing items
    container.querySelectorAll(itemSel).forEach(function(node){ io.observe(node); });

    // watch for added nodes and set index + observe
    var mo = new MutationObserver(function(records){
      var added = [];
      records.forEach(function(r){ r.addedNodes && r.addedNodes.forEach(function(n){ if (n.nodeType===1) added.push(n); }); });
      if (!added.length) return;
      // recompute indices for whole container to keep ordering
      setIndices(container, itemSel, cfg.staggerMs, cfg.maxDelayMs);
      added.forEach(function(n){
        if (n.matches && n.matches(itemSel)) io.observe(n);
        n.querySelectorAll && n.querySelectorAll(itemSel).forEach(function(x){ io.observe(x); });
      });
    });
    mo.observe(container, { childList: true, subtree: true });
  }

  function init(cfg) {
    cfg = cfg || {};
    var c = {
      containerSelector: cfg.containerSelector || DEFAULT.containerSelector,
      itemSelector: cfg.itemSelector || DEFAULT.itemSelector,
      threshold: (typeof cfg.threshold==='number' ? cfg.threshold : DEFAULT.threshold),
      staggerMs: (typeof cfg.staggerMs==='number' ? cfg.staggerMs : DEFAULT.staggerMs),
      maxDelayMs: (typeof cfg.maxDelayMs==='number' ? cfg.maxDelayMs : DEFAULT.maxDelayMs)
    };
    // expose stagger via CSS variable on root so CSS can reference it if desired
    try { document.documentElement.style.setProperty('--scroll-stagger-ms', String(c.staggerMs) + 'ms'); } catch(e){}
    var containers = document.querySelectorAll(c.containerSelector);
    containers.forEach(function(container){ initContainer(container, c); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ init(); }); else init();

  // allow manual init/config if needed
  window.ScrollAnim = { init: init };
})();
