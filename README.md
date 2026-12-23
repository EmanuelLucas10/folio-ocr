# Fólio OCR | por Emanuel Lucas

Transforma fotos de livros, imagens e PDFs em texto editável, e-book, PDF pesquisável e Word, mantendo cada elemento no lugar. Funciona no navegador do computador e do celular. As páginas não saem do aparelho.

**Abrir o app:** https://emanuellucas10.github.io/folio-ocr/

## O que faz

- Fotografa a capa e depois as páginas, encontra as bordas do papel e separa duas páginas abertas (você confirma o recorte).
- Lê com o **Indra OCR** e confere os trechos incertos com o **Tesseract**. O que diverge fica marcado para revisão.
- Recria a página com texto real, na posição medida, usando a mais parecida entre seis fontes livres; ou mantém a imagem original com texto invisível por cima (fac-símile).
- Preserva número da página, cabeçalho, tabelas, figuras e fios. Fórmulas aparecem como recorte da imagem, com LaTeX/MathML no EPUB refluível.
- Exporta Word, EPUB de layout fixo, EPUB refluível e PDF pesquisável.
- Depois da primeira leitura, funciona sem internet.

## Limites

- A fonte é parecida, não a original.
- Letra de mão e páginas muito curvas costumam ter erros.
- No Word, a posição é aproximada: cada bloco vira um quadro.
- Os livros ficam no armazenamento do navegador. Use “Salvar cópia” para guardá-los.

## Desenvolvimento

```
npm ci
npm run dev      # desenvolvimento
npm run build    # gera dist/
node tests/e2e.mjs foto.jpg a      # percurso completo no Chrome
node tests/e2e2.mjs                # câmera, PDF, celular, cópia e uso sem internet (precisa de tests/out/camera.mjpeg e do PDF gerado por: node tests/e2e.mjs texto.png,tabela.png b)
```

As páginas em `tests/pages` são fictícias e foram geradas para os testes. Os modelos do Indra são baixados do Hugging Face na primeira leitura e não fazem parte deste repositório.

## Licenças

Veja [NOTICE.md](NOTICE.md). Digitalize livros que são seus e respeite os direitos autorais.
