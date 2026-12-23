import { defineConfig } from 'vite';
import fs from 'fs';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
// Lista do que o app baixa ao abrir, para funcionar inteiro sem internet.
const list = { name: 'lista-offline', apply: 'build', closeBundle() {
  const all = ['assets', 'fonts', 'ort', 'tess', 'pdfjs'].flatMap((d) => fs.readdirSync(`dist/${d}`, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !/LICENSE|\.map$|^KaTeX.*\.(woff|ttf)$/i.test(f.name)).map((f) => `${f.parentPath}/${f.name}`.replace(/\\/g, '/').replace(/^.*?dist\//, '')));
  fs.writeFileSync('dist/app.json', JSON.stringify(all.map((f) => [f, fs.statSync(`dist/${f}`).size])));
} };
export default defineConfig({ base: './', define: { __VERSION__: JSON.stringify(version) }, plugins: [list], resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] }, worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 2000 }, preview: { port: 4173 } });
