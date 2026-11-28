(function () {
  function hideLoader() {
    var l = document.getElementById('loader');
    if (l && !l.classList.contains('done')) l.classList.add('done');
  }
  setTimeout(hideLoader, 350);
  window.addEventListener('load', hideLoader);
  document.addEventListener('DOMContentLoaded', hideLoader);
})();
