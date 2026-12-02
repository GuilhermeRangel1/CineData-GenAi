# TODO — Observabilidade do GenAI

O painel interno do CineData deve ajudar a entender quanto o GenAI é usado, quanto custa e onde demora. No chat, cada pessoa pode conferir os detalhes das próprias respostas.

## Primeira versão — Entregue

### Como o painel ficou

Abra a [prévia interativa](observability-preview.html) para comparar a proposta com a referência visual. O [contrato de API](observability-api.md) descreve os dados e as permissões de cada visão.

A visão **Analytics → Chatbot** fica ao lado de **Plataforma** e segue a tipografia, as superfícies e os controles do Analytics do CineData.

| Área | O que o admin encontra |
| --- | --- |
| Cabeçalho | **Analytics**, com as opções **Plataforma** e **Chatbot** e o seletor **7 dias · 30 dias · 90 dias**. Abre com 30 dias. |
| Resumo | **Perguntas**, **Tempo mediano** com p95, **Respostas sem falhas**, **Precisão verificada**, **Cache** e **Estimativa no plano pago**. |
| Evolução | Um painel no estilo do gráfico de atividade existente, com volume diário de perguntas e alternância para latência p95 ou custo estimado. Cada visão tem unidade própria e os valores podem ser lidos sem depender do gráfico. |
| Uso por modelo | Tabela com provedor, modelo, número de chamadas, tokens de entrada e saída e custo estimado. |
| Histórico | Filtros de modelo, status da pergunta, status das chamadas, cache e provedor. Mostra cinco consultas inicialmente, da mais recente à mais antiga, com **Ver mais consultas** e **Ver menos consultas**. Cada linha tem data, ID, modelo, status, cache, duração, tokens e estimativa. O seletor de período vale para toda a visão. |
| Detalhe | Ao abrir uma linha, um diálogo no padrão do CineData mostra duração total, tempos por etapa, chamadas e fallbacks. Quando houver SQL, exibe as seções **SQL gerado** e **SQL executado**, com acesso ao conteúdo integral permitido e ao número de linhas. |

Em telas estreitas, seguir a grade responsiva dos cards de Analytics e apresentar o histórico em linhas empilhadas, com status, tempo e ação de detalhe sempre visíveis. Limitar qualquer rolagem horizontal do SQL ao bloco de código.

Referências no projeto: [AnalyticsDashboard](../../frontend/src/components/AnalyticsDashboard.tsx), [estilos da área Analytics](../../frontend/src/App.css#L2490), [Dialog](../../frontend/src/components/Dialog.tsx) e [ChatbotHub](../../frontend/src/components/ChatbotHub.tsx).

## 1. Registrar as etapas de cada pergunta

- [x] Criar um ID por pergunta e usá-lo nos registros da API, do modelo e do banco.
- [x] Aproveitar os registros de rota e tempos existentes. Medir duração total, geração da consulta, execução no Gold e montagem da resposta, conforme a rota.
- [x] Registrar rota, acerto de cache, SQL gerado, SQL executado, número de linhas retornadas e status final, quando aplicável.
- [x] Registrar cada tentativa de chamada ao modelo com provedor, modelo, duração, resultado e tokens de entrada e saída reportados. Vincular fallbacks à pergunta original.
- [x] Estimar o custo de cada chamada com a tarifa aplicável ao modelo. Marcar estimativas sem consumo ou tarifa como indisponíveis e registrar custo de modelo zero para perguntas atendidas sem chamadas.
- [x] Definir acesso e retenção dos registros. Omitir prompts completos, segredos e dados sensíveis por padrão e revisar o SQL registrado quanto a literais sensíveis.
- [x] Definir o armazenamento da telemetria fora do banco Gold e preservar a independência do serviço GenAI em relação ao banco social.
- [x] Cobrir a pergunta via resposta comum e streaming, com um status final por ID, inclusive em timeout ou cancelamento. Garantir que falhas de telemetria preservem o funcionamento do chat.

## 2. Montar o painel administrativo

### 2.1. Revisar a proposta visual

- [x] Montar um protótipo com dados de exemplo e revisar lado a lado com a referência do Analytics, em desktop e celular. Mostrar o histórico, o detalhe aberto e uma consulta com fallback ou custo indisponível.
- [x] Validar tipografia, largura do conteúdo, espaçamento, hierarquia de títulos e densidade dos dados. Reaproveitar o contêiner, os botões, os ícones e o diálogo existentes onde couber.
- [x] Aprovar a entrada **Analytics → Chatbot**, a ordem das seções e o comportamento do detalhe antes de implementar a tela.

### 2.2. Entregar o histórico e o detalhe

- [x] Restringir a visão na interface e proteger histórico, detalhe e agregados na API. Usar a autorização administrativa existente em `get_current_admin` como referência e definir como o backend acessará os dados do serviço GenAI.
- [x] Incluir filtros por período, modelo, status da pergunta, status das chamadas, cache e provedor, com ordenação por mais recentes e paginação na API. Voltar à primeira página ao mudar filtros.
- [x] Abrir o detalhe via botão **Ver detalhes**. Manter filtros e posição ao fechar. Usar foco visível, navegação por teclado, Escape e retorno do foco ao botão que abriu o diálogo.
- [x] Exibir tempos por etapa, SQL gerado e executado, linhas retornadas, tentativas e custo por chamada. Explicar etapas ausentes com rótulos como **Servido do cache**, **Sem etapa SQL** ou **Custo indisponível**, conforme o caso.
- [x] Cobrir carregamento, ausência de registros, filtros sem resultado, erro com nova tentativa e sessão expirada. Cancelar buscas antigas para impedir que trocas rápidas de filtro exibam dados do período anterior.

### 2.3. Entregar o resumo de uso e gastos

- [x] Exibir perguntas e chamadas ao modelo separadamente, duração p50 e p95, taxa de respostas sem falhas e taxa de acerto do cache. Documentar o denominador de cada taxa, o recorte de tempo e a base usada para os percentis.
- [x] Exibir evolução diária e consumo por modelo, com o mesmo período do histórico. Formatar datas, números e moeda em português, identificando a moeda da estimativa.
- [x] Informar a cobertura da estimativa de custo no resumo. Prever estados distintos para período sem registros, custo parcial e custo indisponível.
- [x] Usar texto junto às cores de status, manter contraste e foco visível e oferecer uma leitura textual dos valores do gráfico.

## 3. Mostrar detalhes no chat

- [x] Adicionar **Detalhes da resposta** com duração total, fontes e filtros aplicados, quando disponíveis.
- [x] Oferecer **Ver SQL executado** em uma seção recolhida quando a consulta usar dados do catálogo que a pessoa possa inspecionar.
- [x] Validar na API que cada pessoa só acesse detalhes das próprias respostas. Reservar tokens e custos ao painel admin.

## 4. Validar os fluxos

- [x] Cobrir perguntas atendidas pelo modelo, pelo cache e por rotas sem IA. Exercitar fallback, erro e timeout com mocks.
- [x] Conferir que um fallback conta como uma pergunta com múltiplas tentativas e que um acerto de cache acrescenta zero chamadas ao modelo.
- [x] Verificar que uma chamada com custo indisponível mantém esse status nos totais e que o painel informa a cobertura da estimativa.
- [x] Verificar que usuários comuns recebem acesso negado ao painel e aos seus endpoints, e que a API recusa detalhes de respostas de outra pessoa.
- [x] Verificar que a tela atual de Analytics continua acessível, que sair da sessão fecha qualquer detalhe admin e que uma mudança rápida de período ou filtro mantém tabela e indicadores coerentes.
- [x] Conferir desktop e celular com SQL longo, modelos com nomes extensos e estados de carregamento, vazio e falha. Percorrer filtros, histórico e detalhe usando só teclado.

## Verificação da entrega

- Testes do GenAI, backend e frontend com provedores simulados.
- Integração local entre navegador, backend, GenAI e SQLite dedicado. A verificação cobriu histórico, detalhe com SQL tratado, custo parcial e acesso a respostas próprias.
- Chrome em 1440 px e 390 px, com navegação por teclado no detalhe, sessão expirada e estados de carregamento, ausência de registros, erro e respostas atrasadas.
- Configuração do Compose validada. O roteiro de ativação e as tarifas estão no [contrato da API](observability-api.md).

## Próxima etapa — Diagnóstico administrativo

O administrador deve conseguir identificar quem ficou sem resposta e em que etapa ocorreu a falha pela interface.

### 1. Mostrar o impacto das falhas no resumo

- [x] Separar **Concluídas sem falhas**, **Concluídas com falhas**, **Sem resposta por erro ou timeout** e **Canceladas**; exibir contagem, percentual e total do período.
- [x] Abrir o histórico filtrado ao clicar em um indicador. Preservar o período e permitir limpar o filtro.
- [x] Mostrar os desfechos por dia e conferir que múltiplas falhas da mesma pergunta contam uma vez no resumo e individualmente no uso por modelo.

**Pronto quando** o administrador distingue perguntas que receberam resposta após uma falha das que ficaram sem resposta.

### 2. Explicar onde a consulta falhou

- [x] Resumir no detalhe a causa, a etapa, o provedor e se a pessoa recebeu resposta. Traduzir timeout, limite de chamadas e indisponibilidade; usar **Motivo não registrado** quando necessário.
- [x] Indicar nova tentativa, troca de modelo ou recuperação pela referência quando registrada. Ordenar chamadas cronologicamente e manter código técnico e SQL disponíveis.
- [x] Tornar a contagem de falhas em **Uso por modelo** um atalho para o histórico filtrado.

**Pronto quando** um timeout recuperado pode ser explicado pela interface, com causa, etapa e desfecho.

### 3. Encontrar uma consulta a partir de um relato

- [x] Adicionar **Copiar ID da resposta** no chat para administradores e busca por ID no histórico, com acesso direto ao detalhe.
- [x] Definir o comportamento para ID fora do período, filtros ativos e registro expirado. Sinalizar consultas em andamento além do tempo esperado separadamente de timeouts confirmados.
- [x] Validar busca e detalhe administrativo pelo perfil admin e acesso aos detalhes próprios pela conta.

**Pronto quando** o ID copiado do chat leva ao registro em uma busca.

### 4. Entender a lentidão percebida pela pessoa

- [x] Medir tempo até o primeiro progresso visível e até a resposta final no streaming. Mostrar mediana, p95, amostra e desfechos incluídos.
- [x] Comparar cache com processamento e mostrar latência por provedor e modelo com volume de chamadas.
- [x] Exibir dias sem medições como lacunas e tempos ausentes como indisponíveis.

**Pronto quando** o administrador distingue a espera pelo primeiro progresso da demora no modelo ou no banco.

### 5. Medir desfecho e qualidade da resposta

- [x] Registrar, mostrar e filtrar **Com dados**, **Sem resultados**, **Pediu esclarecimento**, **Fora do escopo** e **Resposta de ajuda**; usar **Não registrado** quando o dado estiver ausente.
- [x] Renomear **Precisão verificada** para **Concordância com a referência** e mostrar cobertura por pergunta. Indicar concordância, divergência, ausência de avaliação e recuperação pela referência no detalhe.
- [x] Avaliar uma amostra autorizada quanto à clareza, resposta direta, completude e coerência com os dados. O [roteiro de revisão](chatbot-review.md) registra a avaliação inicial com exemplos sintéticos e as condições de acesso e retenção para uma futura revisão de respostas reais.

**Pronto quando** a interface distingue processamento concluído, dados conferidos e qualidade da explicação.

### 6. Dar contexto ao custo e às tendências

- [x] Mostrar total e cobertura da estimativa no card. Distinguir ausência de chamadas, estimativa indisponível e valor zero. Explicar que a cobrança é conferida no provedor.
- [x] Comparar volume, falhas, latência e estimativa com o período anterior de mesma duração. Mostrar contagens e denominadores junto das taxas e sinalizar amostra insuficiente.

**Pronto quando** o administrador entende se aumentou o volume ou a taxa de falhas e qual parcela das chamadas entrou na estimativa.

### 7. Validar o fluxo como administrador

- [x] Cobrir resposta normal, cache, timeout recuperado, erro final, timeout final, cancelamento, resposta sem resultados e custo indisponível.
- [x] Conferir consistência entre resumo, gráfico, uso por modelo, histórico filtrado e detalhe.
- [x] Testar desktop, celular e teclado, inclusive filtros, **Ver mais**, **Ver menos** e diálogo. Exercitar carregamento, período vazio, filtros sem resultados e erro temporário.
- [ ] Pedir a uma pessoa que desconhece a implementação para identificar pela interface se alguém ficou sem resposta, qual provedor falhou e em qual etapa.
