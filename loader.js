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
  // order on home). store-layout.js removes this; the timer is a failsafe if scripts fail.
  var path = location.pathname;
  if (!/\/product\.html$/.test(path) && path.indexOf('/perfume/') !== 0) {
    var root = document.documentElement;
    root.setAttribute('data-store-booting', '');
    setTimeout(function () { root.removeAttribute('data-store-booting'); }, 3000);
  }
})();
