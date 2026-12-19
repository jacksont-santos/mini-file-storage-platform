# V5 — ambientes, Docker e CI

A V5 mantém os contratos e a arquitetura da V4, incluindo HLS, FFmpeg e o worker. Não adiciona autenticação nem deploy automatizado.

## Arquivos e responsabilidades

| Arquivo                              | Responsabilidade                                                                                                |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `Dockerfile`                         | Build TypeScript/Prisma, imagem de migrações, runner de integração e runtime sem ferramentas de desenvolvimento |
| `apps/web/Dockerfile` e `nginx.conf` | Build React/Vite, servidor estático não root, rotas SPA e proxy `/api`                                          |
| `compose.yaml`                       | Infraestrutura local persistente e perfil `full` para API/frontend                                              |
| `compose.prod.yaml`                  | API, worker, frontend e migrações; PostgreSQL, Redis e MinIO externos                                           |
| `compose.test.yaml`                  | Ambiente descartável sem portas públicas nem credenciais do `.env`                                              |
| `.github/workflows/ci.yml`           | Tipos, lint, testes, builds e integração em PRs para `main`                                                     |

## Desenvolvimento

Requisitos: Node 22.13 ou superior na linha 22, npm, Docker Desktop/Engine com Compose e containers Linux. O lint possui dependências que exigem Node >=20.19, acima do mínimo histórico da V4; use Node 22 também localmente para reproduzir o CI. Preserve seu `.env` existente.

```sh
npm ci
npm ci --prefix apps/web
# Apenas na primeira configuração: copie .env.example para .env e ajuste as credenciais.
docker compose up -d --build postgres minio redis
npm run prisma:generate
npm run prisma:migrate
docker compose up -d --build worker
npm run start:dev
# Em outro terminal:
npm run web:dev
```

API: `http://127.0.0.1:3000`; Swagger: `/docs`; cliente original: `/client/`; React: `http://127.0.0.1:5173/videos`. O hot reload continua disponível pelo Nest/ts-node-dev e pelo Vite.

Para o worker local, instale FFmpeg/ffprobe, pare o worker do Docker e execute `npm run worker:dev`. Mantenha apenas um worker ativo, conforme o desenho da V4.

Para executar também API e frontend em containers, pare os processos locais que usam as mesmas portas:

```sh
docker compose --profile full up -d --build
```

O frontend compilado estará em `http://127.0.0.1:8080/videos`. As migrações precisam ter sido executadas antes. `compose.yaml` preserva os volumes locais da V4. Para usar serviços externos no desenvolvimento, configure `.env` e execute os processos locais sem subir esses serviços no Compose.

## Produção

Use **somente** `compose.prod.yaml`; não o combine com `compose.yaml`, que define serviços e portas de desenvolvimento.

1. Copie `.env.production.example` para `.env.production` e forneça as credenciais e os endereços externos.
2. Prepare PostgreSQL, Redis e MinIO compatível com a implementação atual. Redis deve usar `maxmemory-policy noeviction`. O bucket MinIO deve existir ou a credencial deve permitir criá-lo na inicialização.
3. Garanta conectividade de saída dos containers, TLS conforme os serviços e espaço no disco temporário para partes e transcodificação.
4. Construa as imagens, execute migrações uma vez e inicie os serviços:

```sh
docker compose --env-file .env.production -f compose.prod.yaml build
docker compose --env-file .env.production -f compose.prod.yaml --profile tools run --rm migrate
docker compose --env-file .env.production -f compose.prod.yaml up -d --wait
docker compose --env-file .env.production -f compose.prod.yaml ps
```

`APP_ENV_FILE` altera o arquivo injetado nos containers (padrão `.env.production`). `--env-file` fornece as variáveis de interpolação do Compose, como `WEB_PORT`; são funções distintas. Evite imprimir `docker compose config` em logs públicos porque ele pode mostrar segredos; use `config --quiet` para validação.

O frontend escuta em `127.0.0.1:8080` por padrão. Coloque um proxy TLS com controle de acesso na frente desse endereço, configurado para suportar arquivos grandes, timeouts longos, HTTP Range e uploads sem buffering integral. A V4 não possui autenticação: não exponha a API de escrita anonimamente à Internet. A proteção de acesso e os certificados pertencem ao ambiente de implantação, não a uma nova funcionalidade da V5.

Dentro da rede Compose, Nginx encaminha `/api/*` à API e mantém as rotas `/videos/...` como SPA. A API não publica uma porta no host em produção. A imagem compartilhada de API/worker contém FFmpeg; ambos executam como `node`. Nginx executa como `nginx` em porta não privilegiada.

As imagens de aplicação contêm somente os artefatos necessários; a CLI Prisma e as ferramentas de build permanecem na imagem separada de migração. As migrações são manuais para evitar concorrência na inicialização. Não há publicação de imagens nem CD.

### Configuração

| Variável                                                                   | Uso                                                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                 | `development`, `test` ou `production`                                                 |
| `LOG_LEVEL`                                                                | `debug`, `log`, `warn` ou `error`; padrão debug em desenvolvimento e log em produção  |
| `DATABASE_URL`                                                             | PostgreSQL, com credenciais codificadas na URL e TLS conforme o provedor              |
| `REDIS_URL`                                                                | `redis://` ou `rediss://`, credenciais opcionais e banco numérico no caminho          |
| `MINIO_ENDPOINT`, `MINIO_PORT`, `MINIO_USE_SSL`                            | Conexão ao armazenamento; endpoint é hostname, sem protocolo/caminho                  |
| `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET`                     | Credenciais e bucket físico                                                           |
| `WEB_ORIGINS`                                                              | Origens HTTP(S) exatas, separadas por vírgulas; sem caminhos, curingas ou barra final |
| `MAX_UPLOAD_SIZE`, `MAX_STREAM_SIZE`, `MULTIPART_*`, `TRANSFER_TIMEOUT_MS` | Limites de transferência da V4                                                        |
| `FFMPEG_PATH`, `FFPROBE_PATH`                                              | Caminhos opcionais para execução local; imagem já inclui os binários                  |
| `WEB_BIND`, `WEB_PORT`                                                     | Endereço e porta publicados pelo frontend de produção                                 |

Em produção, `WEB_ORIGINS`, `REDIS_URL` e `MINIO_ENDPOINT` devem ser explícitos; não são assumidos endereços locais. `.env` e `.env.*` reais ficam fora do Git e do contexto de build. Os arquivos `*.example` contêm somente placeholders.

No React, `VITE_API_URL` é **pública e incorporada durante o build**, não lida no runtime. A imagem usa `/api`; mudar apenas o ambiente de um container já construído não altera o JavaScript. Para hospedar o frontend separadamente, forneça a URL pública da API no build e ajuste `WEB_ORIGINS`. Nunca use `VITE_*` para segredos. Referência: [Vite — variáveis e modos](https://vite.dev/guide/env-and-mode).

### Saúde e encerramento

`GET /health` é liveness: retorna `{ "status": "ok" }` após inicialização. Não monitora continuamente PostgreSQL, Redis ou MinIO. Nginx possui `/healthz`. O startup da API conecta ao PostgreSQL e verifica o bucket MinIO.

A API recebe SIGTERM e desconecta o Prisma. O worker para o despacho, aguarda a operação em andamento, fecha BullMQ e desconecta o banco. O Compose concede 70 minutos ao worker para terminar um job; jobs excepcionalmente longos podem exceder isso e depender da recuperação já existente na V4. Não aumente réplicas do worker sem revisar o desenho de recuperação. Use encerramento planejado após a fila ficar ociosa quando possível.

```sh
docker compose --env-file .env.production -f compose.prod.yaml logs -f api worker
docker compose --env-file .env.production -f compose.prod.yaml down
```

Os dados externos não são apagados por esse `down`. Faça backups e planeje migrações no serviço de banco antes de atualizar uma instalação existente.

## Validação local e CI

```sh
npm run typecheck
npm run typecheck --prefix apps/web
npm run lint
npm test
npm run test:client
npm run web:test
npm run build
npm run web:build
```

Testes de integração completos e smoke do frontend/proxy:

```sh
docker compose -f compose.test.yaml build
docker compose -f compose.test.yaml run --rm tests
docker compose -f compose.test.yaml down --volumes --remove-orphans
```

Esses comandos usam serviços descartáveis, sem volumes da V4, sem portas públicas e sem ler credenciais da aplicação. O runner cobre as integrações V1–V4, incluindo transcodificação real. O smoke verifica rotas SPA, assets, upload/download através de Nginx e headers `206`/`416`. Os testes não substituem uma verificação manual de codecs e reprodução no navegador.

Para integração fora do Docker, copie `.env.test.example` para `.env.test`, prepare serviços de teste dedicados e um worker apontando para eles, aplique migrações nesse banco e execute `npm run test:integration`. O runner exige `NODE_ENV=test` e `INTEGRATION_TESTS=1`; a autorização não torna seguro reutilizar recursos reais. Não utiliza o `.env` da aplicação automaticamente.

O workflow roda uma vez por evento de PR para `main` e cancela execuções anteriores do mesmo PR. O job `checks` usa cache npm e valida tipos, ESLint, testes unitários/cliente e builds. O job `integration` constrói as imagens e executa a mesma pilha isolada. Todas as etapas obrigatórias propagam falhas. Não usa secrets de produção, não publica imagens e não faz deploy. Configure os checks como obrigatórios na proteção de `main` no GitHub.

O primeiro build do MinIO compila a versão fixada pela V4 e pode demorar. O diretório precisa ser publicado em um repositório GitHub para que o workflow seja executado; criar o YAML localmente não cria o repositório nem suas regras de branch.
