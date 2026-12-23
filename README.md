# Fólio OCR | por Emanuel Lucas

Transforma fotos de livros, imagens e PDFs em texto editável, e-book, PDF pesquisável e Word, mantendo cada elemento no lugar. Funciona no navegador do computador e do celular. As páginas não saem do aparelho.

**Abrir o app:** https://emanuellucas10.github.io/folio-ocr/

## O que faz

- Fotografa a capa e depois as páginas, no modo manual ou Flash (dispara sozinho quando a imagem está focada e parada por um segundo). O modo de duas páginas, com o celular na horizontal, encontra o livro aberto e a dobra.
- Encontra as bordas do papel, com lupa para o ajuste fino dos cantos, e endireita folhas curvas pelas linhas do texto.
- Lê com o **Indra OCR** e confere os trechos incertos com o **Tesseract**. O que diverge fica marcado para revisão.
- Recria a página com texto real, na posição medida, usando a mais parecida entre seis fontes livres; ou mantém a imagem original com texto invisível por cima (fac-símile).
- Refaz cada página em fundo branco, sem a foto por baixo: texto, tabelas, fios e fórmulas são desenhados de novo. Só ilustrações vêm da imagem, e também a capa ilustrada e a fórmula cuja leitura não confere com a original.
- Preserva número da página, cabeçalho e figuras. Fórmulas saem em MathML no EPUB refluível.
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
node tests/e2e2.mjs                # celular, câmera, PDF, cópia e uso sem internet
node tests/e2e3.mjs 1              # Flash e manual; pede vídeos de câmera em tests/out (flash1.mjpeg e flash2.mjpeg)
node tests/e2e2.mjs                # câmera, PDF, celular, cópia e uso sem internet (precisa de tests/out/camera.mjpeg e do PDF gerado por: node tests/e2e.mjs texto.png,tabela.png b)
```

As páginas em `tests/pages` são fictícias e foram geradas para os testes. Os modelos do Indra são baixados do Hugging Face quando o site abre pela primeira vez (cerca de 73 MB com os arquivos do app) e não fazem parte deste repositório.

## Licenças

Veja [NOTICE.md](NOTICE.md). Digitalize livros que são seus e respeite os direitos autorais.
