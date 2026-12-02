# CineData GenAI

Entrega da atividade de GenAI do Rocket Lab 2026.2. O projeto implementa um
agente analítico em Python que responde perguntas sobre filmes em linguagem
natural usando provedores de IA com tool calling e a camada Gold SQLite em modo somente
leitura. O CineData fornece a interface para enviar as consultas e visualizar
os resultados.

## Navegação rápida

| Guia | O que você encontra |
| --- | --- |
| [Assistente GenAI](#assistente-genai) | Fluxo da pergunta, componentes do agente e integração com o chatbot. |
| [Observabilidade do Chatbot](#observabilidade-do-chatbot) | Métricas operacionais e rastreamento de perguntas no painel administrativo. |
| [Consultas obrigatórias](#cobertura-obrigatória-e-avaliações-locais) | Cobertura Q01–Q50, regras de métricas e avaliação contra referências. |
| [Extras da atividade](#extras-propostos-na-atividade) | Guardrails, gráficos, memória, fallback, cache, avaliação e busca híbrida. |
| [Bancos de dados](#bancos-de-dados) | Papel da Gold e do banco operacional, sincronização e cópia local do GenAI. |
| [Como executar](#como-executar-com-docker-compose) | Pré-requisitos, Docker Compose, Git LFS, configuração de provedor e conta de demonstração. |
| [Configuração por ambiente](#configuração-por-ambiente) | Variáveis necessárias no Docker e opções para execução manual. |
| [Testes](#testes) | Comandos de avaliação, qualidade e testes automatizados. |
| [Documentação complementar](#documentação-complementar) | Regras de métricas, SQL de referência, casos Q01–Q50 e revisão da entrega. |

## Assistente GenAI

O chatbot é o núcleo desta entrega. Ele recebe uma pergunta em português,
identifica se ela pede uma métrica, um ranking, uma comparação ou filmes por
descrição e retorna a evidência correspondente.

A avaliação cobre 50 perguntas oficiais (Q01–Q50). A aba Ajuda reúne 47 delas. As três continuações Q47–Q49 são avaliadas com a pergunta anterior na suíte de testes.

Para consultas analíticas, o provedor pode gerar SQL pela ferramenta `run_sql`. Nos casos cobertos, o serviço compara o resultado com uma consulta de referência e pode usá-la para recuperar falhas ou divergências. Algumas perguntas reconhecidas usam consultas locais. Se faltar uma informação essencial, o chatbot pede esclarecimento.

Consultas sobre um filme específico podem trazer premissa em português, notas, elenco, direção e dados financeiros. A busca por descrição usa sinopses e pode fornecer o recorte para uma consulta analítica.

```mermaid
flowchart TB
    Q[Pergunta em português] --> G[Guardrails]
    G --> R{Tipo de consulta}
    R -->|Filmes por descrição| S[Busca em sinopses]
    R -->|Métricas e rankings| A[Agente analítico]
    S -.->|Se também pedir uma métrica| A
    A --> M[Provedor gera SQL com run_sql]
    A --> P[Consulta local ou de referência]
    M --> V[Validação e execução somente leitura]
    P --> V
    R -->|Ficha de filme| T[Consulta ao catálogo e contexto]
    T --> F[Resposta no chatbot]
    S --> F
    V --> F
    F --> O[Texto, tabela, gráfico e insights]
```

O caminho analítico é composto por:

- `agent.py`: orquestra a pergunta, ferramenta, validação, consulta e resposta;
- `agent_models.py`: contratos dos tool calls e das respostas estruturadas;
- `gemini_adapter.py`: integração configurável com Gemini e fallback;
- `sql_guard.py` e `sql_executor.py`: validação e execução segura do SQL;
- `semantic_search.py`: busca por sinopse para perguntas descritivas ou híbridas;
- `insight_service.py`: interpreta resultados numéricos para a interface;
- `evaluation_runner.py`: avalia as perguntas de referência contra o Gold.

Para usar a entrega, abra o CineData em `http://localhost:8080` e entre na aba
**Chatbot**. O navegador chama `/genai/api/v1`; o Nginx encaminha essa rota ao
serviço GenAI internamente, sem expor credenciais dos provedores. A porta `8001` é apenas a
porta local do serviço para desenvolvimento, health check e diagnóstico. Há
também `POST /api/v1/questions/stream`, que entrega eventos de progresso e a
resposta final no mesmo fluxo. O backend operacional guarda o histórico de
contas autenticadas; o serviço GenAI recebe apenas o contexto resumido da
conversa corrente.

## Observabilidade do Chatbot

Em **Analytics → Chatbot**, administradores acompanham o volume de perguntas,
o tempo de resposta, as falhas e o uso do cache. O painel também mostra quantas
perguntas tiveram os dados comparados com uma referência e quanto as chamadas
custariam no plano pago, com base nas tarifas e nos tokens registrados.

![Painel administrativo com indicadores e desfechos das perguntas](docs/images/genai/analytics-chatbot-resumo.png)

*Capturas com dados de uma execução local.*

<details>
<summary>Evolução diária e uso por modelo</summary>

O gráfico reúne volume, latência, estimativa no plano pago e desfechos por dia.
A tabela mostra chamadas, falhas, tempos e consumo de tokens por modelo.

![Gráfico de evolução diária e tabela de uso por modelo](docs/images/genai/analytics-chatbot-evolucao-e-modelos.png)

</details>

<details>
<summary>Histórico e rastreamento de perguntas</summary>

O histórico permite filtrar perguntas ou buscar pelo ID da resposta. Em
**Ver detalhes**, o administrador pode inspecionar etapas, tentativas por modelo
e o SQL quando disponível.

![Histórico administrativo com filtros, status das chamadas e acesso aos detalhes](docs/images/genai/analytics-chatbot-historico.png)

</details>

## Como uma consulta é respondida

Para perguntas analíticas, o agente responde somente com o que foi retornado
pela consulta. Quando faltar uma métrica, período ou filtro essencial, ele pede
o detalhe antes de executar SQL. As tabelas recebem nomes compreensíveis, sem
expor chaves técnicas como `sk_movie_id` ou `sk_person_id`.

Quando há dados comparáveis, a interface acrescenta o gráfico adequado e mantém
a tabela como detalhe consultável. Rankings financeiros usam barras, séries por
ano usam linhas, participações usam rosca e duas medidas de nota usam dispersão.
Os insights complementam os valores, sem inventar fatos fora deles.

Uma pergunta de continuação preserva o contexto analítico. Após “Qual produtora
acumulou o maior lucro total em BRL?”, “E em 2020?” mantém a métrica e aplica o
ano. Uma conversa nova começa sem essa referência. O modelo recebe somente até
dez resumos da conversa atual; tokens e dados da conta não são enviados ao
provedor.

Antes de chegar ao banco, a consulta passa por guardrails e por `sqlglot`: só um
`SELECT` ou `UNION` sobre tabelas e colunas autorizadas pode ser executado. O SQLite abre
em `mode=ro`, enquanto limites de linhas, timeout e joins complexos evitam
sobrecarga. Cache, fallback e avaliações locais mantêm a resposta rápida e
confiável.

## Arquitetura

```mermaid
flowchart LR
    U[Pessoa usuária] --> FE[React + TypeScript]
    FE -->|/api/v1| API[FastAPI]
    FE -->|/genai/api/v1| G[Serviço GenAI]
    API --> OP[(SQLite operacional)]
    API --> TMDB[TMDB opcional]
    G -->|somente leitura| GOLD[(Gold SQLite)]
    G --> GEMINI[Provedor configurado]
    GOLD --> SYNC[Sincronização]
    SYNC --> OP
```

| Camada | Tecnologias |
| --- | --- |
| Interface | React 19, TypeScript, Vite e CSS. |
| API | FastAPI, Pydantic, SQLAlchemy assíncrono e SQLite. |
| Dados | Gold SQLite, Git LFS, Alembic e sincronização transacional. |
| GenAI | FastAPI isolado, SDK Google GenAI, tool calling, `sqlglot` e SQLite read-only. |
| Qualidade | pytest, Ruff, Vitest, Testing Library, oxlint e Docker Compose. |

## Cobertura obrigatória e avaliações locais

A suíte atual reúne 50 perguntas, listadas abaixo. O [catálogo de casos](docs/genai/evaluation-cases.md) reúne os três lotes. A [validação com provedores](docs/genai/provider-validation.md) registra as 50 oficiais e 10 variações aprovadas pela API, somando a rodada e os retestes.

O agente transforma perguntas em SQL e valida a consulta antes de executá-la.
Uma única instrução `SELECT` ou `UNION` nas tabelas e colunas autorizadas pode ser
executada. DDL, DML, múltiplas instruções e acesso a arquivos são rejeitados.
As respostas informam métrica, unidade, período, população válida e limitações.

| Caso | Pergunta que o agente cobre | Regra relevante |
| --- | --- | --- |
| Q01 | Quais são os 10 filmes com maior receita em BRL? | Considera receita informada e usa desempate estável. |
| Q02 | Qual é o lucro médio em BRL por gênero? | Lucro é receita menos orçamento; filme com vários gêneros participa uma vez em cada gênero. |
| Q03 | Quais filmes têm as maiores margens de lucro? | Margem é lucro dividido pela receita; receita precisa ser positiva. |
| Q04 | Quais são os 5 filmes mais populares? | Popularidade é uma pontuação do catálogo, não contagem de visualizações. |
| Q05 | Em quais filmes há maior divergência entre TMDB e IMDb? | Compara notas válidas e mostra também os votos para contextualizar a diferença. |
| Q06 | Qual é a nota IMDb média por ano de lançamento? | Média simples dos filmes lançados até a data atual, com nota e votos válidos, em ordem cronológica. |
| Q07 | Qual ator participou de mais filmes nos últimos cinco anos? | Conta filmes distintos na janela móvel de lançamento. |
| Q08 | Quais diretores têm a maior nota IMDb média considerando no mínimo cinco filmes? | Exige pelo menos cinco filmes com nota e votos válidos por diretor. |
| Q09 | Qual dupla de ator e diretor trabalhou junta em mais filmes? | Conta filmes em comum nos créditos disponíveis. |
| Q10 | Quantos filmes existem associados a cada gênero? | Conta cada filme uma vez dentro de cada gênero. |
| Q11 | Qual produtora acumulou o maior lucro total em BRL? | Soma o lucro integral dos filmes associados a cada produtora. |
| Q12 | Qual gênero tem a maior margem média de lucro? | Faz a média das margens dos filmes elegíveis, não a margem dos totais agregados. |
| Q13 | Quais filmes têm a maior quantidade de avaliações de usuários? | Usa a contagem resumida de avaliações por filme. |
| Q14 | Qual filme tem a maior divergência entre usuários e IMDb? | Compara a média dos usuários e a nota IMDb quando ambas têm votos válidos. |

### Expansão da cobertura (Q15–Q50)

| Caso | Pergunta oficial |
| --- | --- |
| Q15 | Quais os dez documentários de 2016 a 2024 com a maior nota no IMDb e pelo menos mil votos? Em notas iguais, priorize quem tem mais votos. Mostre título, ano, nota e votos. |
| Q16 | De 2016 a 2024, em quais anos saíram mais filmes de terror do que de comédia? Mostre as duas contagens e a diferença em cada ano. |
| Q17 | Entre os filmes que custaram até 10 milhões de reais, quais foram os cinco com maior lucro? Mostre título, orçamento, receita e lucro em reais. |
| Q18 | Quais os cinco filmes com maior nota no IMDb entre os que têm pelo menos 5 mil votos no IMDb, ao menos um voto no TMDB e nota no TMDB pelo menos um ponto menor? Em notas IMDb iguais, priorize quem tem mais votos no IMDb. Mostre título, as duas notas, votos no IMDb e a diferença. |
| Q19 | De 2016 a 2024, em qual ano as animações tiveram a maior nota média no IMDb? Só considere anos com pelo menos dez filmes avaliados. Mostre ano, média e quantidade de filmes. |
| Q20 | Quais diretores trabalharam com Leonardo DiCaprio em pelo menos dois filmes? Mostre quantos fizeram juntos, quantos têm avaliação válida no IMDb e a média dessas notas, ordenando pela maior média. |
| Q21 | Quais três gêneros tiveram o maior lucro médio em reais de 2016 a 2024? Use lucro como receita menos orçamento, só com os dois valores informados. Mostre, nesta ordem: gênero, lucro médio, número de filmes na conta e percentual que deu lucro. |
| Q22 | Dos filmes de ficção científica de 2016 a 2024 com orçamento e receita informados, quantos deram lucro? Mostre o total elegível, quantos deram lucro e a porcentagem. |
| Q23 | Entre produtoras com dez ou mais filmes com orçamento e receita conhecidos, quais as cinco com a maior porcentagem de filmes lucrativos? Mostre o total elegível, quantos deram lucro, a porcentagem e o lucro mediano em reais. |
| Q24 | Desde 2016, quais filmes já lançados têm nota IMDb de pelo menos 8, 10 mil votos ou mais e receita acima do dobro do orçamento positivo? Mostre os dez de maior lucro, com título, ano, nota, votos e lucro em reais. |
| Q25 | Que porcentagem da bilheteria total de 2023 veio dos dez filmes que mais arrecadaram naquele ano? |
| Q26 | Quais filmes tiveram os cinco maiores prejuízos de 2023? |
| Q27 | Quais filmes de animação que saíram no ano passado pelo menos se pagaram? |
| Q28 | Quais filmes de ação que já estrearam este ano têm orçamento e bilheteria informados? |
| Q29 | Dos cinco filmes mais caros de 2023, quais deram prejuízo e quanto faltou para se pagarem? |
| Q30 | Qual foi o orçamento mediano dos filmes de terror de 2024? |
| Q31 | Em quais anos a comédia teve mais estreias, mas o terror teve maior lucro médio? Conte todas as estreias, mesmo sem dados financeiros, e mostre as contagens e as médias dos dois gêneros. |
| Q32 | Qual gênero mais aumentou a bilheteria total de 2022 para 2023, em reais? |
| Q33 | Quais filmes de 2023 ficaram no top 10 tanto em bilheteria quanto em lucro? |
| Q34 | Em 2024, qual gênero teve a maior proporção de filmes com orçamento e bilheteria informados? Qual foi a porcentagem? |
| Q35 | Quanto as animações de 2023 arrecadaram para cada real de orçamento, somando tudo? |
| Q36 | Quais filmes bombaram no ano passado? |
| Q37 | Quantos filmes estrearam nos últimos cinco anos em cada gênero? |
| Q38 | Quem está no elenco de Barbie, de 2023? |
| Q39 | Em que filmes Leonardo DiCaprio atuou sob direção de Martin Scorsese? Mostre o título e o ano de cada um. |
| Q40 | Quais cinco duplas de atores fizeram mais filmes de terror juntas em 2023? Mostre quantos filmes fizeram juntos. Ponha os nomes de cada dupla em ordem alfabética antes de usar os nomes para desempatar o ranking. |
| Q41 | Quais diretores dirigiram pelo menos um filme de terror e um de comédia desde 2016? Mostre até dez nomes em ordem alfabética. |
| Q42 | Quais cinco produtoras fizeram mais coproduções em 2024? Mostre quantos filmes cada uma fez com pelo menos outra produtora. |
| Q43 | Das cinco produtoras com mais filmes de 2023, qual foi o filme de maior bilheteria de cada uma naquele ano? Mostre a bilheteria em reais. |
| Q44 | Qual produtora trabalhou com o maior número de diretores diferentes em 2024? Mostre quantos diretores. |
| Q45 | Quais filmes de 2019 têm nota 8 ou mais e pelo menos 10 mil votos tanto no IMDb quanto no TMDB? Mostre as notas e os votos das duas fontes. |
| Q46 | Quais filmes saem do top 10 por nota no IMDb quando o mínimo sobe de mil para 10 mil votos? Mostre a nota e os votos, usando mais votos para desempatar. |
| Q47 | E dessas aí, quais tiveram nota acima de 7 no IMDb? |
| Q48 | Faz o mesmo pra terror. |
| Q49 | Agora só de 2020 pra cá. |
| Q50 | Quem dirigiu esse filme? |

Além das consultas estruturadas, a busca híbrida usa sinopses para
encontrar filmes por descrição e combina esse recorte com SQL quando necessário.

Os cenários de avaliação, resultados esperados e consultas de referência ficam
em [docs/genai/evaluation-cases.md](docs/genai/evaluation-cases.md) e
[docs/genai/reference-queries.sql](docs/genai/reference-queries.sql). Eles
validam os valores retornados e as colunas relevantes, não a forma textual do
SQL produzido pelo modelo.

Cada caso também registra métrica, unidade, período, população válida e
limitações. Isso evita, por exemplo, tratar uma pontuação de popularidade como
visualizações ou comparar notas sem informar quantos votos as sustentam. As
fórmulas e os filtros completos estão em
[regras de métricas](docs/genai/metric-rules.md).

## Caminhos demonstráveis no chatbot

| Objetivo | Pergunta para testar | Caminho esperado |
| --- | --- | --- |
| Ranking financeiro | `Quais são os 5 filmes com maior receita em BRL?` | SQL validado, tabela, gráfico e insight quando houver dados suficientes. |
| Continuação contextual | Pergunte `Qual produtora acumulou o maior lucro total em BRL?` e depois `E em 2020?` | Mantém a métrica por produtora e aplica o ano à conversa atual. |
| Busca híbrida | `Quais filmes têm histórias sobre viagem no tempo e qual teve maior receita?` | Busca sinopse, restringe candidatos e consulta os valores. |
| Comparação de notas | `Em quais filmes há maior divergência entre TMDB e IMDb?` | Mostra as duas notas na tabela e a diferença entre elas no gráfico de barras. |
| Participação por gênero | `Quantos filmes existem associados a cada gênero?` | Conta os filmes por gênero e apresenta gráfico de rosca com insights. |

## Extras propostos na atividade

O enunciado sugere ampliar o agente com as capacidades abaixo. Elas foram
integradas ao chatbot e podem ser demonstradas na própria interface.

### Guardrails

O serviço verifica a pergunta antes de consultar o modelo e recusa pedidos fora
do escopo do CineData, SQL enviado diretamente e tentativas de alterar as
instruções do agente. Se houver uma consulta analítica, outra camada valida o
SQL gerado:
permite uma única instrução `SELECT` ou `UNION` nas tabelas autorizadas,
limita resultados e bloqueia
escrita, acesso a arquivos e consultas excessivamente custosas. O SQLite é
aberto somente para leitura, mesmo depois da validação.

As proteções são aplicadas em camadas independentes. Assim, uma falha em uma
etapa não concede ao modelo acesso direto ao banco:

| Camada | Aplicação concreta |
| --- | --- |
| Contrato HTTP | Aceita pergunta não vazia de até 1.000 caracteres e no máximo dez resumos de contexto. |
| Filtro de entrada | Normaliza maiúsculas e acentos e bloqueia prompt injection, revelação de instruções, SQL explícito e pedidos para consultar URLs, internet ou fontes externas. |
| Ferramenta do modelo | O provedor recebe a ferramenta `run_sql`. O serviço valida e executa as consultas em modo somente leitura e compara os resultados com referências nos casos cobertos. |
| Validador SQL | `sqlglot` aceita uma única instrução `SELECT` ou `UNION`, com até 16.000 caracteres, oito CTEs, oito `JOINs`, doze subconsultas e 100 linhas. CTE recursiva, `CROSS JOIN`, outro banco, tabelas fora do contrato e funções como `load_extension`, `readfile`, `writefile`, `randomblob` e `zeroblob` são rejeitados. |
| Executor SQLite | Abre o arquivo com `mode=ro`, limita a duração da consulta e usa o autorizador nativo do SQLite para negar `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ATTACH`, `DETACH`, `PRAGMA` e leitura de tabelas que não pertencem à Gold. |

O limite padrão é de cinco segundos; consultas obrigatórias reconhecidamente
mais pesadas recebem limites específicos de quinze ou quarenta e cinco segundos.
O executor busca no máximo 101 linhas para sinalizar truncamento e devolve no
máximo 100 ao chatbot. Uma rejeição retorna uma mensagem controlada, sem expor
o SQL gerado, a estrutura interna ou detalhes das chaves dos provedores.

### Interface visual

O agente funciona dentro do chatbot do CineData. A pessoa envia perguntas em
português e recebe texto, tabelas com nomes de colunas compreensíveis, avisos de
esclarecimento e mensagens de erro. O botão **Ajuda** oferece perguntas prontas,
inclusive as 14 consultas obrigatórias, organizadas por tema e sem mostrar SQL
ou identificadores internos.

### Capturas da interface

Evolução da nota média do IMDb. Em respostas com dados, o botão **Baixar CSV**
exporta todas as linhas retornadas junto do contexto da análise. Quando a resposta
tem gráfico, **Baixar PNG** gera uma imagem da visualização com título, métrica,
unidade, período e recorte aplicados:

![Chatbot exibindo gráfico de linha da nota IMDb média por ano](docs/images/genai/chatbot-grafico-linha.png)

Distribuição dos filmes por gênero, com insights gerados a partir dos resultados:

![Chatbot exibindo gráfico de rosca e insights sobre filmes por gênero](docs/images/genai/chatbot-grafico-rosca-insights.png)

Painel Ajuda, que reúne as consultas obrigatórias organizadas por tema:

![Painel Ajuda do chatbot com perguntas sugeridas](docs/images/genai/chatbot-ajuda-consultas.png)

### Gráficos

Resultados que permitem comparação ganham uma visualização gerada a partir das
mesmas linhas da tabela: barras para rankings, linha para evolução no tempo,
rosca para participações e dispersão para comparar duas notas. A tabela continua
disponível para conferir os valores. Um serviço separado recebe os dados já
consultados e escreve até três insights; ele não executa novas consultas. A
série anual da nota IMDb mantém seu resumo local com contexto sobre o tamanho
das amostras.

### Memória de conversa

Até dez resumos da conversa atual ajudam a interpretar perguntas de
continuação. Em “E em 2020?”, por exemplo, o agente mantém a métrica anterior e
altera o período. Uma nova conversa começa sem esse contexto; o histórico salvo
de cada conta e o modo temporário são extensões dessa experiência.

### Fallback entre modelos

Em falhas transitórias do provedor, como timeout, indisponibilidade ou cota, o
adaptador pode tentar uma vez um modelo alternativo configurado com a mesma
chave. Erros de pergunta, SQL ou banco não acionam essa troca. O modelo que
respondeu fica registrado nos logs do serviço, sem expor a chave ao navegador.

O roteador classifica localmente cada pergunta como simples, analítica, híbrida
ou complexa, sem nova chamada de IA. Perguntas híbridas, longas, comparativas
ou com contexto podem usar o modelo configurado para maior capacidade; as demais
usam o modelo leve. Os casos com consulta de referência usam a rota analítica.
A tentativa alternativa ocorre somente para falhas de rede,
timeout ou respostas 408, 429 e 5xx. Ela não é uma segunda tentativa para
"melhorar" uma resposta nem relaxa guardrails, validação SQL ou limites.

### Cache de respostas

Perguntas livres equivalentes podem ser reutilizadas por cinco minutos na memória
do serviço. As formulações canônicas Q01–Q14 compartilham a resposta pública
por até uma hora entre conversas, inclusive os insights; a primeira execução
ainda gera SQL pelo modelo nos casos que usam essa rota. A chave do cache
considera a pergunta, a revisão do banco analítico, a versão das regras e
a data em UTC.
Perguntas livres também consideram a conversa e o contexto, para que uma
continuação diferente não receba uma resposta antiga. O cache desaparece
quando o serviço reinicia.

Na prática, a chave é um hash SHA-256 da pergunta normalizada, identificador da
conversa (ou do caso fixo), até dez resumos semânticos, tamanho e data de
modificação da Gold, versão das regras e data em UTC. O serviço mantém até 100 respostas
bem-sucedidas em memória;
o texto da pergunta não é usado como identificador em claro. Não há cache
persistente nem compartilhado depois de reiniciar o contêiner.

### Avaliação

Além de comparar as 14 consultas obrigatórias com resultados de referência,
os cenários locais cobrem variações de linguagem, filtros, empates, ausência de
dados e ambiguidades. Modelos simulados permitem
verificar regras, valores e formato das respostas sem gastar cota dos provedores. Essa
avaliação detecta regressões conhecidas; perguntas livres ainda dependem do
comportamento do modelo e dos dados disponíveis.

O avaliador compara colunas e valores devolvidos, não exige que o SQL do modelo
seja textualmente igual ao SQL de referência. Isso permite testar o contrato da
resposta, incluindo métrica, unidade, período, população e limitações, mesmo
quando a consulta válida tiver uma redação diferente. Os testes locais também
cobrem guardrails, timeout, streaming, cache, fallback, continuação de conversa
e falhas controladas da Gold.

### Agente híbrido: busca em sinopses e SQL

Perguntas descritivas procuram filmes nas sinopses por similaridade textual
calculada localmente, sem serviço externo de embeddings. Quando os termos da
pergunta não bastam, o provedor selecionado traduz apenas duas palavras centrais; títulos e
sinopses permanecem no serviço local. A busca exige evidência próxima para os
dois conceitos e descarta sinopses sem descrição. Se a mesma
pergunta pedir um número, os filmes encontrados orientam uma consulta SQL
validada no banco analítico. Por exemplo, “Quais filmes falam de viagem no tempo
e qual teve maior receita?” combina a seleção por descrição com a comparação de
receitas, mantendo a origem dos dados identificada na resposta.

O índice é construído a partir das sinopses disponíveis na Gold e
reconstruído somente quando tamanho ou data de modificação do arquivo mudam. A
busca remove palavras de formulação como “qual”, “maior” e “receita”, mede a
similaridade por termos e ordena candidatos por pontuação e título. Quando a
pergunta também pede receita, o serviço classifica todos os candidatos
encontrados com uma consulta local determinística; o modelo não escolhe uma
amostra diferente a cada resposta.

### Progresso, privacidade e respostas estruturadas

A interface usa `POST /api/v1/questions/stream`, que envia eventos NDJSON de
entendimento, busca, preparação e resultado. Os eventos descrevem etapas
visíveis da operação, sem expor raciocínio interno do modelo ou SQL. Cabeçalhos
de não cache e não buffering mantêm o progresso legível mesmo atrás do proxy.

O navegador acessa o serviço pelo proxy `/genai/api/v1`; as chaves dos provedores ficam
somente no ambiente do contêiner. Para continuidade, o GenAI recebe até dez
resumos da conversa atual, e não o histórico persistente completo da conta. A
resposta final possui contrato estruturado com texto, linhas, colunas,
metadados da métrica, origem, indicação de cache, truncamento e quantidade de
tool calls. Gráficos e insights consomem essas mesmas linhas já validadas; o
serviço de insights não tem acesso à Gold e não executa SQL.

### Ampliações próprias do CineData

Além desses extras, o projeto inclui histórico privado com conversas salvas e
modo temporário; exportação de tabelas em CSV e gráficos em PNG; progresso
durante o processamento; e roteamento entre modelos conforme a complexidade da
pergunta. Essas capacidades complementam os extras acima, mas não são requisitos
extras separados do enunciado.

## Bancos de dados

`data/cinerocket.db` é a fonte Gold analítica distribuída por Git LFS e montada
somente para leitura. Em uma instalação nova com o snapshot Gold distribuído
neste repositório, a preparação copia o arquivo de uma vez, verifica seu
SHA-256 e adapta a tabela de avaliações; o backend aplica as migrações sem
reimportar o catálogo linha a linha. `data/rocketlab.db` preserva contas,
listas, avaliações, comunidades e conversas. Inicializações seguintes
reutilizam esse banco e o fingerprint evita sincronizações desnecessárias.

| Banco | Papel |
| --- | --- |
| `data/cinerocket.db` | Fonte Gold para analytics e GenAI. |
| `data/rocketlab.db` | Banco operacional local do CineData. |
| Volume `genai-gold` | Cópia local para acelerar o serviço GenAI. |

## Estrutura relevante para a entrega

```text
genai/
  app/
    agent.py               Orquestrador da pergunta analítica
    agent_models.py        Contratos de tool calling e resposta
    provider_router.py     Roteamento e fallback entre provedores
    gemini_adapter.py      Integração com Gemini
    question_guard.py      Guardrails de pergunta
    sql_guard.py           Validação de SQL permitido
    sql_executor.py        Execução SQLite somente leitura
    semantic_search.py     Busca híbrida por sinopse
    insight_service.py     Insights para resultados numéricos
    evaluation_runner.py   Avaliações locais Q01-Q14
  tests/                   Testes do módulo GenAI
docs/genai/                Schema, regras e SQL de referência
frontend/src/components/   Chatbot, tabelas, gráficos e apresentação
backend/app/conversations/ Histórico privado e modo temporário
data/cinerocket.db         Gold SQLite, obtido por Git LFS
docker-compose.yml         Serviços frontend, backend e GenAI
```

## Como executar com Docker Compose

### Pré-requisitos

- Docker Desktop com Docker Compose v2;
- Git e Git LFS somente para clonar e obter o arquivo Gold;
- ao menos um provedor de IA configurado para consultas de dados no chatbot.

O Git LFS é necessário uma única vez porque o banco Gold tem cerca de 722 MB e
é montado pelo host como arquivo somente leitura. Depois do clone, baixe o
banco antes de iniciar o Compose:

```powershell
git lfs install
git clone https://github.com/GuilhermeRangel1/CineData-GenAi.git
cd CineData-GenAi
git lfs pull
```

O download precisa ocorrer fora do contêiner porque a imagem não recebe a
pasta `.git` nem as credenciais Git da pessoa que clonou o repositório.

Para habilitar **Analytics → Chatbot**, defina `GENAI_INTERNAL_TOKEN` no
`.env` da raiz antes de subir o Compose. Use um valor aleatório exclusivo.
O Compose repassa o mesmo token ao backend e ao GenAI. Veja a
[configuração da API de observabilidade](docs/genai/observability-api.md).

O Compose usa `pull_policy: build`, construindo as imagens locais antes da
subida. Ele prepara o banco operacional, aplica as migrações e inicia o GenAI
automaticamente. Na primeira execução, a cópia e a construção dos índices
ainda podem levar alguns minutos conforme o disco e a máquina. Para executar
em segundo plano:

```powershell
docker compose up -d
```

Quando os serviços estiverem saudáveis, abra **http://localhost:8080** e use a
aba **Chatbot** para realizar as consultas da entrega. Essa é a única porta que
uma pessoa avaliando o projeto precisa acessar.

Endereços disponíveis:

- **CineData e chatbot:** http://localhost:8080
- **API do CineData:** http://localhost:8000
- **Documentação técnica da API:** http://localhost:8000/docs
- **Saúde do serviço GenAI:** http://localhost:8001/health

Conta de demonstração local:

```text
E-mail: admin@admin.com
Senha: admin123
```

Essas credenciais são apenas para desenvolvimento local. Antes de expor o
projeto a uma rede, troque `JWT_SECRET_KEY` e as credenciais iniciais.

Para encerrar mantendo os dados, use `Ctrl+C` ou `docker compose down`. Para
recomeçar o banco operacional, remova `data/rocketlab.db`; não remova o Gold.

### Provedores e fallback

O chatbot usa Gemini → Groq → OpenRouter por padrão. Configure as chaves em
`genai/.env`; Groq e OpenRouter também precisam de um modelo explícito com tool
calling. Rotas sem chave/modelo são ignoradas. A ordem é configurável:

```dotenv
GENAI_PROVIDER_ORDER=gemini,groq,openrouter
GENAI_GROQ_API_KEY=
GENAI_GROQ_MODEL=
GENAI_OPENROUTER_API_KEY=
GENAI_OPENROUTER_MODEL=
GENAI_PROVIDER_TIMEOUT_SECONDS=12
GENAI_GEMINI_ANALYTICAL_TIMEOUT_SECONDS=20
GENAI_OPENROUTER_ANALYTICAL_TIMEOUT_SECONDS=36
GENAI_PROVIDER_BUDGET_SECONDS=40
GENAI_PROVIDER_COOLDOWN_SECONDS=60
```

Em timeout, falha de rede, 429 ou erro 5xx, o serviço tenta a próxima rota e
aguarda o cooldown antes de sondar a rota com falha. Credenciais rejeitadas
desativam a rota até reiniciar com a configuração corrigida. O orçamento de
inferência é compartilhado pelos turnos e insights da pergunta, sem incluir
o tempo de SQL. Cada chamada cancela o transporte ao atingir seu limite.
Não são feitas chamadas paralelas especulativas aos provedores.

Depois de editar o `.env`, aplique com `docker compose up -d --no-build --no-deps genai`.
O fallback reduz interrupções, mas não garante disponibilidade nem cota.
O cache válido continua sendo reutilizado; sem resposta utilizável, o serviço
informa indisponibilidade. Consulte o [roteiro de testes reais](docs/genai/provider-validation.md)
para testar cada provedor isolado e a cadeia sem esconder falhas com cache.

### Modelos Gemini

Não é preciso criar `genai/.env` para iniciar o CineData. Sem nenhum provedor
configurado, o chatbot mostra um aviso de configuração, mantém a orientação sobre o uso do site e
bloqueia todas as consultas a dados de filmes. Isso inclui as perguntas da
Ajuda: as 14 consultas canônicas geram SQL pelo provedor selecionado e só ficam
disponíveis depois da configuração de pelo menos uma rota.

Para habilitar consultas analíticas, copie o arquivo de exemplo e preencha
somente a chave:

```powershell
Copy-Item genai/.env.example genai/.env
```

Os demais valores do `genai/.env` já têm padrão. Na rota Gemini, a mesma chave atende ao modelo
leve, ao modelo para perguntas complexas e ao fallback:

```dotenv
GENAI_GEMINI_API_KEY=sua_chave
GENAI_GEMINI_MODEL=gemini-3.5-flash-lite
GENAI_GEMINI_COMPLEX_MODEL=gemini-3.5-flash
GENAI_GEMINI_FALLBACK_MODEL=gemini-3.5-flash
```

Se o Compose já estiver em execução, recrie o serviço após editar `genai/.env`
e atualize a página:

```powershell
docker compose up -d --force-recreate genai
```

Sem a chave, as demais áreas do CineData continuam disponíveis; pedidos de
dados enviados diretamente à API retornam `provider_not_configured`.

## Execução sem Docker

É necessário Python 3.11+ e Node.js compatível com Vite. Primeiro, execute
`git lfs pull`.

```powershell
# Backend
Copy-Item backend/.env.example backend/.env
Set-Location backend
py -3.11 -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\python -m app.db.gold_seed --database-url "sqlite+aiosqlite:///./rocketlab.db"
.\.venv\Scripts\uvicorn app.main:app --reload
```

```powershell
# GenAI, em outro terminal
Copy-Item genai/.env.example genai/.env
Set-Location genai
python -m pip install -e ".[dev]"
python -m uvicorn app.main:app --reload --port 8001
```

```powershell
# Frontend, em outro terminal
Copy-Item frontend/.env.example frontend/.env
Set-Location frontend
npm ci
npm run dev
```

O frontend de desenvolvimento abre em `http://localhost:5173` e usa o proxy do
Vite para encaminhar o GenAI local.

## Configuração por ambiente

Para executar a demonstração com Docker Compose, o único valor que a pessoa
precisa fornecer para usar a rota Gemini é `GENAI_GEMINI_API_KEY` em
`genai/.env`. O Compose já define banco, rotas, conta de
demonstração e endereços do frontend; não é necessário criar `backend/.env` nem
`frontend/.env` nesse fluxo.

| Variável | Quando configurar |
| --- | --- |
| `GENAI_GEMINI_API_KEY` | Habilita a rota Gemini; opcional com outro provedor configurado. |
| `GENAI_GROQ_API_KEY`, `GENAI_GROQ_MODEL` | Habilitam a rota Groq quando ambos estão preenchidos. |
| `GENAI_OPENROUTER_API_KEY`, `GENAI_OPENROUTER_MODEL` | Habilitam a rota OpenRouter quando ambos estão preenchidos. |
| `GENAI_PROVIDER_ORDER` | Ordem das rotas; permite também testar um provedor isolado. |
| `GENAI_PROVIDER_TIMEOUT_SECONDS`, `GENAI_PROVIDER_BUDGET_SECONDS`, `GENAI_PROVIDER_COOLDOWN_SECONDS` | Limites positivos: chamada, inferência por pergunta e pausa após falha. |
| `GENAI_GEMINI_ANALYTICAL_TIMEOUT_SECONDS`, `GENAI_OPENROUTER_ANALYTICAL_TIMEOUT_SECONDS` | Limites por chamada analítica no Gemini e no OpenRouter, sujeitos ao orçamento da pergunta. |
| `GENAI_GEMINI_MODEL`, `GENAI_GEMINI_COMPLEX_MODEL`, `GENAI_GEMINI_FALLBACK_MODEL` | Opcional. Use somente para trocar os modelos padrão. |
| `TMDB_API_TOKEN` | Opcional. Habilita a busca administrativa no TMDB. |
| `GENAI_TMDB_API_TOKEN` | Opcional. Ajuda o chatbot a resolver títulos e obter sinopses. |
| `JWT_SECRET_KEY`, `INITIAL_ADMIN_*` | Somente ao mudar a configuração local padrão ou publicar o projeto. |
| `DATABASE_URL`, `GOLD_DATABASE_PATH`, `VITE_API_BASE_URL`, `VITE_GENAI_API_BASE_URL` | Somente na execução manual, fora do Docker Compose. |

## Testes

### Integração contínua

O workflow `.github/workflows/ci.yml` verifica PRs para `main`, `develop` e `prod`, pushes
nessas branches e execuções manuais. Backend, GenAI e frontend rodam em paralelo,
com cache de dependências e cancelamento da execução anterior do mesmo PR.
Cada job tem limite de cinco minutos, incluindo instalação e verificações.

Os jobs Python usam Python 3.12, Ruff e os testes locais existentes. O frontend
usa Node.js 24, lint, testes e build. O CI não precisa de chaves, chamadas reais
às APIs, Docker nem download do Gold por Git LFS; os testes usam dados temporários
e transportes simulados. O tempo real deve ser medido nas execuções do GitHub,
pois instalação sem cache e filas podem aumentar a duração.

Os testes do agente usam clientes simulados e não consomem cota de API. As
consultas Q01–Q14 também podem ser comparadas com o banco configurado no
Compose, usando SQL de referência como modelo simulado:

```powershell
docker compose run --rm --no-deps -v "${PWD}:/project:ro" -e PYTHONPATH=/project/genai --entrypoint sh genai -c "cd /project && python genai/scripts/evaluate_agent_snapshot.py"
```

Para executar as suítes de desenvolvimento sem Docker, a partir da raiz:

```powershell
Push-Location backend
.\.venv\Scripts\python -m pytest
.\.venv\Scripts\ruff check .
Pop-Location
```

```powershell
Push-Location genai
python -m pytest
python -m ruff check .
Pop-Location
```

```powershell
Push-Location frontend
npm ci
npm run test
npm run lint
npm run build
Pop-Location
```

## Documentação complementar

- [Banco de dados e sincronização Gold](docs/database.md)
- [Guia de backend](docs/backend.md)
- [Interface](docs/frontend.md)
- [Esquema permitido pelo agente](docs/genai/gold-schema.md)
- [Regras de métricas](docs/genai/metric-rules.md)
- [Consultas SQL de referência](docs/genai/reference-queries.sql)
- [Casos de avaliação Q01–Q50](docs/genai/evaluation-cases.md)
- [Revisão final da entrega GenAI](docs/genai/review-final.md)
- [Detalhes do módulo GenAI](genai/README.md)

## Limitações conhecidas

- SQLite e execução local atendem à demonstração; produção concorrente exige
  banco servidor e infraestrutura dedicada.
- A qualidade das respostas analíticas depende do provedor selecionado e dos dados Gold.
- A busca por sinopses usa similaridade de termos, que pode não encontrar uma
  ideia quando ela não aparece nos textos disponíveis.
- A avaliação local confirma os casos de referência; perguntas livres ainda
  dependem do SQL produzido pelo modelo configurado.
- Em perguntas livres sobre pessoas, nomes com o mesmo prefixo podem ser
  confundidos (por exemplo, Tom Holland e Tom Hollander); confira os nomes
  retornados antes de interpretar a contagem como referente a uma única pessoa.
- O cache de respostas é temporário e fica na memória do serviço GenAI.
- O mapa de gostos usa o catálogo local e não recomenda filmes fora da base.
- Imagens, trailers e TMDB dependem dos serviços de origem e da conexão.
