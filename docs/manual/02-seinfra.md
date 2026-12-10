# 🏛️ Manual da SEINFRA

[← Voltar ao índice](./README.md)

A **SEINFRA** abre as O.S., decide qual empresa vai executar cada uma e
**acompanha a movimentação de todas**, de todas as empresas e em qualquer
status. Também consulta a auditoria do sistema.

**O que este perfil faz**

- ✅ Abre O.S. (manualmente, por PDF do SEN ou em lote por CSV)
- ✅ Edita, cancela e exclui O.S.
- ✅ Direciona a O.S. para uma empresa e troca a empresa antes do início do serviço
- ✅ Vê todas as O.S., o Dashboard, o Relatório e a **Auditoria**
- ✅ Fecha O.S. antigas que ficaram em *Aguardando validação*
- ❌ Não escolhe a equipe (quem escolhe é a empresa) e não valida o serviço do
  fluxo atual (quem valida é o gestor da empresa)
- ❌ Não gerencia usuários (isso é com o administrador)

---

## 1. Tela inicial

<img src="img/seinfra/lista.png" width="300" align="right" alt="Tela inicial da SEINFRA">

Depois do login ([como entrar](./README.md#entrar-e-sair-do-sistema-todos-os-perfis)),
aparece a lista de O.S. A faixa azul **"Visão completa"** confirma que você
acompanha **todas** as O.S.

- Use a **busca** e os filtros de **empresa, bairro, tag** e **status** para
  achar o que procura.
- Os **contadores** do topo resumem a situação.
- Toque num cartão para abrir os detalhes.

Os detalhes da lista estão em [Partes da tela principal](./README.md#partes-da-tela-principal).

<br clear="all">

<img src="img/seinfra/menu-usuario.png" width="300" align="right" alt="Menu do usuário SEINFRA">

No menu **👤** ficam a sessão ativa, o **🧾 Log de acessos e movimentações**
(auditoria) e o **🚪 Sair do sistema**.

<br clear="all">

## 2. Abrir uma O.S.

<img src="img/seinfra/nova-topo.png" width="300" align="right" alt="Nova O.S.">

1. Toque em **➕ Nova** (ou no botão **＋**).
2. *(Opcional)* Se a demanda veio do SEN, use **📂 Selecionar PDF** para
   preencher os campos a partir do protocolo.
3. Preencha **Tipo de serviço**, **Descrição**, **Tag/Origem**, **Endereço**,
   **Bairro**, **Referência** e, se tiver, as **Coordenadas** (`-7.1195, -34.8450`).
4. Em **Execução e direcionamento**, você pode já escolher a **empresa** (e até a
   **equipe**). Também define **Prioridade**, **Prazo** e **Responsável técnico**.
5. Anexe as **fotos de abertura** (câmera ou galeria).
6. Toque em **✅ Abrir Ordem de Serviço**.

O passo a passo com todas as telas está no
[manual do Administrador, seção 3](./01-administrador.md#3-abrir-uma-os).
Para abrir várias O.S. de uma vez com uma planilha, veja
[Importar CSV](./01-administrador.md#6-relatório-importação-e-exportação-de-planilhas).

<br clear="all">

## 3. Direcionar a O.S. para uma empresa

<img src="img/seinfra/os-direcionar-empresa.png" width="300" align="right" alt="Direcionar para empresa">

Com a O.S. **Aberta**:

1. Abra a O.S.
2. No cartão **🏢 Direcionar para Empresa**, escolha a empresa.
3. Toque em **Direcionar**.

A O.S. passa para **Encaminhada** e aparece para a empresa, que vai escolher a
equipe de campo.

> Se a empresa não estiver na lista, peça ao administrador para cadastrá-la.

<br clear="all">

## 4. Trocar a empresa

<img src="img/seinfra/os-trocar-empresa.png" width="300" align="right" alt="Trocar empresa">

Enquanto o serviço **não começou** (Encaminhada, Direcionada ou Reaberta), o
cartão vira **🏢 Trocar Empresa**:

1. Veja a empresa atual no texto do cartão.
2. Escolha a nova empresa e toque em **Trocar Empresa**.

Se já havia equipe definida, ela é **desvinculada** e a nova empresa escolhe a
própria equipe. A troca fica registrada no histórico e na auditoria.

Depois que a equipe inicia o serviço, não dá mais para trocar a empresa.

<br clear="all">

## 5. Acompanhar as O.S.

<img src="img/seinfra/os-acompanhar.png" width="300" align="right" alt="Acompanhando uma O.S. aguardando gestor">

Em qualquer status você pode abrir a O.S. e ver:

- as **informações**, a empresa e a equipe responsáveis;
- as **fotos de início, pausas e conclusão**, com GPS e horário;
- o **🕐 Histórico** completo;
- os botões **🗺️ Ver localização**, **🖨️ Imprimir O.S.** e **📸 Baixar fotos p/
  relatório fotográfico** (fotos com os dados gravados na imagem).

Você também pode **📝 Registrar Observação**, **✏️ Editar** (O.S. Aberta),
**❌ Cancelar** ou **🗑️ Excluir** a O.S.

Para achar pendências, use os chips de status. Por exemplo, **🕵️ Aguard.
Gestor** mostra o que espera a validação da empresa e **🔄 Reabertas** mostra o
que foi rejeitado e precisa ser refeito.

<br clear="all">

## 6. Validação de O.S. antigas

No fluxo atual, **quem fecha a O.S. é o gestor da empresa**. O.S. que ficaram em
**⏳ Aguardando validação** (fluxo antigo, de duas etapas) mostram para a
SEINFRA o cartão **✅ Validação SEINFRA**:

- **✅ Validar e Fechar:** fecha a O.S.;
- **❌ Rejeitar:** informe o motivo. A O.S. fica **Reaberta** e volta para a empresa.

## 7. Relatório e Dashboard

- **📊 Relatório:** resumo por status e por tipo, importação de CSV e
  exportação das O.S. de um período em CSV.
- **📊 Dashboard** (botão no cabeçalho): indicadores, mapa dos pontos, O.S. por
  bairro e por tipo e ruas recorrentes. Ideal para o computador ou a TV da sala.

Detalhes no [manual do Administrador, seções 6 e 7](./01-administrador.md#6-relatório-importação-e-exportação-de-planilhas).

## 8. Auditoria

Menu **👤 → 🧾 Log de acessos e movimentações**.

![Auditoria filtrada por O.S.](img/seinfra/auditoria-os.png)

A auditoria mostra cada entrada no sistema e cada movimentação das O.S.: quem
abriu, direcionou, encaminhou, iniciou, pausou, concluiu, validou ou rejeitou,
com data, hora e IP.

- Filtre por **categoria** (Tudo, Acessos, O.S., Usuários), **período**,
  **ação** e **usuário**.
- Busque pelo **número da O.S.** para ver toda a vida dela.
- **ver detalhes** mostra o que mudou. **📥 CSV** exporta o resultado.

Mais detalhes no [manual do Administrador, seção 9](./01-administrador.md#9-auditoria).
