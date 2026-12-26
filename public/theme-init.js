// Applies the theme, contrast, font, font size, and custom theme variables before first paint.
// A classic script, so it runs while the head is parsed; src/ui/theme.ts keeps the same keys up to date.
(function () {
  var pref = 'system';
  var font = 'system';
  var fontSize = '14';
  var contrast = 'default';
  var varsJson = '';
  try {
    pref = localStorage.getItem('nb.theme') || 'system';
    font = localStorage.getItem('nb.font') || 'system';
    fontSize = localStorage.getItem('nb.fontSize') || '14';
    contrast = localStorage.getItem('nb.contrast') || 'default';
    varsJson = localStorage.getItem('nb.themeVars') || '';
  } catch (e) {
    // Storage unavailable: follow the system.
  }
  var root = document.documentElement;
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.classList.toggle('dark', dark);
  if (font === 'sans' || font === 'serif' || font === 'mono') root.setAttribute('data-nb-font', font);
  var sizeNum = Number(fontSize);
  if (sizeNum >= 12 && sizeNum <= 18 && sizeNum !== 14) root.style.fontSize = sizeNum + 'px';
  if (contrast === 'strong') root.setAttribute('data-nb-contrast', 'strong');
  if (varsJson) {
    try {
      var vars = JSON.parse(varsJson);
      if (vars && typeof vars === 'object') {
        root.setAttribute('data-nb-custom-theme', '1');
        for (var k in vars) {
          if (Object.prototype.hasOwnProperty.call(vars, k) && typeof vars[k] === 'string') {
            root.style.setProperty(k, vars[k]);
          }
        }
      }
    } catch (e) {
      // Malformed stored vars: ignore and let default CSS apply.
    }
  }
})();
