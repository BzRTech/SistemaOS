# Regenerar as telas do manual

As capturas em `../img/` saem de um banco **vazio**, populado com dados fictícios.
Use estes scripts para refazê-las quando a interface mudar. **Nunca** rode o
`seed` contra o banco de produção.

Pré-requisitos: Node 20+, PostgreSQL local e Playwright com Chromium
(`npm i playwright && npx playwright install chromium`).

```bash
# 1) sobe o app legado com um banco vazio e o admin esperado pelos scripts
createdb sistemaos_manual
DATABASE_URL=postgresql://localhost/sistemaos_manual PORT=3055 \
ADMIN_EMAIL=admin@prefeitura.gov.br ADMIN_SENHA=admin123 \
  node legacy/server.js &

# 2) cria usuários de todos os perfis e O.S. em todos os status
node docs/manual/scripts/seed-dados-exemplo.js

# 3) captura as telas (todas ou só alguns roteiros: comum admin seinfra assistente empresa gestor equipe)
LANG=pt_BR.UTF-8 node docs/manual/scripts/capturar-telas.js /tmp/telas
```

`BASE_URL` muda o endereço do app (padrão `http://localhost:3055`). As telas de
celular saem em 390×844 e as de computador em 1366×860, ambas em escala 2×.
Antes de copiar para `../img/`, reduza as imagens (as do manual foram
quantizadas para 256 cores).

## Gerar os PDFs

```bash
pip install markdown pypdf
python3 docs/manual/scripts/gerar-pdfs.py        # saída em docs/manual/pdf/
```

Gera um PDF por perfil (capa, manual e um anexo com fluxo, login e tela
principal) e o `00-manual-completo.pdf`. Usa Node + Playwright (Chromium) e as
fontes Inter e Noto Color Emoji. O visual fica em `manual-pdf.css`.
