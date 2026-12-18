document.getElementById('search-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var q = document.getElementById('search-input').value.trim();
  if (!q) return;

  // Block dangerous schemes in New Tab search box as well
  if (/^(file|javascript|data|vbscript|ms-msdt|search-ms):/i.test(q)) {
    return;
  }

  if (/^https?:\/\//i.test(q)) {
    window.location.href = q;
  } else if (!/\s/.test(q) && (/^localhost(:\d+)?(\/|$)/i.test(q) || /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(:\d+)?(\/|$)/.test(q))) {
    var scheme = /^localhost(:\d+)?(\/|$)/i.test(q) ? 'http://' : 'https://';
    window.location.href = scheme + q;
  } else {
    window.location.href = 'https://www.google.com/search?q=' + encodeURIComponent(q);
  }
});
