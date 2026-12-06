// Applies the theme, font, and background color before first paint. A classic script, so it runs while the head is
// parsed; src/ui/theme.ts keeps the same keys up to date when the user changes the settings.
(function () {
  var pref = 'system';
  var font = 'system';
  var bg = '';
  try {
    pref = localStorage.getItem('nb.theme') || 'system';
    font = localStorage.getItem('nb.font') || 'system';
    bg = localStorage.getItem('nb.bg') || '';
  } catch (e) {
    // Storage unavailable: follow the system.
  }
  var root = document.documentElement;
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  if (font === 'sans' || font === 'serif' || font === 'mono') root.setAttribute('data-nb-font', font);
  var m = /^#([0-9a-f]{6})$/i.exec(bg);
  if (m) {
    var n = parseInt(m[1], 16);
    var rgb = ((n >> 16) & 255) + ' ' + ((n >> 8) & 255) + ' ' + (n & 255);
    root.style.setProperty('--nb-canvas', rgb);
    root.style.setProperty('--nb-bg', rgb);
  }
})();
