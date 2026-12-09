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
})();
