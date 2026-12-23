import { render } from 'preact';
import './style.css';
import { html, useEffect, useState } from './ui/kit.js';
import { Home, About } from './ui/home.js';
import { Project } from './ui/project.js';
import { Camera, Confirm } from './ui/capture.js';
import { Editor } from './ui/editor.js';
import { preload } from './lib/models.js';

function App() {
  const [r, set] = useState(location.hash);
  useEffect(() => { const f = () => { set(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const [, a, id, sub, pg] = r.replace('#', '').split('/');
  if (a === 'sobre') return html`<${About}/>`;
  if (a !== 'p') return html`<${Home}/>`;
  if (sub === 'camera') return html`<${Camera} id=${id} key=${r}/>`;
  if (sub === 'recorte') return html`<${Confirm} id=${id} key=${id}/>`;
  if (sub === 'editar') return html`<${Editor} id=${id} pid=${pg} key=${pg}/>`;
  return html`<${Project} id=${id} key=${id}/>`;
}
const start = () => render(html`<${App}/>`, document.getElementById('app'));

// O service worker isola a página; na primeira visita é preciso recarregar uma vez.
(async () => {
  if ('serviceWorker' in navigator && isSecureContext && !import.meta.env.DEV) {
    try {
      await navigator.serviceWorker.register('./sw.js');
      if (!crossOriginIsolated && !sessionStorage.getItem('iso')) {
        await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 4000))]);
        sessionStorage.setItem('iso', '1');
        return location.reload();
      }
    } catch (e) { console.warn('Uso offline indisponível', e); }
  }
  start();
  preload();
})();
