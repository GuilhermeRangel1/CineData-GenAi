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
- O indicador **Acertos** divide as perguntas concluídas com sucesso por todas as perguntas em estado terminal. Ele mede a conclusão do fluxo, sem avaliar a qualidade da resposta.
- A cobertura do custo usa o total de tentativas. O valor parcial soma as tentativas com estimativa. Uma pergunta sem tentativas tem custo de modelo zero.
- **Precisão verificada** divide os resultados tabulares do modelo que passaram na comparação pela quantidade de comparações registradas no período. As comparações usam as colunas esperadas e as linhas da consulta de referência no Gold. Uma divergência permanece na amostra mesmo quando a consulta de referência recupera a resposta. Respostas de cache, perguntas sem comparação e registros anteriores à instrumentação ficam fora da amostra. O indicador cobre os dados tabulares e não avalia o texto da resposta.
