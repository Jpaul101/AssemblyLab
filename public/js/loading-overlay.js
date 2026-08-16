(function(){
  // Minimal global LoadingOverlay API
  function ensureRoot(){
    var root = document.getElementById('global-loading-overlay');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'global-loading-overlay';
    root.className = 'loading-overlay';

    root.innerHTML = '<div class="loading-card">'
      + '<div class="spinner" aria-hidden="true"></div>'
      + '<div class="loading-text">Loading...</div>'
      + '</div>';

    document.body.appendChild(root);
    return root;
  }

  function show(message){
    var root = ensureRoot();
    if (message) {
      var text = root.querySelector('.loading-text');
      if (text) text.textContent = message;
    }
    root.classList.add('active');
  }

  function hide(){
    var root = document.getElementById('global-loading-overlay');
    if (!root) return;
    root.classList.remove('active');
  }

  // Expose on window so pages can call LoadingOverlay.show/hide
  window.LoadingOverlay = {
    show: show,
    hide: hide
  };
})();
