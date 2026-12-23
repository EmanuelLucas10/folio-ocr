import { defineConfig } from 'vite';
export default defineConfig({ base: './', resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] }, worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 2000 }, preview: { port: 4173 } });
