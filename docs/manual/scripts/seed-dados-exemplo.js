// Popula o sistema local com dados fictícios para as capturas do manual.
const { chromium } = require('playwright');
const B = process.env.BASE_URL || 'http://localhost:3055';
async function api(token, method, path, body) {
  const r = await fetch(B + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(method + ' ' + path + ' → ' + r.status + ' ' + JSON.stringify(j));
  return j;
}
const login = async (email, senha = 'senha123') => (await api(null, 'POST', '/api/auth/login', { email, senha })).token;

(async () => {
  // fotos de exemplo geradas em canvas
  const br = await chromium.launch(); const pg = await br.newPage();
  const foto = async (rotulo, cor) => pg.evaluate(([rotulo, cor]) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 480; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 480); g.addColorStop(0, '#9cc7e8'); g.addColorStop(0.45, '#d9e6ef'); g.addColorStop(0.46, cor); g.addColorStop(1, '#3d3d3d');
    x.fillStyle = g; x.fillRect(0, 0, 640, 480);
    x.fillStyle = '#e9c46a'; for (let i = 0; i < 6; i++) x.fillRect(300, 250 + i * 40, 12, 22);
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, 400, 640, 80);
    x.fillStyle = '#fff'; x.font = 'bold 26px sans-serif'; x.fillText(rotulo, 20, 440); x.font = '16px sans-serif'; x.fillText('Imagem ilustrativa — manual do usuário', 20, 466);
    return c.toDataURL('image/jpeg', 0.7);
  }, [rotulo, cor]);
  const fAbertura = await foto('Foto de abertura', '#6b6b6b');
  const fInicio = await foto('Início do serviço', '#5a5a5a');
  const fPausa = await foto('Pausa do serviço', '#585858');
  const fRet = await foto('Retomada do serviço', '#575757');
  const fFim = await foto('Serviço concluído', '#2f2f2f');
  await br.close();

  const adm = await login('admin@prefeitura.gov.br', 'admin123');
  const usuarios = [
    ['Ana Souza', 'ana.seinfra@prefeitura.gov.br', 'seinfra'],
    ['Bruno Lima', 'bruno.assistente@prefeitura.gov.br', 'assistente'],
    ['Carlos Mendes', 'carlos@construtoraalfa.com.br', 'goldman', { empresa: 'Construtora Alfa' }],
    ['Rita Alves', 'rita@pavimentajp.com.br', 'goldman', { empresa: 'Pavimenta JP' }],
    ['Daniela Rocha', 'daniela.gestora@construtoraalfa.com.br', 'gestor', { empresa: 'Construtora Alfa' }],
    ['Equipe 1 – Alfa', 'equipe1@construtoraalfa.com.br', 'equipe', { empresa: 'Construtora Alfa', equipe_nome: 'Equipe 1' }],
    ['Equipe 2 – Alfa', 'equipe2@construtoraalfa.com.br', 'equipe', { empresa: 'Construtora Alfa', equipe_nome: 'Equipe 2' }],
    ['Equipe 1 – Pavimenta', 'equipe1@pavimentajp.com.br', 'equipe', { empresa: 'Pavimenta JP', equipe_nome: 'Equipe 1' }],
  ];
  for (const [nome, email, perfil, extra] of usuarios)
    await api(adm, 'POST', '/api/auth/usuarios', { nome, email, senha: 'senha123', perfil, ...(extra || {}) });

  const ana = await login('ana.seinfra@prefeitura.gov.br');
  const bruno = await login('bruno.assistente@prefeitura.gov.br');
  const carlos = await login('carlos@construtoraalfa.com.br');
  const rita = await login('rita@pavimentajp.com.br');
  const dani = await login('daniela.gestora@construtoraalfa.com.br');
  const eq1 = await login('equipe1@construtoraalfa.com.br');
  const eq2 = await login('equipe2@construtoraalfa.com.br');

  const hoje = new Date(); const d = n => new Date(hoje.getTime() + n * 864e5).toISOString().slice(0, 10);
  const base = [
    ['Pavimentação / Asfalto', 'Buraco de grande porte na faixa da direita, risco para motociclistas.', 'Av. Epitácio Pessoa, 1520', 'Tambaú', 'Em frente à farmácia', 'alta', -7.1183, -34.8297, 'Ouvidoria'],
    ['Iluminação Pública', 'Três postes com lâmpadas apagadas no quarteirão.', 'Rua Silvino Lopes, 300', 'Tambaú', 'Próximo à praça', 'media', -7.1162, -34.8284, '156'],
    ['Drenagem / Esgoto', 'Galeria entupida provocando alagamento em dias de chuva.', 'Rua Desembargador Souto Maior, 85', 'Centro', 'Esquina com a Duque de Caxias', 'alta', -7.1195, -34.8823, 'Vistoria'],
    ['Bueiros / Bocas de Lobo', 'Tampa de boca de lobo quebrada.', 'Av. Dom Pedro II, 1200', 'Torre', 'Ao lado do ponto de ônibus', 'media', -7.1235, -34.8612, '156'],
    ['Calçadas / Passeios', 'Calçada cedida com raízes expostas.', 'Rua João Cabral de Lucena, 45', 'Bessa', '', 'baixa', -7.0857, -34.8366, 'Ouvidoria'],
    ['Pavimentação / Asfalto', 'Recapeamento de trecho com afundamento.', 'Av. Cruz das Armas, 2100', 'Cruz das Armas', 'Perto do mercado', 'alta', -7.1361, -34.8854, 'Vistoria'],
    ['Sinalização Viária', 'Faixa de pedestres apagada em frente à escola.', 'Rua Josefa Taveira, 410', 'Mangabeira', 'Escola municipal', 'media', -7.1745, -34.8423, '156'],
    ['Limpeza Urbana', 'Entulho acumulado em terreno baldio.', 'Rua Cel. Pedro Gondim, 77', 'Torre', '', 'baixa', -7.1217, -34.8655, 'Ouvidoria'],
    ['Manutenção de Praças', 'Bancos quebrados e iluminação da praça danificada.', 'Praça da Paz, s/n', 'Bancários', 'Centro da praça', 'media', -7.1521, -34.8364, 'Vistoria'],
    ['Pavimentação / Asfalto', 'Tapa-buraco em três pontos da via.', 'Rua Rodrigues de Aquino, 600', 'Centro', '', 'alta', -7.1179, -34.8781, 'Ouvidoria'],
    ['Drenagem / Esgoto', 'Canaleta obstruída por lixo.', 'Av. Hilton Souto Maior, 3000', 'Mangabeira', 'Próximo ao shopping', 'media', -7.1690, -34.8452, '156'],
    ['Iluminação Pública', 'Refletor da quadra queimado.', 'Rua Monteiro Lobato, 120', 'Bessa', 'Quadra poliesportiva', 'baixa', -7.0892, -34.8341, 'Vistoria'],
    ['Calçadas / Passeios', 'Rampa de acessibilidade danificada.', 'Av. Beira Rio, 900', 'Torre', '', 'media', -7.1290, -34.8590, 'Ouvidoria'],
  ];
  const ordens = [];
  for (const [i, b] of base.entries()) {
    const [tipo, descricao, endereco, bairro, ref, prioridade, lat, lng, tag] = b;
    const tok = i % 3 === 2 ? bruno : ana;
    ordens.push(await api(tok, 'POST', '/api/ordens', {
      tipo, descricao, endereco, bairro, prioridade, tag, solicitante: 'Munícipe via ' + tag,
      referencia: (ref ? ref + ' · ' : '') + `Coordenadas: ${lat}, ${lng}`, responsavel: 'Eng. Paulo Freitas',
      prazo: d(5 + i), dataSolicitacao: d(-3 - i), fotoAbertura: i < 6 ? [fAbertura] : [],
    }));
  }
  const gps = o => { const m = o.referencia.match(/(-?\d+\.\d+), (-?\d+\.\d+)/); return `${(+m[1] + 0.0001).toFixed(6)},${(+m[2] + 0.0001).toFixed(6)}`; };
  const agora = () => new Date().toISOString();
  const dir = (o, emp) => api(ana, 'POST', `/api/ordens/${o.id}/direcionar`, { empresa: emp });
  const enc = (o, eq, t = carlos) => api(t, 'POST', `/api/ordens/${o.id}/encaminhar`, { equipe: eq });
  const ini = (o, t = eq1) => api(t, 'POST', `/api/ordens/${o.id}/registrar-inicio`, { foto: fInicio, gps: gps(o), dataHora: agora(), carimbada: false });
  const fim = (o, t = eq1) => api(t, 'POST', `/api/ordens/${o.id}/registrar-fim`, { foto: fFim, gps: gps(o), dataHora: agora(), carimbada: false });
  const O = ordens;
  // 0,1 abertas
  // 2,3 encaminhadas
  await dir(O[2], 'Construtora Alfa'); await dir(O[3], 'Pavimenta JP');
  // 4,5 direcionadas p/ Equipe 1 Alfa
  for (const o of [O[4], O[5]]) { await dir(o, 'Construtora Alfa'); await enc(o, 'Equipe 1'); }
  // 6 em execução, 7 em execução pausada
  for (const o of [O[6], O[7]]) { await dir(o, 'Construtora Alfa'); await enc(o, 'Equipe 1'); await ini(o); }
  await api(eq1, 'POST', `/api/ordens/${O[7].id}/pausar`, { foto: fPausa, gps: gps(O[7]), dataHora: agora(), motivo: 'Aguardando entrega de material (massa asfáltica).' });
  // 8,9 aguardando gestor
  for (const o of [O[8], O[9]]) { await dir(o, 'Construtora Alfa'); await enc(o, 'Equipe 2'); await ini(o, eq2); await fim(o, eq2); }
  // 10,11 fechadas
  for (const o of [O[10], O[11]]) { await dir(o, 'Construtora Alfa'); await enc(o, 'Equipe 1'); await ini(o); await fim(o); await api(dani, 'POST', `/api/ordens/${o.id}/validar`, { aceitar: true }); }
  // 12 reaberta (rejeitada pelo gestor)
  { const o = O[12]; await dir(o, 'Construtora Alfa'); await enc(o, 'Equipe 2'); await ini(o, eq2); await fim(o, eq2);
    await api(dani, 'POST', `/api/ordens/${o.id}/validar`, { aceitar: false, motivo: 'Rampa sem a sinalização tátil exigida. Refazer.' }); }
  // tentativa de login falha para aparecer na auditoria
  await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ana.seinfra@prefeitura.gov.br', senha: 'errada' }) });
  console.log('ok', ordens.map(o => o.numero).join(' '));
})().catch(e => { console.error(e); process.exit(1); });
