window.__applyPKTheme = function (theme) {
  if (!theme || typeof theme !== 'object') return;
  const p = theme.palette || {};
  const root = document.documentElement;
  if (/^#[0-9a-fA-F]{6}$/.test(p.primary || '')) root.style.setProperty('--primary', p.primary);
  if (/^#[0-9a-fA-F]{6}$/.test(p.secondary || '')) root.style.setProperty('--secondary', p.secondary);
  if (/^#[0-9a-fA-F]{6}$/.test(p.accent || '')) root.style.setProperty('--accent', p.accent);
  if (/^#[0-9a-fA-F]{6}$/.test(p.surface || '')) root.style.setProperty('--surface', p.surface);
  if (/^#[0-9a-fA-F]{6}$/.test(p.deep || '')) root.style.setProperty('--deep', p.deep);

  const bg = document.getElementById('bg-wallpaper');
  if (bg) {
    if (
      typeof theme.wallpaperDataUrl === 'string' &&
      /^data:image\/(png|jpeg|webp|avif);base64,[A-Za-z0-9+/=]+$/.test(theme.wallpaperDataUrl)
    ) {
      bg.style.backgroundImage = 'url("' + theme.wallpaperDataUrl + '")';
    } else {
      bg.style.backgroundImage = '';
    }
  }
};

document.getElementById('search-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var q = document.getElementById('search-input').value.trim();
  if (!q) return;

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
