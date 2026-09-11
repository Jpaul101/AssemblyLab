/* Uniform 60s SWR cache + skeleton for all hub pages — makes lesson, quiz, class feel identical.
 * Usage: UniformCache.restore(key, renderFn) tries 60s cache and renders instantly;
 *        UniformCache.save(key, data) persists; call after fresh fetch;
 *        UniformCache.skeleton(container, type) injects skel rows.
 * Invalidation: UniformCache.invalidate(prefix) clears keys starting with prefix.
 * TTL is 60s for all hubs per user request for uniformity.
 */
(function (global) {
  const TTL = 60000; // 60s uniform

  function get(key) {
    try {
      const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ts || Date.now() - p.ts > TTL) return null;
      return p.data;
    } catch (e) { return null; }
  }
  function set(key, data) {
    try {
      const payload = JSON.stringify({ ts: Date.now(), data });
      try { localStorage.setItem(key, payload); } catch (e) { sessionStorage.setItem(key, payload); }
    } catch (e) {}
  }
  function del(key) { try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch (e) {} }
  function invalidatePrefix(prefix) {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(prefix) === 0) keys.push(k); }
      for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k && k.indexOf(prefix) === 0) keys.push(k); }
      // dedupe
      [...new Set(keys)].forEach(k => del(k));
    } catch (e) {}
  }
  function restore(key, renderFn) {
    try {
      const data = get(key);
      if (data != null && typeof renderFn === 'function') {
        try { renderFn(data); return true; } catch (e) { return false; }
      }
    } catch (e) {}
    return false;
  }
  function skeleton(container, opts) {
    if (!container || container.dataset.skeletonInjected === 'true') return;
    opts = opts || {};
    const rows = opts.rows || 3;
    const style = opts.style || 'card'; // card | row | avatar
    let html = '';
    if (style === 'card') {
      html = Array(rows).fill(0).map(() => '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>').join('');
    } else if (style === 'avatar') {
      html = Array(rows).fill(0).map(() => '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:36px;height:36px;flex:0 0 36px;border-radius:50%;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>').join('');
    } else {
      html = Array(rows).fill(0).map(() => '<div class="skel skel-ln" style="height:12px;margin:10px 0;display:block;" aria-hidden="true"></div>').join('');
    }
    // only inject if empty or contains only empty illustration
    if (!container.innerHTML.trim() || container.querySelector('.empty-illustration')) {
      container.dataset.skeletonInjected = 'true';
      const prev = container.innerHTML;
      container.innerHTML = html + '<span class="sr-only">Loading…</span>';
      // keep prev for a11y? not needed
      setTimeout(() => { try { container.dataset.skeletonInjected = 'false'; } catch(e){} }, 800);
    }
  }

  global.UniformCache = { TTL, get, set, del, invalidatePrefix, restore, skeleton,
    save: set, load: get, clear: del, clearPrefix: invalidatePrefix,
    hit: (key) => get(key) != null
  };
})(typeof window !== 'undefined' ? window : globalThis);
