// Captura as telas do manual por perfil. Uso: node capture.js <saida> [perfil...]
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const B = process.env.BASE_URL || 'http://localhost:3055';
const OUT = process.argv[2]; const SO = process.argv.slice(3);
const MOB = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Fortaleza' };
const DESK = { viewport: { width: 1366, height: 860 }, deviceScaleFactor: 2, locale: 'pt-BR', timezoneId: 'America/Fortaleza' };
const CRED = {
  admin: ['admin@prefeitura.gov.br', 'admin123'], seinfra: ['ana.seinfra@prefeitura.gov.br', 'senha123'],
  assistente: ['bruno.assistente@prefeitura.gov.br', 'senha123'], empresa: ['carlos@construtoraalfa.com.br', 'senha123'],
  gestor: ['daniela.gestora@construtoraalfa.com.br', 'senha123'], equipe: ['equipe1@construtoraalfa.com.br', 'senha123'],
};
let IDS = {};
async function ids() {
  const t = (await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: CRED.admin[0], senha: CRED.admin[1] }) })).json()).token;
  const l = await (await fetch(B + '/api/ordens', { headers: { Authorization: 'Bearer ' + t } })).json();
  for (const o of l) IDS[o.numero.slice(-2)] = o.id;
}
async function nova(br, perfil, desk) {
  const ctx = await br.newContext(desk ? DESK : MOB);
  await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation({ latitude: -7.1183, longitude: -34.8297 });
  // tiles externos de mapa não estão disponíveis aqui — evita espera
  await ctx.route(/tile\.openstreetmap|googleapis|gstatic/, r => r.abort());
  const p = await ctx.newPage();
  p.on('dialog', d => d.dismiss());
  await p.goto(B + '/login.html');
  const [email, senha] = CRED[perfil];
  await p.fill('input[type=email]', email); await p.fill('input[type=password]', senha);
  await Promise.all([p.waitForURL(/index\.html/), p.keyboard.press('Enter')]);
  await p.waitForSelector('.os-card, .empty-state, .vazio', { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(900);
  return p;
}
const dir = perfil => { const d = path.join(OUT, perfil); fs.mkdirSync(d, { recursive: true }); return d; };
async function shot(p, perfil, nome, opts = {}) { await p.waitForTimeout(opts.wait ?? 400); await p.screenshot({ path: path.join(dir(perfil), nome + '.png'), fullPage: !!opts.full }); console.log(perfil + '/' + nome); }
async function abrir(p, n) { await p.evaluate(id => abrirDetalhes(id), IDS[n]); await p.waitForTimeout(1200); }
async function fechar(p) { await p.evaluate(() => fecharModal()); await p.waitForTimeout(300); }
// rola o modal até o elemento que contém o texto
async function rolarModal(p, texto, margem = 70) {
  await p.evaluate(([t, m]) => {
    const ov = document.getElementById('modalDetalhes');
    const el = [...ov.querySelectorAll('.form-card-title, .form-card, button, div')].find(e => e.textContent.trim().startsWith(t));
    if (el) ov.scrollTop = el.getBoundingClientRect().top + ov.scrollTop - m;
  }, [texto, margem]);
  await p.waitForTimeout(300);
}
async function rolarPagina(p, texto, margem = 10) {
  await p.evaluate(([t, m]) => {
    const el = [...document.querySelectorAll('.form-card-title, .form-card, h2, h3, label, .card, section, div')].find(e => e.offsetParent && e.textContent.trim().startsWith(t));
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - m);
  }, [texto, margem]);
  await p.waitForTimeout(300);
}
async function secao(p, s) { await p.evaluate(s => showSection(s), s); await p.waitForTimeout(700); window_scroll(p, 0); }
async function window_scroll(p, y) { await p.evaluate(y => window.scrollTo(0, y), y); }
async function config(p) { await p.evaluate(() => toggleConfig()); await p.waitForTimeout(500); }
async function chip(p, st) { await p.evaluate(st => setFiltro(st, document.querySelector(`.chip[data-status="${st}"]`)), st); await p.waitForTimeout(400); }


// rola a página (ou o modal aberto) até o card que contém o seletor/texto
async function ate(p, alvo, margem = 70) {
  await p.evaluate(([alvo, m]) => {
    const ov = document.getElementById('modalDetalhes');
    const raiz = ov && ov.classList.contains('open') ? ov : document;
    let el = alvo.startsWith('#') || alvo.startsWith('.') ? raiz.querySelector(alvo)
      : [...raiz.querySelectorAll('.form-card-title, .card-titulo, h1, h2, h3, button, label')].find(e => e.offsetParent && e.textContent.trim().startsWith(alvo));
    if (!el) return;
    el = el.closest('.form-card, .card') || el;
    if (raiz === ov) ov.scrollTop = el.getBoundingClientRect().top + ov.scrollTop - m;
    else window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - m);
  }, [alvo, margem]);
  await p.waitForTimeout(350);
}
async function lista(p, P) { await shot(p, P, 'lista'); await config(p); await shot(p, P, 'menu-usuario'); await config(p); }
const roteiros = {
  async comum(br) {
    const ctx = await br.newContext(MOB); const p = await ctx.newPage();
    await p.goto(B + '/login.html'); await p.waitForTimeout(500); await shot(p, 'comum', 'login');
    await p.fill('input[type=email]', 'ana.seinfra@prefeitura.gov.br'); await p.fill('input[type=password]', 'errada');
    await p.keyboard.press('Enter'); await p.waitForTimeout(1200); await shot(p, 'comum', 'login-erro');
    await ctx.close();
  },
  async admin(br) {
    const P = 'admin'; const p = await nova(br, P);
    await lista(p, P);
    await p.fill('#buscaInput', 'Tambaú'); await p.evaluate(() => filtrarOS('Tambaú')); await shot(p, P, 'busca');
    await p.fill('#buscaInput', ''); await p.evaluate(() => filtrarOS(''));
    await chip(p, 'aguardando_gestor'); await shot(p, P, 'filtro-status'); await chip(p, 'todos');
    await secao(p, 'nova'); await shot(p, P, 'nova-topo');
    await p.selectOption('#novaTipo', 'Pavimentação / Asfalto');
    await p.fill('#novaDescricao', 'Buraco na pista próximo ao semáforo.');
    await p.fill('#novaTag', 'Ouvidoria'); await p.fill('#novaEndereco', 'Av. Presidente Epitácio Pessoa, 2300'); await p.fill('#novaBairro', 'Miramar');
    await p.fill('#novaReferencia', 'Em frente ao posto'); await p.fill('#novaCoordenadas', '-7.1150, -34.8420');
    await p.fill('#novaDataSolicitacao', new Date().toISOString().slice(0, 10));
    await ate(p, '#novaTipo', 140); await shot(p, P, 'nova-dados');
    await ate(p, '#novaEndereco', 60); await shot(p, P, 'nova-localizacao');
    await p.selectOption('#novaEmpresa', 'Construtora Alfa'); await p.evaluate(() => toggleNovaEquipe());
    await p.fill('#novaResponsavel', 'Eng. Paulo Freitas'); await p.selectOption('#novaPrioridade', 'alta');
    await ate(p, '#novaEmpresa', 60); await shot(p, P, 'nova-direcionamento');
    await ate(p, '#previewFotoAbertura', 60); await shot(p, P, 'nova-fotos');
    await secao(p, 'relatorio'); await p.waitForTimeout(800); await shot(p, P, 'relatorio');
    await ate(p, '#inputCSV', 10); await shot(p, P, 'relatorio-importar');
    await ate(p, '#relDe', 10); await shot(p, P, 'relatorio-exportar');
    await secao(p, 'lista');
    await abrir(p, '01'); await shot(p, P, 'os-aberta');
    await ate(p, '#cardInfo', 70); await shot(p, P, 'os-detalhe-info');
    await ate(p, '📷 Adicionar Fotos', 70); await shot(p, P, 'os-adicionar-fotos');
    await fechar(p);
    await abrir(p, '07'); await shot(p, P, 'os-em-execucao'); await fechar(p);
    await abrir(p, '09'); await shot(p, P, 'os-aguardando-gestor');
    await ate(p, '📷 Foto de Início', 70); await shot(p, P, 'os-fotos-campo'); await fechar(p);
    await abrir(p, '12'); await ate(p, '🕐 Histórico', 70); await shot(p, P, 'os-historico'); await fechar(p);
    await p.close();
    const d = await nova(br, P, true);
    await d.goto(B + '/dashboard.html'); await d.waitForTimeout(2500); await shot(d, P, 'dashboard');
    await d.evaluate(() => window.scrollTo(0, 700)); await shot(d, P, 'dashboard-2');
    await d.goto(B + '/usuarios.html'); await d.waitForTimeout(1800); await shot(d, P, 'usuarios');
    await d.evaluate(() => alternarFormNovo()); await d.waitForTimeout(300);
    await d.fill('#nome', 'Marcos Pereira').catch(() => {}); await d.fill('#email', 'equipe3@construtoraalfa.com.br').catch(() => {});
    await d.selectOption('#perfil', 'equipe').catch(() => {}); await d.evaluate(() => toggleEquipeSelect('novo')); await d.waitForTimeout(300);
    await shot(d, P, 'usuarios-novo');
    await d.goto(B + '/usuarios.html'); await d.waitForTimeout(1500);
    await d.evaluate(() => { const b = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Editar')[1]; b && b.click(); });
    await d.waitForTimeout(400); await d.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Fechar' && b.offsetParent); const c = b.closest('.usuario-card, .card, div'); window.scrollTo(0, b.getBoundingClientRect().top + window.scrollY - 290); }); await shot(d, P, 'usuarios-editar');
    await d.goto(B + '/usuarios.html'); await d.waitForTimeout(1500); await d.evaluate(() => setAgrupamento('empresa')); await d.waitForTimeout(400); await d.evaluate(() => window.scrollTo(0, 330)); await shot(d, P, 'usuarios-lista');
    await d.goto(B + '/auditoria.html'); await d.waitForTimeout(1800); await shot(d, P, 'auditoria');
    await d.context().close();
  },
  async seinfra(br) {
    const P = 'seinfra'; const p = await nova(br, P);
    await lista(p, P);
    await abrir(p, '02'); await p.selectOption('#selectEmpresa', 'Construtora Alfa'); await shot(p, P, 'os-direcionar-empresa'); await fechar(p);
    await abrir(p, '06'); await shot(p, P, 'os-trocar-empresa'); await fechar(p);
    await abrir(p, '10'); await shot(p, P, 'os-acompanhar'); await fechar(p);
    await secao(p, 'nova'); await shot(p, P, 'nova-topo');
    await p.close();
    const d = await nova(br, P, true);
    await d.goto(B + '/auditoria.html'); await d.waitForTimeout(1800);
    await d.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => /O\.S\./.test(b.textContent) && b.offsetParent); b && b.click(); });
    await d.waitForTimeout(1200); await shot(d, P, 'auditoria-os');
    await d.context().close();
  },
  async assistente(br) {
    const P = 'assistente'; const p = await nova(br, P);
    await lista(p, P);
    await secao(p, 'nova'); await shot(p, P, 'nova-topo');
    await abrir(p, '01'); await shot(p, P, 'os-direcionar-empresa'); await fechar(p);
    await p.close();
  },
  async empresa(br) {
    const P = 'empresa'; const p = await nova(br, P);
    await lista(p, P);
    await abrir(p, '03'); await p.selectOption('#selectEquipe', 'Equipe 1'); await shot(p, P, 'os-encaminhar-equipe'); await fechar(p);
    await abrir(p, '05'); await shot(p, P, 'os-trocar-equipe'); await fechar(p);
    await abrir(p, '13'); await shot(p, P, 'os-reaberta'); await fechar(p);
    await abrir(p, '08'); await shot(p, P, 'os-pausada'); await ate(p, '⏸️ Pausas do Serviço', 70); await shot(p, P, 'os-pausas'); await fechar(p);
    await secao(p, 'relatorio'); await shot(p, P, 'relatorio');
    await p.close();
  },
  async gestor(br) {
    const P = 'gestor'; const p = await nova(br, P);
    await lista(p, P);
    await chip(p, 'aguardando_gestor'); await shot(p, P, 'filtro-aguardando'); await chip(p, 'todos');
    await abrir(p, '10'); await shot(p, P, 'os-validar');
    await ate(p, '📷 Foto de Início', 70); await shot(p, P, 'os-fotos-inicio');
    await ate(p, '📸 Foto de Conclusão', 70); await shot(p, P, 'os-fotos-conclusao'); await fechar(p);
    await abrir(p, '11'); await ate(p, '🕐 Histórico', 70); await shot(p, P, 'os-fechada-historico'); await fechar(p);
    await p.close();
  },
  async equipe(br) {
    const P = 'equipe'; const p = await nova(br, P);
    await lista(p, P);
    await abrir(p, '05'); await shot(p, P, 'os-iniciar'); await ate(p, '#cardInfo', 70); await shot(p, P, 'os-info'); await fechar(p);
    await abrir(p, '07'); await shot(p, P, 'os-em-execucao');
    await p.fill('#motivoPausa', 'Chuva forte no local'); await ate(p, '⏸️ PRECISA PARAR', 70); await shot(p, P, 'os-pausar');
    await ate(p, '📷 Foto de Início', 70); await shot(p, P, 'os-foto-inicio'); await fechar(p);
    await abrir(p, '08'); await shot(p, P, 'os-retomar'); await fechar(p);
    await p.close();
  },
};
(async () => {
  await ids();
  const br = await chromium.launch({ args: ['--lang=pt-BR'] });
  for (const k of (SO.length ? SO : Object.keys(roteiros))) await roteiros[k](br);
  await br.close();
})().catch(e => { console.error(e); process.exit(1); });
