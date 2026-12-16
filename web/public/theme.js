// Tema antes de pintar (evita un destello claro en modo oscuro). Fichero aparte para
// que la política de seguridad (CSP) no tenga que permitir scripts en línea.
try {
  var t = localStorage.getItem('rocio-theme');
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
} catch (e) {}
