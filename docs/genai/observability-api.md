# Contrato da API — Observabilidade do GenAI

Os caminhos abaixo pertencem à API autenticada do CineData.

| Método e caminho | Acesso | Resultado |
| --- | --- | --- |
| `GET /api/v1/admin/analytics/genai/resumo` | Admin | Indicadores, evolução diária e uso por modelo no período. |
| `GET /api/v1/admin/analytics/genai/perguntas` | Admin | Histórico paginado com hora, ID, rota, status, duração e custo estimado. |
| `GET /api/v1/admin/analytics/genai/perguntas/{request_id}` | Admin | Registro e tempos por etapa, SQL permitido, linhas retornadas e chamadas ao modelo, incluindo tentativas e fallbacks. |
| `GET /api/v1/minha-conta/genai/perguntas/{request_id}/detalhes` | Conta proprietária | Duração total, fontes, filtros e SQL executado quando a rota e as permissões permitirem. |
| `POST /api/v1/minha-conta/genai/perguntas` e `POST /api/v1/minha-conta/genai/perguntas/stream` | Conta autenticada | Consulta ao GenAI com identidade vinculada pelo backend, incluindo o fluxo NDJSON. |

## Autorização e integração

- Validar o papel atual da conta no backend com `get_current_admin`. Para o chat, validar a sessão e conferir o proprietário do registro antes de montar a resposta. A projeção do chat contém apenas os campos listados na tabela.
- Derivar a identidade da sessão validada, por um canal autenticado entre os serviços. O cliente pode receber e usar o ID da pergunta, e o backend resolve a identidade da conta independentemente desse ID.
- Manter operações internas de telemetria fora dos caminhos públicos do proxy `/genai` e exigir autenticação entre serviços. Guardar telemetria fora da base Gold.
- Usar o mesmo ID para resposta direta e streaming, com um único estado final por pergunta. Preservar o formato dos eventos NDJSON existentes, expondo o ID como campo adicional do resultado quando aplicável.
- Omitir prompts completos e segredos. O SQL exibido é uma representação da consulta, com literais substituídos por `?` e comentários removidos.

## Campos e filtros

- **Resumo.** Aceita `periodo_dias` de 7, 30 ou 90, com padrão de 30. Retorna `periodo_dias`, `metricas`, `evolucao` e `modelos`. As métricas incluem `perguntas`, `chamadas_modelo`, `latencia` (p50, p95 em milissegundos e tamanho da amostra), `erros` (quantidade, taxa e base), `cache` (acertos, taxa e base) e `custo_estimado` (valor, moeda, chamadas com custo e total de chamadas). A evolução traz data, volume, p95 e custo estimado. O uso por modelo traz provedor, modelo, chamadas, tokens de entrada e saída, custo estimado, moeda e chamadas com custo.
- **Histórico.** Aceita o mesmo período e os filtros `rota`, `provedor`, `modelo`, `status`, `pagina` e `tamanho_pagina`, com limite de tamanho na API. Retorna `pagina`, `tamanho_pagina`, `total` e `itens`, do mais recente ao mais antigo. Cada item inclui `request_id`, `iniciada_em`, `rota`, `status`, `duracao_ms`, `cache_hit`, `chamadas_modelo`, `custo_estimado`, `moeda` e `tentativas_com_custo`. Quando provedor e modelo forem filtrados juntos, ambos devem corresponder à mesma tentativa.
- **Detalhe administrativo.** Retorna `request_id`, `iniciada_em`, `finalizada_em`, `rota`, `status`, `duracao_total_ms`, `cache_hit`, `origem`, `etapas`, `tentativas`, `sql_gerado`, `sql_executado` e `linhas_retornadas`. Uma etapa tem nome, duração e status. Uma tentativa tem provedor, modelo, duração, status, tokens, custo estimado, moeda, código de erro e indicação de fallback.
- **Detalhe no chat.** Retorna `request_id`, `duracao_ms`, `origem`, `filtros`, `sql_executado` e `linhas_retornadas`. Campos sem aplicação ou cuja divulgação seja restrita podem ser nulos. A associação verificada com a conta deve existir antes de expor o endpoint.
- **Dados ausentes.** Usar `null` para custo indisponível ou tokens não reportados. Zero é válido para custos conhecidos ou respostas sem chamada ao modelo. Custos parciais acompanham a contagem de chamadas cobertas e o total. Status terminais previstos são `sucesso`, `erro`, `timeout` e `cancelada`.

## Erros

Os endpoints de leitura usam o envelope do backend `{codigo, mensagem}`. Retornam 401 para sessão ausente ou inválida, 403 para acesso administrativo negado, 404 para registro inexistente ou pertencente a outra conta, 422 para filtros inválidos e 503 para indisponibilidade da telemetria. O proxy de perguntas preserva os erros e eventos NDJSON do GenAI.

## Configuração local

Configure o mesmo `GENAI_INTERNAL_TOKEN` nos dois serviços. No Docker Compose, ele pode ser fornecido pelo ambiente do shell que executa o Compose ou pelo `.env` local da raiz. Use um valor aleatório exclusivo e guarde-o no lado do servidor. O Compose direciona o backend ao GenAI pela rede interna e monta um volume dedicado para o banco de telemetria.

Na execução manual, aponte `GENAI_INTERNAL_BASE_URL` no backend para a URL do serviço GenAI, incluindo o prefixo `/api/v1`, e configure `GENAI_OBSERVABILITY_DB_PATH` no GenAI para um arquivo SQLite gravável fora do Gold. O chat continua funcionando sem o token interno. Nessa configuração, o histórico administrativo fica indisponível e as novas consultas ficam sem associação verificada com a conta.

Para estimar custos, configure `GENAI_MODEL_PRICING_JSON` no serviço GenAI com tarifas por provedor e modelo em USD por milhão de tokens de entrada e saída. Consulte as tarifas aplicáveis à conta. Chamadas sem tarifa ou sem consumo reportado entram na contagem de chamadas com custo indisponível.

O mapa usa chaves `provedor/modelo`. Exemplo com valores fictícios para a integração local:

```json
{
  "groq/modelo-ficticio": {
    "input_usd_per_million": 0.15,
    "output_usd_per_million": 0.60
  }
}
```

O serviço aplica a retenção de 90 dias por padrão. Ajuste `GENAI_OBSERVABILITY_RETENTION_DAYS` de acordo com a necessidade da instalação.

## Base dos indicadores

- O período inclui o dia corrente e é agrupado por dia em UTC. Os indicadores usam perguntas em estado terminal.
- p50 e p95 usam perguntas concluídas com sucesso e duração registrada. A taxa de erros divide erros e timeouts pelo total do período. A taxa de cache divide acertos pelo mesmo total.
- Os quatro desfechos técnicos dividem as perguntas em estado terminal. Uma pergunta concluída com falhas recebeu resposta apesar de uma falha em chamada ao modelo. Cada tentativa continua contada individualmente em uso por modelo.
- A cobertura do custo usa o total de tentativas. O valor parcial soma as tentativas com estimativa. Uma pergunta sem tentativas tem custo de modelo zero.
- **Concordância com a referência** mostra as perguntas comparadas e a proporção que concordou com a referência. A cobertura informa quantas perguntas do período foram verificadas. As comparações usam as colunas esperadas e as linhas da consulta de referência no Gold. Uma divergência permanece na amostra mesmo quando a consulta de referência recupera a resposta. Respostas de cache, perguntas sem comparação e registros anteriores à instrumentação ficam fora da amostra. O indicador cobre os dados tabulares e não avalia o texto da resposta.

## Diagnóstico administrativo

- O resumo agrega desfechos técnicos no período e por dia. Consultas em andamento há mais de 30 segundos são contabilizadas à parte. Estar em andamento além desse limite é um sinal de investigação; só uma falha registrada pode confirmar timeout.
- O resumo compara volume, perguntas afetadas, perguntas sem resposta, p95 e estimativa no plano pago com a janela imediatamente anterior de mesma duração. A estimativa do comparativo usa a mesma referência paga da série diária. Períodos sem chamadas com referência têm valor comparativo indisponível.
- A latência de streaming mede, no servidor, o tempo até emitir o primeiro progresso e a resposta final. Não inclui o tempo de transporte ou de renderização no navegador. Duração e tamanho da amostra também podem ser consultados por cache e modelo.
- No histórico, `status=sem_resposta` seleciona erros finais e timeouts finais. `status_chamada=falha` seleciona tentativas malsucedidas. Provedor, modelo e status da chamada, quando combinados, correspondem à mesma tentativa. `resultado` filtra o tipo de resposta.
- `request_id` busca um UUID exato e prevalece sobre período e demais filtros. A consulta pode localizar registros em andamento. Um ID ausente ou expirado retorna lista vazia. A busca continua restrita ao administrador.
- O detalhe informa o desfecho da resposta, o diagnóstico registrado e a sequência de tentativas. Registros anteriores à coleta podem ter dados ausentes.

No histórico administrativo, `avaliacao` aceita `avaliada`, `divergente` e `sem_avaliacao`. O filtro usa a última comparação registrada por pergunta, incluindo revisões posteriores. Respostas do cache ficam fora da amostra. Uma busca por ID ignora esse filtro.
