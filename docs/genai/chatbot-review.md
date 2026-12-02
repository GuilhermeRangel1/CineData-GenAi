# Roteiro de revisão do Chatbot

## Avaliação da explicação

Use perguntas e respostas sintéticas ou autorizadas para revisão. Registre o ID de uma amostra, o cenário, os quatro resultados abaixo e a justificativa. Mantenha respostas reais autorizadas em um local privado com acesso restrito aos revisores designados e prazo de exclusão definido antes da coleta. O painel operacional recebe apenas o desfecho e a comparação com a referência.

| Critério | Pergunta para o revisor |
| --- | --- |
| Clareza | A resposta explica termos, unidades e ressalvas relevantes em linguagem legível? |
| Resposta direta | A primeira parte responde ao pedido ou explica a informação que falta? |
| Completude | A resposta inclui os dados e o recorte pedidos, ou explica por que não pode fornecê-los? |
| Coerência | Os valores e as conclusões conferem com os dados ou com a ausência de resultados? |

Marque cada critério como **Atende**, **Não atende** ou **Não se aplica**, com uma justificativa curta.

### Revisão inicial com exemplos sintéticos

| Cenário | Resposta | Clareza | Direta | Completa | Coerente |
| --- | --- | --- | --- | --- | --- |
| Maior receita em 2024, referência de R$ 12 milhões para Filme A | Em 2024, Filme A liderou a receita no catálogo, com R$ 12 milhões. | Atende | Atende | Atende | Atende |
| Nenhum filme atende ao filtro de 2024 | A busca falhou. | Atende | Não atende | Não atende | Não atende |
| Pessoa pede os filmes mais populares sem dizer o período | Você quer os filmes mais populares de qual período? Posso usar todo o catálogo. | Atende | Atende | Atende | Não se aplica |

O segundo exemplo confunde consulta concluída sem resultados com erro técnico. A amostra serve para calibrar os critérios antes de revisar respostas reais.

## Teste com administrador

Convide uma pessoa que não participou da implementação para investigar um período com erro final e uma tentativa recuperada. Sem explicar as telas, peça que identifique quantas perguntas ficaram sem resposta, qual provedor falhou e em que etapa ocorreu a falha. Registre a resposta e os pontos de hesitação. Use dados de teste e evite conversas privadas.
