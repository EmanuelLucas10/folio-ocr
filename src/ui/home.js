import { html, useData, useEffect, useState, Icon, Img, go, pick } from './kit.js';
import * as db from '../lib/store.js';
import { addFiles } from '../lib/ocr.js';
import { load, onLoad, preload } from '../lib/models.js';

export const Bar = ({ children }) => html`<header class="bar"><a class="brand" href="#/"><img src="./logo.svg" alt=""/><span><b>Fólio OCR</b><small>por Emanuel Lucas</small></span></a><span class="sp"/>${children}</header>`;
const mb = (n) => Math.round(n / 1e6);
export function Models() {
  const [, f] = useState(0);
  useEffect(() => onLoad(() => f((n) => n + 1)), []);
  if (load.state === 'get') return html`<div class="note" role="status"><div><b>Preparando o app para funcionar sem internet.</b> ${mb(load.got)} de ${mb(load.total)} MB, só nesta primeira vez. ${load.read ? 'A leitura já pode ser usada.' : 'Você já pode fotografar.'}<progress max="1" value=${load.got / load.total}/></div></div>`;
  if (load.state === 'err') return html`<div class="note err" role="alert"><div>O download dos modelos de leitura parou. ${navigator.onLine ? 'Tente de novo.' : 'Ele continua quando a internet voltar.'}</div><button class="b" onClick=${preload}>Tentar de novo</button></div>`;
  return null;
}
const ACCEPT = 'image/*,application/pdf,.pdf';

export function Home() {
  const [msg, setMsg] = useState(''), [err, setErr] = useState('');
  const list = useData(async () => Promise.all((await db.projects()).map(async (p) => { const g = await db.pages(p.id); return { p, n: g.length, done: g.filter((x) => x.state === 'done').length, cover: (g.find((x) => x.cover) || g[0])?.thumb }; })), []);
  const scan = async () => go(`/p/${(await db.newProject({ kind: 'livro' })).id}/camera`);
  const files = async () => {
    const f = await pick(ACCEPT, true);
    if (!f.length) return;
    const p = await db.newProject({ kind: 'arquivo', title: f[0].name.replace(/\.[^.]+$/, '') });
    setMsg('Abrindo arquivos…');
    const e = await addFiles(p.id, f, setMsg);
    setMsg('');
    if (e.length) setErr(e.join(' '));
    const g = await db.pages(p.id);
    if (!g.length) return db.dropProject(p.id);
    go(g.some((x) => x.state === 'crop') ? `/p/${p.id}/recorte` : `/p/${p.id}`);
  };
  const restore = async () => { const [f] = await pick('.zip,.folio', false); if (f) try { setMsg('Restaurando…'); go('/p/' + (await db.restore(f)).id); } catch (e) { setErr(e.message); } finally { setMsg(''); } };
  return html`<${Bar}><a class="b t" href="#/sobre">Sobre</a></>
  <main>
    <section class="hero"><div><h1>Da página fotografada ao texto, com tudo no lugar.</h1>
      <p>Fotografe um livro ou abra um arquivo. O Fólio lê, recria a página e gera e-book, PDF ou Word sem enviar nada para a internet.</p>
      <div class="row"><button class="b p" onClick=${scan}><${Icon} n="cam"/>Escanear livro</button><button class="b" onClick=${files} disabled=${!!msg}><${Icon} n="file"/>Converter arquivos</button></div>
      ${msg && html`<p role="status">${msg}</p>`}${err && html`<div class="note err" role="alert">${err}</div>`}</div>
      <div class="demo" aria-hidden="true"><div class="a"><h3>Capítulo 1</h3>Era uma casa de esquina, com janelas altas e um relógio que ninguém lembrava de ter dado corda.<i>7</i></div><div class="z"><h3>Capítulo 1</h3>Era uma casa de esquina, com janelas altas e um relógio que ninguém lembrava de ter dado corda.<i>7</i></div></div>
    </section>
    <${Models}/>
    <div class="sec"><h2>Biblioteca</h2><button class="b t" onClick=${restore}>Restaurar cópia</button></div>
    ${list && !list.length && html`<p class="mut">Seus livros e documentos aparecem aqui e ficam guardados neste aparelho.</p>`}
    <div class="shelf">${list?.map(({ p, n, done, cover }) => html`<a class="vol" key=${p.id} href=${'#/p/' + p.id}><div class="cv">${cover ? html`<${Img} blob=${cover} alt=""/>` : html`<span>${p.title || 'Sem título'}</span>`}</div><h3>${p.title || 'Sem título'}</h3><small>${n ? `${done} de ${n} ${n === 1 ? 'página lida' : 'páginas lidas'}` : 'Sem páginas'}</small></a>`)}</div>
    <footer class="ver">Fólio OCR, versão ${__VERSION__}</footer>
  </main>`;
}

export const About = () => html`<${Bar}/><main class="about"><h1>Sobre o Fólio</h1>
  <p>O Fólio OCR, por Emanuel Lucas, transforma fotos, imagens e PDFs em texto e e-book. A leitura acontece no seu navegador: páginas, textos e livros não saem do aparelho.</p>
  <h2>O que vai pela internet</h2><p>Ao abrir pela primeira vez, o app baixa tudo o que usa: os modelos do Indra OCR, do site Hugging Face (cerca de 41 MB), e os arquivos do próprio app (cerca de 32 MB). Depois disso, funciona sem conexão.</p>
  <h2>Cuide da sua biblioteca</h2><p>Os livros ficam no armazenamento do navegador. Limpar os dados do site apaga tudo, e o iPhone pode apagar sites pouco usados. Instale o app na tela inicial e use “Salvar cópia” dentro de cada livro.</p>
  <h2>Limites</h2><p>Cada página é refeita em fundo branco. Só ilustrações vêm da foto, e também a capa ilustrada e a fórmula cuja leitura não confere. A fonte recriada é a mais parecida entre seis fontes livres, não a original. Fórmulas são sempre marcadas para revisão. Letra de mão costuma ter erros. Papel branco sobre fundo branco pode precisar de ajuste manual dos cantos.</p>
  <h2>Uso pessoal</h2><p>Digitalize livros que são seus e respeite os direitos autorais ao compartilhar.</p>
  <h2>Créditos e licenças</h2><p><a href="https://github.com/datalab-to/indra">Indra OCR</a>, da Datalab: código Apache 2.0, portado e modificado; modelos sob OpenRAIL-M modificada, gratuitos para uso pessoal, com restrições comerciais. <a href="https://github.com/naptha/tesseract.js">Tesseract.js</a>: Apache 2.0. ONNX Runtime, pdf-lib, docx, JSZip, KaTeX e Preact: MIT. PDF.js e htm: Apache 2.0. Fontes Tinos, Arimo, Cousine, EB Garamond, Libre Baskerville e Source Sans 3: SIL Open Font License.</p>
  <p><a class="b" href="#/">Voltar à biblioteca</a></p></main>`;
