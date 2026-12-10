/* Theme loader. Runs before the page paints so there is no colour flash. */
(function () {
  var THEMES = {
    paper: '#fffdf8', graphite: '#1d1d22', sage: '#fbfcf9', brutal: '#f3d86f',
  };
  function stored() { try { return localStorage.getItem('rp-theme'); } catch (e) { return null; } }
  function pick() {
    var t = stored();
    if (t && THEMES[t]) return t;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'graphite' : 'paper';
  }
  function apply(name) {
    if (!THEMES[name]) name = 'paper';
    document.documentElement.setAttribute('data-theme', name);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEMES[name]);
    return name;
  }
  window.RPTheme = {
    list: [
      { id: 'paper', name: 'Paper', c: { bg: '#f5f1e8', surface: '#fffdf8', text: '#2a251e', accent: '#a9431c', bc: 'rgba(42,37,30,.13)' } },
      { id: 'graphite', name: 'Graphite', c: { bg: '#16161a', surface: '#1d1d22', text: '#e6e4e0', accent: '#e09a6e', bc: 'rgba(230,228,224,.12)' } },
      { id: 'sage', name: 'Sage', c: { bg: '#f1f4ee', surface: '#fbfcf9', text: '#1f2a22', accent: '#46784f', bc: 'rgba(31,42,34,.13)' } },
      { id: 'brutal', name: 'Neubrutalism', c: { bg: '#fdf5dc', surface: '#fffef8', text: '#1a1a1a', accent: '#f47c5c', bc: '#1a1a1a' } },
    ],
    current: function () { return document.documentElement.getAttribute('data-theme') || 'paper'; },
    set: function (name) {
      var el = document.documentElement; el.classList.add('theme-fade');
      setTimeout(function () { el.classList.remove('theme-fade'); }, 400);
      name = apply(name); try { localStorage.setItem('rp-theme', name); } catch (e) { /* ignore */ } return name; },
  };
  apply(pick());
})();
