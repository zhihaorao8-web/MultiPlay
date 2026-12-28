(function () {
  var screen = document.getElementById('opening');
  var retry = screen.querySelector('button');
  retry.addEventListener('click',function () { window.location.reload(); });
  setTimeout(function () {
    if (screen.hidden) return;
    document.getElementById('hint').textContent = '阅读器未能就绪，请重试';
    retry.hidden = false;
  },8000);
})();
