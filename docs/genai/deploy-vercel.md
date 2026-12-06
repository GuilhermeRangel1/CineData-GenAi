# Deploy do CineData na Vercel

O projeto usa três aplicações Vercel. `cinedata-web` serve o frontend Vite, `cinedata-api` serve o backend FastAPI e `cinedata-genai` executa o chatbot. Os rewrites do frontend encaminham a API e as rotas públicas do GenAI pelo domínio do site.

O backend usa Neon Postgres. Em uma base vazia, configure `DATABASE_URL`, aplique `python -m alembic upgrade head` a partir de `backend/` e carregue o catálogo com `python -m app.db.gold_seed --gold-database ../data/cinerocket.db`. A carga inicial do Postgres recusa um catálogo já preenchido. Configuração e uso local de SQLite continuam disponíveis no Compose.

Para atualizar uma base existente, aplique as migrações pendentes com `python -m alembic upgrade head` usando o banco de destino antes do deploy do backend. A migração `0025_add_refresh_sessions` cria a tabela da renovação de login. O fluxo pelo domínio do frontend usa um cookie persistente de 90 dias, renovado no uso. Sessões abertas antes dessa atualização adquirem o cookie no próximo login.


O GenAI consulta o catálogo Turso com `GENAI_GOLD_REMOTE_URL`, um `GENAI_GOLD_REMOTE_TOKEN` somente de leitura e `GENAI_GOLD_REMOTE_REVISION` para invalidar o cache quando o catálogo mudar. O catálogo remoto precisa das tabelas Gold e da coluna `dim_movies.cinedata_title_key` preenchida com a normalização de título usada pelo GenAI. A observabilidade usa o Postgres com `GENAI_OBSERVABILITY_POSTGRES_URL` ou o `DATABASE_URL` da integração Neon. Ao empacotar `genai/` separadamente, inclua uma cópia de `docs/platform-guide.md` em `app/platform-guide.md`.

Enquanto uma importação do Turso estiver incompleta, `GENAI_PACKAGED_GOLD_ENABLED=true` no build e no runtime usa uma cópia integral do catálogo. O build baixa a revisão pública fixada em `genai/build_gold_snapshot.py`, verifica o SHA-256 e compacta o banco. A função descompacta a cópia na área temporária e abre o SQLite em somente leitura. A observabilidade continua no Postgres.

Configure `VITE_API_BASE_URL=/api/v1` no frontend. Use o mesmo `GENAI_INTERNAL_TOKEN` nos dois serviços Python e configure `GENAI_INTERNAL_BASE_URL` no backend com a URL do GenAI seguida de `/api/v1`. Chaves de provedores, TMDB, JWT e credenciais de banco ficam nas variáveis dos serviços.

Na demonstração pública, `GENAI_PUBLIC_QUESTIONS_ENABLED=false` exige login para perguntar. `GENAI_DAILY_QUESTION_LIMIT=25` limita o total diário em UTC. A demonstração usa um modelo OpenRouter com o sufixo `:free`, com os demais provedores fora da ordem de roteamento.

## Deploy pelo GitHub Actions

Após os testes do backend, do GenAI e do frontend passarem, o workflow `CI` publica os três serviços em pushes para `prod` ou na execução manual nessa branch. Depois da publicação, verifica a saúde dos serviços e os caminhos públicos do frontend. Configure `VERCEL_TOKEN` como segredo do ambiente `production` no GitHub Actions, com acesso à equipe Vercel que hospeda o CineData.

## Conta administrativa

Cadastre uma conta pelo site publicado. A promoção para administrador é feita no banco de produção, sobre a conta identificada pelo e-mail cadastrado. O administrador entra pelo mesmo formulário de login e usa a própria senha. O administrador de exemplo do Docker é exclusivo do ambiente local.
