# 🛡️ Manual do Administrador — guia geral do sistema

[← Voltar ao índice](./README.md)

O **Administrador** tem acesso total ao sistema. Ele vê todas as O.S., pode agir
em qualquer etapa do fluxo (no lugar de qualquer perfil) e é o **único** que
cadastra, edita, desativa e exclui usuários. Também acompanha a auditoria e o
diagnóstico do sistema.

Este é o manual mais completo. Os manuais dos outros perfis repetem as partes
que interessam a cada um.

**Sumário**

1. [Primeiro acesso e menu do usuário](#1-primeiro-acesso-e-menu-do-usuário)
2. [Lista de O.S., busca e filtros](#2-lista-de-os-busca-e-filtros)
3. [Abrir uma O.S.](#3-abrir-uma-os)
4. [Detalhes da O.S.](#4-detalhes-da-os)
5. [Conduzindo o fluxo da O.S.](#5-conduzindo-o-fluxo-da-os)
6. [Relatório, importação e exportação de planilhas](#6-relatório-importação-e-exportação-de-planilhas)
7. [Dashboard](#7-dashboard)
8. [Gerenciar usuários](#8-gerenciar-usuários)
9. [Auditoria](#9-auditoria)
10. [Boas práticas e solução de problemas](#10-boas-práticas-e-solução-de-problemas)

---

## 1. Primeiro acesso e menu do usuário

<img src="img/admin/menu-usuario.png" width="300" align="right" alt="Menu do usuário do administrador">

O primeiro administrador é criado automaticamente quando o sistema é instalado.
O e-mail e a senha vêm das variáveis `ADMIN_EMAIL` e `ADMIN_SENHA` do servidor.
**Troque essa senha no primeiro acesso** (veja [8.3 Editar](#83-editar-um-usuário)).

O login é igual para todos os perfis (veja [Entrar e sair](./README.md#entrar-e-sair-do-sistema-todos-os-perfis)).

Toque em **👤** no canto superior direito para abrir o menu do usuário:

- **Sessão ativa:** seu nome, e-mail e perfil.
- **👥 Gerenciar usuários:** só aparece para o administrador ([seção 8](#8-gerenciar-usuários)).
- **🧾 Log de acessos e movimentações:** a auditoria ([seção 9](#9-auditoria)).
- **🚪 Sair do sistema.**
- **⚙️ Diagnóstico:** mostra se o banco de dados está conectado.
  **🔄 Testar Conexão com o Banco** refaz o teste.

<br clear="all">

## 2. Lista de O.S., busca e filtros

<img src="img/admin/lista.png" width="300" align="right" alt="Lista de O.S.">

A aba **📋 O.S.** lista todas as ordens, das mais novas para as mais antigas.
A faixa azul **"Visão completa"** lembra que você vê as O.S. de todas as
empresas, em todos os status.

Cada cartão mostra:

- número (ex.: `OS-2026-0013`) e descrição;
- 📍 endereço e bairro · 📅 prazo;
- 🏷️ tag de origem (Ouvidoria, 156, Vistoria…);
- 🏢 empresa, 👥 equipe e 🕐 data de abertura;
- o **status** em destaque e uma barra colorida à esquerda;
- os indicadores 📷 **Abertura** e 📸 **Conclusão** (✓ quando há foto) e o botão **🗺️ Mapa**.

<br clear="all">

<img src="img/admin/busca.png" width="300" align="left" alt="Busca por bairro">

**Buscar:** digite no campo **"Buscar por nº, local, descrição..."**. A lista
filtra enquanto você digita. Na imagem, a busca por *Tambaú* mostra só as O.S.
desse bairro.

**Filtrar:** combine os filtros quando precisar.

- **🏢 Empresas:** só as O.S. de uma empresa.
- **🏘️ Bairros** e **🏷️ Tags.**
- **Chips de status:** Todos, Abertas, Encaminhadas, Direcionadas, Em Execução,
  Aguard. Gestor, Aguard. Valid., Fechadas e Reabertas. Use **‹ ›** para rolar.

<br clear="all">

<img src="img/admin/filtro-status.png" width="300" align="right" alt="Filtro por status Aguardando Gestor">

Exemplo: o chip **🕵️ Aguard. Gestor** mostra só as O.S. que esperam a
validação do gestor da empresa.

Os **contadores** no topo (Total, Abertas, Execução, Validação, Fechadas)
resumem a situação geral.

<br clear="all">

## 3. Abrir uma O.S.

Toque na aba **➕ Nova** ou no botão vermelho **＋**. Só **Admin, SEINFRA e
Assistente** abrem O.S.

<img src="img/admin/nova-topo.png" width="300" align="right" alt="Formulário de nova O.S. — topo">

### 3.1 Importar um Protocolo SEN (opcional)

Se a demanda veio do sistema SEN, use **📂 Selecionar PDF** no cartão
**📄 Importar Protocolo SEN**. O sistema lê o PDF e preenche os campos sozinho.
Confira tudo antes de salvar. As fotos do PDF ficam anexadas à O.S. como
"Fotos do Protocolo/Documento".

### 3.2 Identificação

- **Nº da O.S.:** gerado automaticamente, em sequência por ano.
- **Tipo de serviço** (obrigatório): Pavimentação/Asfalto, Drenagem/Esgoto,
  Iluminação Pública, Limpeza Urbana, Manutenção de Praças, Bueiros/Bocas de
  Lobo, Calçadas/Passeios, Pontes/Viadutos, Sinalização Viária ou Outros.
- **Descrição** (obrigatória): o que precisa ser feito.
- **🏷️ Tag/Origem:** de onde veio a demanda (Ouvidoria, 156, Vistoria…). Depois dá para filtrar por ela.

<br clear="all">

<img src="img/admin/nova-dados.png" width="300" align="left" alt="Dados preenchidos">
<img src="img/admin/nova-localizacao.png" width="300" alt="Localização">

### 3.3 Localização

- **Endereço/Local** (obrigatório), **Bairro** e **Ponto de referência**.
- **🧭 Coordenadas** (opcional), no formato `-7.1195, -34.8450`. Com coordenadas,
  o botão de mapa abre o ponto exato e a O.S. aparece no mapa do Dashboard.
  Dica: no Google Maps, toque e segure no local e copie os números que aparecem.
- **Data de solicitação:** quando o munícipe fez o pedido.

<br clear="all">

<img src="img/admin/nova-direcionamento.png" width="300" align="right" alt="Execução e direcionamento">

### 3.4 Execução e direcionamento

- **🏢 Direcionar p/ Empresa:** se você já sabe quem vai executar, escolha a
  empresa aqui. A O.S. nasce **Encaminhada**. Se deixar em *"nenhuma (só SEINFRA)"*, ela nasce **Aberta**.
- **👥 Equipe de execução:** fica liberado depois que a empresa é escolhida.
  Se você escolher a equipe, a O.S. já nasce **Direcionada** para ela. Se não
  escolher, a própria empresa decide a equipe.
- **Responsável técnico:** engenheiro ou fiscal.
- **Prioridade** (obrigatória): 🟢 Baixa, 🟡 Média ou 🔴 Alta.
- **Prazo previsto.**

<br clear="all">

<img src="img/admin/nova-fotos.png" width="300" align="left" alt="Fotos de abertura e salvar">

### 3.5 Fotos de abertura e salvar

Em **📷 Fotos de Abertura** registre o estado do local antes do serviço:
**Tirar foto** (abre a câmera) ou **Da galeria** (até 10 fotos). As imagens
são comprimidas automaticamente.

Toque em **✅ Abrir Ordem de Serviço**. A O.S. aparece no topo da lista e a
abertura fica registrada na auditoria.

<br clear="all">

## 4. Detalhes da O.S.

Toque em um cartão da lista para abrir os detalhes. O cabeçalho mostra o
número, o tipo e o status. A seta **←** volta para a lista.

No topo ficam os **cartões de ação** da etapa atual. Eles mudam conforme o
status e o perfil (veja a [seção 5](#5-conduzindo-o-fluxo-da-os)). Logo abaixo:

<img src="img/admin/os-detalhe-info.png" width="300" align="right" alt="Informações da O.S.">

- **📋 Informações:** tipo, endereço, bairro, referência/coordenadas,
  solicitante, empresa, equipe, responsável, prioridade, origem, prazo e datas.
  **✏️ Editar** (só com a O.S. **Aberta**) permite corrigir os dados. O bairro
  também pode ser trocado direto pela lista.
- **🗺️ Ver localização no mapa:** abre o Google Maps no endereço ou nas coordenadas.
- **🖨️ Imprimir O.S.:** gera a versão impressa/PDF com dados, fotos, tempos de
  serviço e de pausa, e histórico.
- **📸 Baixar fotos p/ relatório fotográfico:** baixa as fotos de campo com
  endereço, bairro, coordenadas, data/hora e nº da O.S. gravados na imagem.
- **Fotos anexas:** as fotos de abertura. O **✕** remove uma foto.

<br clear="all">

<img src="img/admin/os-adicionar-fotos.png" width="300" align="left" alt="Adicionar fotos, observação, histórico e ações">

Mais abaixo:

- **📷 Adicionar Fotos:** inclui novas fotos de abertura (câmera ou galeria).
- **📝 Registrar Observação:** escreva uma anotação e toque em **Salvar
  Observação**. Ela entra no histórico.
- **🕐 Histórico:** a linha do tempo da O.S., com cada mudança de status, a data
  e quem fez.
- **⚡ Ações rápidas → ❌ Cancelar O.S.:** encerra a O.S. como **Cancelada**.
- **🗑️ Excluir esta O.S.:** apaga a O.S. definitivamente. Prefira *cancelar*,
  porque assim o histórico fica guardado.

<br clear="all">

<img src="img/admin/os-historico.png" width="300" align="right" alt="Histórico de uma O.S. fechada">

Exemplo do **histórico** de uma O.S. fechada: aberta → encaminhada para a
Construtora Alfa → direcionada para a Equipe 1 → em execução → aguardando
gestor → fechada pela gestora.

<br clear="all">

## 5. Conduzindo o fluxo da O.S.

O administrador pode agir em **qualquer etapa**. No dia a dia, cada etapa é
feita pelo perfil responsável. Use estas ações para destravar uma O.S. ou
substituir alguém.

<img src="img/admin/os-aberta.png" width="300" align="right" alt="Direcionar para empresa">

### 5.1 Direcionar ou trocar a empresa (Aberta → Encaminhada)

No cartão **🏢 Direcionar para Empresa**, escolha a empresa e toque em
**Direcionar**.

Enquanto o serviço não começou (Aberta, Encaminhada, Direcionada ou Reaberta),
o cartão vira **Trocar Empresa**. Se a O.S. já tinha equipe, ela é desvinculada
e a nova empresa escolhe a própria equipe.

> A lista de empresas vem dos usuários do perfil **Empresa**. Para incluir uma
> empresa nova, cadastre um usuário Empresa com o nome dela ([seção 8](#8-gerenciar-usuários)).

<br clear="all">

### 5.2 Encaminhar ou trocar a equipe (Encaminhada → Direcionada)

No cartão **📤 Encaminhar para Equipe**, escolha a equipe da empresa
(Equipe 1 a 6) e toque em **Encaminhar**. Até o início do serviço dá para trocar
a equipe. Veja as telas no [manual da Empresa](./04-empresa.md).

### 5.3 Ações de campo (Direcionada → Em execução → Aguardando gestor)

<img src="img/admin/os-em-execucao.png" width="300" align="right" alt="O.S. em execução">

O administrador vê os mesmos botões da equipe:

- **📷 TIRAR FOTO E INICIAR SERVIÇO** (Direcionada);
- **📷 TIRAR FOTO E CONCLUIR** (Em execução);
- **⏸️ TIRAR FOTO E PAUSAR** (com motivo) e **▶️ TIRAR FOTO E RETOMAR SERVIÇO**.

Toda foto de campo exige **GPS**. Data e hora são gravadas automaticamente.
O passo a passo está no [manual da Equipe](./06-equipe.md).

<br clear="all">

### 5.4 Validar ou rejeitar (Aguardando gestor → Fechada / Reaberta)

<img src="img/admin/os-aguardando-gestor.png" width="300" align="left" alt="Validação do gestor">
<img src="img/admin/os-fotos-campo.png" width="300" alt="Fotos de campo">

No cartão **✅ Validação do Gestor**, confira as fotos de início e de conclusão
(com GPS e horário) e:

- **✅ Validar e Fechar:** aprova o serviço e **fecha** a O.S.;
- **❌ Rejeitar:** pede o motivo. A O.S. fica **Reaberta**, perde a equipe e
  volta para a empresa escolher quem vai corrigir. As fotos da execução
  rejeitada ficam guardadas em **🗂️ Histórico de fotos de campo**.

O.S. antigas que ficaram em **Aguardando validação** (fluxo anterior de duas
etapas) mostram o cartão **✅ Validação SEINFRA**, que funciona do mesmo jeito.

<br clear="all">

## 6. Relatório, importação e exportação de planilhas

<img src="img/admin/relatorio.png" width="300" align="right" alt="Relatório">

A aba **📊 Relatório** tem:

- **📺 Abrir Dashboard completo** ([seção 7](#7-dashboard));
- **📊 Resumo geral:** quantidades por status e por tipo de serviço;
- **📤 Importar CSV:** cria várias O.S. de uma vez a partir de uma planilha;
- **📥 Exportar:** baixa as O.S. de um período em CSV (abre no Excel).

<br clear="all">

<img src="img/admin/relatorio-importar.png" width="300" align="left" alt="Importar e exportar CSV">

**Importar CSV, passo a passo**

1. Na planilha, salve como **CSV** (separado por vírgula ou ponto-e-vírgula),
   com cabeçalho na primeira linha.
2. Toque em **Toque para escolher o arquivo CSV**. As colunas são reconhecidas
   sozinhas: endereço/rua, bairro, descrição, referência, solicitante,
   prioridade, data, latitude/longitude ou coordenadas.
   Sem a coluna de bairro, ele é preenchido pela coordenada (mapa de bairros de João Pessoa).
3. Preencha os valores padrão: **Tag de origem**, **Solicitante**,
   **Responsável** e **Equipe**.
4. Deixe marcado **Agrupar linhas repetidas do mesmo endereço**. Endereços
   repetidos viram uma O.S. só, com o número de ocorrências.
5. Confira a pré-visualização e toque em **✅ Importar ordens**. Cada linha vira
   uma O.S. **Aberta**.

**Exportar:** escolha o período (de/até) e toque em **📥 Exportar CSV**.

<br clear="all">

## 7. Dashboard

Abra pelo botão **📊** do cabeçalho ou por **Abrir Dashboard completo**. Abre
em outra aba e funciona melhor no computador ou numa TV.

![Dashboard — indicadores e mapa](img/admin/dashboard.png)

- **Indicadores:** total de O.S., abertas/encaminhadas, em execução, aguardando
  validação, fechadas, canceladas, recorrentes e **taxa de conclusão**.
- **🗺️ Mapa dos pontos coletados:** cada O.S. com coordenadas e cada foto com GPS.
  A cor indica o status. Clique num ponto para ver o resumo. O número abre a O.S. no sistema e o botão de impressão já imprime a O.S.

![Dashboard — por bairro, por tipo e recorrentes](img/admin/dashboard-2.png)

- **O.S. por bairro** e **por tipo de serviço**: onde e o que mais se pede.
- **🔁 Ruas mais recorrentes:** endereços com demanda repetida (ex.: buracos que voltam).

O Dashboard se atualiza sozinho a cada minuto. **← Sistema** volta para a tela principal.

## 8. Gerenciar usuários

Menu **👤 → 👥 Gerenciar usuários**. Somente o administrador abre esta tela.

![Tela de usuários](img/admin/usuarios.png)

### 8.1 Como os perfis se ligam às empresas e equipes

| Perfil (categoria) | Precisa de | Observação |
|---|---|---|
| Admin, SEINFRA, Assistente | — | Usuários da Prefeitura |
| **Empresa** | **Nome da empresa** | Digitar um nome novo **cria a empresa** no sistema |
| **Gestor** | Empresa vinculada | Só valida O.S. da própria empresa |
| **Equipe** | Empresa vinculada + **Equipe 1 a 6** | Cada empresa tem até 6 equipes |

Por isso, a ordem certa para incluir uma empresa nova é:
**1)** usuário **Empresa** (cria a empresa) → **2)** **Gestor** → **3)** um usuário para cada **Equipe**.

### 8.2 Cadastrar um usuário

![Cadastro de novo usuário](img/admin/usuarios-novo.png)

1. Clique em **➕ Cadastrar novo usuário** para abrir o formulário.
2. Preencha **Nome completo**, **E-mail** (é o login) e **Senha** (mínimo 6 caracteres).
3. Escolha a **Categoria de acesso**. Aparecem os campos extras do perfil
   (nome da empresa, empresa vinculada, equipe).
4. Clique em **Cadastrar usuário** e passe o e-mail e a senha para a pessoa.

O e-mail não pode se repetir. Se já existir, o sistema avisa **"Email já cadastrado"**.

### 8.3 Editar um usuário

![Edição de usuário](img/admin/usuarios-editar.png)

Clique em **Editar** no cartão do usuário. Dá para mudar nome, e-mail, perfil,
empresa/equipe e definir uma **nova senha** (deixe em branco para manter a
atual). Clique em **Salvar alterações**.

> É assim que se **reseta a senha** de quem esqueceu.

### 8.4 Desativar ou excluir

- **Desativar:** bloqueia o acesso na hora, mas mantém o usuário e o histórico.
  É o recomendado quando alguém sai da equipe. **Reativar** devolve o acesso.
- **Excluir:** remove a conta definitivamente (pede confirmação). Ninguém pode
  excluir a própria conta.

### 8.5 Encontrar usuários

![Lista de usuários agrupada por empresa](img/admin/usuarios-lista.png)

- Clique nos **contadores por categoria** (Admins, SEINFRA, Empresas, Equipes…) para filtrar.
- Use a **busca** (nome, e-mail, empresa ou equipe) e os filtros de **empresa** e **situação** (ativos/inativos).
- Mude o agrupamento: **por categoria**, **por empresa** ou **lista simples**.
- Cada cartão mostra a data de cadastro e o **último acesso**.

## 9. Auditoria

Menu **👤 → 🧾 Log de acessos e movimentações**. Admin e SEINFRA têm acesso.

![Auditoria](img/admin/auditoria.png)

A auditoria guarda **quem fez o quê, quando e de qual endereço IP**:

- **Acessos:** entradas, saídas e **tentativas recusadas** (senha errada, e-mail
  inexistente, usuário inativo);
- **O.S.:** abertura, edição, direcionamento, encaminhamento, início, pausa,
  retomada, conclusão, validação, rejeição, troca de foto e exclusão;
- **Usuários:** cadastro, edição, desativação e exclusão.

Como usar:

1. Os **cartões do topo** mostram registros, entradas, recusadas e últimas 24 h.
2. Escolha a categoria (**Tudo, Acessos, O.S., Usuários**), o período (**De/Até**
   ou os atalhos *Hoje, Últimos 7 dias, Últimos 30 dias*), a **ação** e o **usuário**.
3. **Busca livre** procura por nome, e-mail, nº da O.S., IP ou descrição.
4. **ver detalhes** mostra o que mudou (ex.: valor anterior e novo).
5. **📥 CSV** exporta o resultado filtrado, por exemplo para anexar a um processo.

Para ver tudo o que aconteceu com uma O.S., busque pelo número dela (ex.: `OS-2026-0013`).

## 10. Boas práticas e solução de problemas

**Boas práticas**

- Desative usuários em vez de excluir, para não perder o histórico.
- Prefira **cancelar** a **excluir** O.S.
- Cadastre **coordenadas** sempre que possível. A O.S. aparece no mapa e a
  equipe encontra o local mais rápido.
- Padronize as **tags de origem** (Ouvidoria, 156, Vistoria…) para os filtros e relatórios funcionarem bem.
- Revise a auditoria com frequência, principalmente as **entradas recusadas**.

**Problemas comuns**

| Situação | O que fazer |
|---|---|
| A empresa não aparece na lista de direcionamento | Cadastre (ou reative) um usuário do perfil **Empresa** com esse nome |
| "Equipe X não está cadastrada para a empresa" | Cadastre um usuário **Equipe** com essa equipe e essa empresa |
| "A empresa só pode ser trocada antes do início do serviço" | Depois do início, rejeite a O.S. (validação) para reabri-la |
| A equipe não consegue registrar a foto ("precisa de GPS") | Ligue a localização do celular e permita o acesso do navegador ao local (veja o [manual da Equipe](./06-equipe.md#problemas-comuns)) |
| Usuário esqueceu a senha | **Editar** o usuário → **Nova senha** |
| Sessão expirou / pediu login de novo | Normal depois de 8 horas: entre de novo |
| Diagnóstico mostra banco desconectado | Verifique o servidor e a variável `DATABASE_URL` |
