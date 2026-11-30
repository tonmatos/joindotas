// Keep relative asset links anchored to the site even after pushState changes the page's depth.
{
  const root = new URL('.', document.currentScript.src);
  const base = document.querySelector('base');
  if (base) base.href = root.href;

  if (root.href === 'https://tonmatos.github.io/joindotas/') {
    const destination = new URL('https://joindotas.pages.dev/');
    destination.pathname += location.pathname.slice(root.pathname.length);
    destination.search = location.search;
    destination.hash = location.hash;
    location.replace(destination.href);
  }
}
