#!/usr/bin/env python3
"""Gera os PDFs do manual a partir dos .md de docs/manual.

Uso: python3 docs/manual/scripts/gerar-pdfs.py [pasta-de-saida]
Requer: pip install markdown · Node com Playwright (Chromium) · fontes Inter e Noto Color Emoji.

Saída: um PDF por perfil (com um anexo de noções gerais) e o manual completo.
"""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata

import markdown

AQUI = os.path.dirname(os.path.abspath(__file__))
MANUAL = os.path.dirname(AQUI)
SAIDA = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(MANUAL, "pdf"))
DATA = "Novembro de 2026"

MANUAIS = [
    # arquivo, prefixo de âncora, ícone, perfil, público, nome do pdf
    ("01-administrador.md", "adm", "🛡️", "Administrador", "Guia geral do sistema", "01-manual-administrador.pdf"),
    ("02-seinfra.md", "sei", "🏛️", "SEINFRA", "Secretaria de Infraestrutura", "02-manual-seinfra.pdf"),
    ("03-assistente.md", "ass", "🗒️", "Assistente", "Auxiliares da SEINFRA", "03-manual-assistente.pdf"),
    ("04-empresa.md", "emp", "🏢", "Empresa", "Despacho da empresa contratada", "04-manual-empresa.pdf"),
    ("05-gestor.md", "ges", "✅", "Gestor", "Responsável técnico da empresa", "05-manual-gestor.pdf"),
    ("06-equipe.md", "equ", "👷", "Equipe de Campo", "Equipes que executam o serviço", "06-manual-equipe.pdf"),
]
PREFIXO = {m[0]: m[1] for m in MANUAIS}
PREFIXO["README.md"] = "idx"
PDF_DE = {m[0]: m[5] for m in MANUAIS}

# O diagrama mermaid do índice vira um fluxo em HTML (o PDF não roda mermaid).
FLUXO = """
<div class="fluxo">
  <div class="passo"><b>📋 Aberta</b></div>
  <div class="seta">SEINFRA / Assistente<br>escolhe a empresa</div>
  <div class="passo"><b>📤 Encaminhada</b></div>
  <div class="seta">Empresa<br>escolhe a equipe</div>
  <div class="passo"><b>👥 Direcionada</b></div>
  <div class="seta">Equipe<br>foto de início</div>
  <div class="passo"><b>🔧 Em execução</b><small>⏸️ pausar / ▶️ retomar com foto</small></div>
  <div class="seta">Equipe<br>foto de conclusão</div>
  <div class="passo"><b>🕵️ Aguardando gestor</b></div>
  <div class="seta">Gestor<br>aprova</div>
  <div class="passo fim"><b>✅ Fechada</b></div>
</div>
<p class="fluxo-volta">❌ Se o gestor <b>rejeita</b>, a O.S. fica <b>🔄 Reaberta</b> e volta para a empresa escolher a equipe de novo (→ Direcionada).</p>
"""


def slug(texto):
    """Mesmo formato das âncoras do GitHub."""
    t = re.sub(r"<[^>]+>", "", texto).strip().lower()
    t = "".join(c for c in t if c in " -_" or unicodedata.category(c)[0] in "LN")
    return t.replace(" ", "-")


def blocos_com_figura(md):
    """Converte os trechos `<img align=...> ... <br clear="all">` em blocos texto + figura."""
    linhas = md.split("\n")
    saida, i = [], 0
    while i < len(linhas):
        ln = linhas[i]
        if ln.startswith("<img ") and "align=" in ln:
            imgs = [ln]
            j = i + 1
            while j < len(linhas) and linhas[j].startswith("<img "):
                imgs.append(linhas[j])
                j += 1
            corpo = []
            while j < len(linhas) and linhas[j].strip() != '<br clear="all">':
                corpo.append(linhas[j])
                j += 1
            figs = "".join(re.sub(r'\s(width|align)="[^"]*"', "", im) for im in imgs)
            classe = "duo" if len(imgs) == 1 else "par"
            saida += [
                f'<div class="{classe}" markdown="1">',
                '<div class="txt" markdown="1">', "", *corpo, "", "</div>",
                f'<div class="figs">{figs}</div>', "</div>", "",
            ]
            i = j + 1
            continue
        if ln.strip() == '<br clear="all">':
            i += 1
            continue
        saida.append(ln)
        i += 1
    return "\n".join(saida)


def para_html(arquivo, junto):
    """Markdown → HTML com âncoras prefixadas. `junto`: manuais que estão no mesmo PDF."""
    px = PREFIXO[arquivo]
    md = open(os.path.join(MANUAL, arquivo), encoding="utf-8").read()
    md = re.sub(r"^\[← Voltar ao índice\]\(\./README\.md\)\s*$", "", md, flags=re.M)
    md = re.sub(r"```mermaid.*?```", FLUXO, md, flags=re.S)
    md = blocos_com_figura(md)

    def link(m):
        txt, alvo = m.group(1), m.group(2)
        if alvo.startswith("http"):
            return m.group(0)
        arq, _, ancora = alvo.partition("#")
        arq = os.path.basename(arq) if arq else arquivo
        if arq in junto:
            return f"[{txt}](#{PREFIXO[arq]}-{ancora or 'inicio'})"
        if arq in PDF_DE:  # outro manual: aponta para o PDF dele
            return f"[{txt}]({PDF_DE[arq]})"
        return txt

    md = re.sub(r"(?<!!)\[([^\]]+)\]\(([^)]+)\)", link, md)
    corpo = markdown.markdown(md, extensions=["tables", "md_in_html", "sane_lists"])
    # ids nos títulos, no formato do GitHub e com prefixo do manual
    corpo = re.sub(
        r"<h([1-4])>(.*?)</h\1>",
        lambda m: f'<h{m.group(1)} id="{px}-{slug(m.group(2))}">{m.group(2)}</h{m.group(1)}>',
        corpo,
    )
    corpo = corpo.replace('src="img/', f'src="file://{MANUAL}/img/')
    return f'<section class="manual" id="{px}-inicio">{corpo}</section>'


def anexo_geral():
    """Trechos do índice que todo perfil precisa: fluxo, status, login e tela principal."""
    html_idx = para_html("README.md", {"README.md"})
    partes = re.split(r"(?=<h2 )", html_idx)
    manter = ("Como a O.S. anda", "Entrar e sair", "Partes da tela")
    sel = [p for p in partes if p.startswith("<h2") and any(k in p[:120] for k in manter)]
    sel = [re.sub(r"<hr\s*/?>", "", p).replace("</section>", "") for p in sel]
    return '<section class="manual anexo" id="idx-inicio"><h1>Anexo — Noções gerais do sistema</h1>' + "".join(sel) + "</section>"


def capa(icone, titulo, subtitulo):
    return f"""
<section class="capa">
  <div class="capa-topo">
    <div class="capa-org">PREFEITURA MUNICIPAL DE JOÃO PESSOA · SEINFRA</div>
    <div class="capa-icone">{icone}</div>
    <div class="capa-tipo">Manual do Usuário</div>
    <h1 class="capa-titulo">{html.escape(titulo)}</h1>
    <div class="capa-sub">{html.escape(subtitulo)}</div>
  </div>
  <div class="capa-rodape">
    <div><b>Sistema de Gestão de Ordens de Serviço</b><br>Secretaria de Infraestrutura</div>
    <div class="capa-data">{DATA}</div>
  </div>
  <p class="capa-nota">As telas deste manual usam dados fictícios (nomes, endereços, empresas e fotos ilustrativas).</p>
</section>"""


def sumario_completo():
    itens = "".join(
        f'<li><a href="#{px}-inicio"><span>{ic}</span> {perfil} <em>— {pub}</em></a></li>'
        for _, px, ic, perfil, pub, _ in MANUAIS
    )
    return f'<section class="sumario"><h1>Conteúdo</h1><ol><li><a href="#idx-inicio"><span>📘</span> Visão geral <em>— fluxo, permissões, login e tela principal</em></a></li>{itens}</ol></section>'


CSS = open(os.path.join(AQUI, "manual-pdf.css"), encoding="utf-8").read()


def documento(titulo, corpo):
    return f'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>{html.escape(titulo)}</title><style>{CSS}</style></head><body>{corpo}</body></html>'


def main():
    os.makedirs(SAIDA, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="manual-pdf-")
    trabalhos = []
    anexo = anexo_geral()
    for arq, px, ic, perfil, pub, pdf in MANUAIS:
        corpo = capa(ic, perfil, pub) + para_html(arq, {arq, "README.md"}) + anexo
        trabalhos.append((documento(f"Manual — {perfil}", corpo), pdf, f"Manual do Usuário · {perfil}"))
    todos = {m[0] for m in MANUAIS} | {"README.md"}
    corpo = capa("📘", "Manual Completo", "Todos os perfis de acesso") + sumario_completo() + para_html("README.md", todos)
    corpo += "".join(para_html(m[0], todos) for m in MANUAIS)
    trabalhos.append((documento("Manual completo", corpo), "00-manual-completo.pdf", "Manual do Usuário · Completo"))

    lista = []
    for doc, pdf, rodape in trabalhos:
        h = os.path.join(tmp, pdf.replace(".pdf", ".html"))
        open(h, "w", encoding="utf-8").write(doc)
        lista.append({"html": h, "pdf": os.path.join(SAIDA, pdf), "rodape": rodape})
    subprocess.run(["node", os.path.join(AQUI, "imprimir-pdf.js"), json.dumps(lista)], check=True)
    from pypdf import PdfReader, PdfWriter
    for it, (_, _, rodape) in zip(lista, trabalhos):
        w = PdfWriter()
        for parte in (".capa", ".corpo"):
            w.append(PdfReader(it["pdf"] + parte))
        w.add_metadata({"/Title": rodape, "/Author": "SEINFRA — Prefeitura Municipal de João Pessoa"})
        w.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
        with open(it["pdf"], "wb") as f:
            w.write(f)
        os.remove(it["pdf"] + ".capa")
        os.remove(it["pdf"] + ".corpo")
        print("PDF:", it["pdf"])


if __name__ == "__main__":
    main()
