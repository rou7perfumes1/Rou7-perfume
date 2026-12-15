(function () {
  function hideLoader() {
    var l = document.getElementById('loader');
    if (l && !l.classList.contains('done')) {
      l.classList.add('done');
      setTimeout(function () { l.style.display = 'none'; }, 180);
    }
  }
  if (document.readyState !== 'loading') hideLoader();
  else document.addEventListener('DOMContentLoaded', hideLoader, { once: true });
  setTimeout(hideLoader, 120);

  // The store page (index.html) holds every section of every page in one fixed order, and
  // store-layout.js picks and orders the ones this page shows. Until it has, keep the sections
  // out of sight, or a reload flashes the home sections on /reviews, /shop... (and the default
  // order on home). store-layout.js removes this. Failsafe: a few seconds after the page's
  // scripts have run (DOMContentLoaded), not after a fixed time, so a slow connection that
  // takes long to download the scripts still never sees the wrong sections.
  var path = location.pathname;
  if (!/\/product\.html$/.test(path) && path.indexOf('/perfume/') !== 0) {
    var root = document.documentElement;
    root.setAttribute('data-store-booting', '');
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(function () { root.removeAttribute('data-store-booting'); }, 4000);
    }, { once: true });
  }
})();
