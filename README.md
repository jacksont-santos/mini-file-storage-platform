# Mini S3 — V5

A V5 prepara a execução da V4 para desenvolvimento e produção com imagens multi-stage, frontend servido por Nginx, serviços de dados externos em produção, lint e CI para PRs em `main`. HLS, FFmpeg, multipart e HTTP Range continuam com os contratos da V4. Consulte também os [resultados e limites da validação](docs/V5-VALIDATION.md).

**Comece pelo [guia de execução e implantação da V5](docs/V5-DEPLOYMENT.md)**: configuração, comandos Docker, testes isolados, encerramento e GitHub Actions. As seções abaixo preservam a documentação funcional e o histórico V1–V4. Para integração, use `compose.test.yaml` ou `.env.test` com `NODE_ENV=test` e `INTEGRATION_TESTS=1`; não use o banco de produção.

Plataforma de armazenamento de objetos para estudo e portfólio, com buckets lógicos, envio de arquivos, consultas de metadados, transferências por streaming, HTTP Range, uploads multipart retomáveis e processamento de vídeos em HLS.

O PostgreSQL armazena os metadados, e o MinIO armazena os arquivos. A interface React oferece uma biblioteca de vídeos e um laboratório de streaming. Os comandos, identificadores da API e nomes dos controles da interface são preservados neste README.

## Evolução

- **V1:** buckets, metadados, upload por formulário e download.
- **V2:** streaming, HTTP Range, multipart retomável e cliente web de arquivos.
- **V3:** biblioteca de vídeos em React e Streaming Lab com diagnósticos.
- **V4:** processamento assíncrono com FFmpeg, HLS sob demanda e qualidade adaptativa.

Os contratos de armazenamento, multipart, download do original e Range das versões anteriores continuam disponíveis.

## Tecnologias e requisitos

- Node.js 20.15 ou superior e TypeScript em modo estrito.
- NestJS 11, Express, Swagger/OpenAPI, class-validator e Zod.
- Prisma 6.19.3 e PostgreSQL 17.
- MinIO JavaScript SDK 8 e uma versão fixa do código-fonte do MinIO Community.
- React, Vite e Tailwind no frontend.
- Redis, BullMQ, FFmpeg e ffprobe para processamento de vídeos.
- Docker Desktop/Engine com Compose e contêineres Linux.
- Jest, Supertest e ts-jest para testes da API.

O Prisma 6 mantém a compatibilidade com Node.js 20.15. O lockfile registra as versões exatas; não é necessário instalar a CLI do Nest globalmente.

O Compose compila o MinIO a partir da versão oficial [`RELEASE.2025-10-15T17-29-55Z`](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z). O primeiro build baixa dependências de Go e pode levar alguns minutos. Consulte o [repositório do MinIO](https://github.com/minio/minio) para o código e a licença AGPL-3.0.

## Como executar

Na raiz do projeto:

```sh
npm ci
```

Copie `.env.example` para `.env` com `Copy-Item .env.example .env` no PowerShell ou `cp .env.example .env` em um shell Unix. Configure as credenciais locais do PostgreSQL e do MinIO e ajuste `DATABASE_URL`. Caracteres especiais na senha do banco precisam de codificação de URL. Preserve um `.env` já configurado; esse arquivo é ignorado pelo Git e não deve ser versionado.

```sh
docker compose up -d postgres minio redis
npm run prisma:generate
npm run prisma:migrate
docker compose up -d --build worker
npm run start:dev
```

Aguarde os serviços estarem disponíveis antes de aplicar as migrações e iniciar a API. As migrações preservam os objetos existentes; a V4 acrescenta uma tabela e um enum.

Em outro terminal, também na raiz:

```sh
npm ci --prefix apps/web
npm run web:dev
```

| Serviço              | Endereço                                               |
| -------------------- | ------------------------------------------------------ |
| Biblioteca de vídeos | [Abrir biblioteca](http://127.0.0.1:5173/videos)       |
| Cliente de arquivos  | [Abrir cliente](http://127.0.0.1:3000/client/)         |
| API e Swagger        | [Abrir documentação](http://127.0.0.1:3000/docs)       |
| OpenAPI JSON         | [Abrir especificação](http://127.0.0.1:3000/docs-json) |
| Console do MinIO     | [Abrir console](http://127.0.0.1:9001)                 |
| Endpoint S3 do MinIO | [Acessar endpoint](http://127.0.0.1:9000)              |

O console usa as credenciais do `.env`. A raiz da API redireciona para `/client/`.

### Outras opções de execução

Para executar a API em contêiner, pare a API local e rode:

```sh
docker compose --profile full up -d --build api
```

O frontend pode continuar no Vite. Não execute duas instâncias da API na porta 3000.

O worker é independente e sua imagem inclui FFmpeg e ffprobe. Para executá-lo localmente, pare o worker do Docker, instale esses binários, configure `REDIS_URL` (padrão `redis://127.0.0.1:16379`) e use `npm run worker:dev`. `FFMPEG_PATH` e `FFPROBE_PATH` permitem selecionar binários locais. Execute apenas um worker neste laboratório. Acompanhe os eventos com `docker compose logs -f worker`.

Para compilar e executar a API:

```sh
npm run build
npm start
```

O frontend usa `npm run web:build`; a prévia do build usa `npm run preview --prefix apps/web`.

Pare a API com `Ctrl+C` e a infraestrutura com `docker compose down`. Os volumes nomeados preservam os dados. **`docker compose down -v` apaga todos os dados locais do banco e do armazenamento**; use somente para reiniciar o laboratório do zero.

## Configuração do ambiente

A configuração é validada na inicialização. Os erros indicam variáveis inválidas sem revelar seus valores. O código não define credenciais padrão.

| Variável            | Descrição                                         | Padrão ou requisito                      |
| ------------------- | ------------------------------------------------- | ---------------------------------------- |
| `DATABASE_URL`      | URL PostgreSQL do Prisma                          | Obrigatória                              |
| `POSTGRES_USER`     | Usuário do banco no Compose                       | Obrigatória no Compose                   |
| `POSTGRES_PASSWORD` | Senha do banco no Compose                         | Obrigatória no Compose                   |
| `POSTGRES_DB`       | Nome do banco no Compose                          | Obrigatória no Compose                   |
| `POSTGRES_PORT`     | Porta no host; deve corresponder à `DATABASE_URL` | `15432`                                  |
| `PORT`              | Porta da API                                      | `3000`                                   |
| `MINIO_ENDPOINT`    | Host do armazenamento, sem protocolo              | `127.0.0.1`                              |
| `MINIO_PORT`        | Porta da API S3                                   | `9000`                                   |
| `MINIO_ACCESS_KEY`  | Usuário de acesso/root do MinIO local             | Obrigatória, mínimo de 3 caracteres      |
| `MINIO_SECRET_KEY`  | Senha de acesso/root do MinIO                     | Obrigatória, mínimo de 8 caracteres      |
| `MINIO_USE_SSL`     | Uso de TLS                                        | `false`; aceita apenas `true` ou `false` |
| `MINIO_BUCKET`      | Bucket físico                                     | `mini-s3-objects`                        |
| `MAX_UPLOAD_SIZE`   | Limite do upload por formulário, em bytes         | `10485760` (10 MiB), máximo de 100 MiB   |

O frontend usa `http://127.0.0.1:3000` por padrão. Para alterar, copie `apps/web/.env.example` para `apps/web/.env`, ajuste `VITE_API_URL` e reinicie o Vite ou gere novo build. A variável `WEB_ORIGINS` da API define as origens permitidas, separadas por vírgula; o padrão é `http://127.0.0.1:5173,http://localhost:5173`. O Vite exige a porta 5173 e informa conflitos em vez de escolher outra fora da lista permitida.

O CORS permite os cabeçalhos Range, Content-Type e checksum nas requisições e expõe Accept-Ranges, Content-Range, Content-Length e Content-Type nas respostas.

As portas de infraestrutura 15432, 9000 e 9001 e a API usam loopback. Reinicie após alterar limites. Mudar credenciais de inicialização do PostgreSQL não altera usuários existentes em volumes persistidos.

## Arquitetura

```mermaid
flowchart LR
    Client[Cliente] --> API[API de armazenamento NestJS]
    API --> PostgreSQL[(PostgreSQL)]
    API --> StorageProvider
    StorageProvider --> MinIO[(MinIO)]
    PostgreSQL --> Metadata[Metadados dos objetos]
    MinIO --> Binary[Conteúdo binário]
```

O PostgreSQL guarda **somente metadados**. O MinIO guarda **os bytes dos arquivos**. Essa separação permite trocar o provedor sem reescrever os serviços de negócio. Arquivos, conteúdo binário e base64 não são armazenados no banco.

Os buckets lógicos ficam no PostgreSQL. Os arquivos usam um único bucket físico no MinIO, definido por `MINIO_BUCKET`. Cada objeto recebe uma `storageKey` no formato `<bucket UUID>/<object UUID>`. A chave visível ao usuário, como `users/123/avatar.jpg`, é independente desse identificador. Barras são caracteres da chave, não diretórios. Uma chave omitida assume o UUID do objeto.

O SHA-256 é salvo como 64 caracteres hexadecimais minúsculos e não provoca deduplicação.

Os serviços dependem de `StorageProvider`, definido em `src/storage/storage.provider.ts`: `upload(Buffer)` mantém a V1; `uploadStream(Readable)` atende arquivos grandes; download e Range retornam `Readable`; `stat` retorna tamanho; as operações multipart encapsulam o provedor nativo.

O `MinioStorageProvider` cria o bucket físico na inicialização, se necessário, e usa `putObject`, `getObject` e a remoção idempotente `removeObject`. A inicialização falha se PostgreSQL ou MinIO estiverem indisponíveis.

### Estrutura

```text
src/
  buckets/       Controladores, DTOs e regras de buckets
  objects/       Upload, consultas, download, exclusão e multipart
  videos/        Processamento de vídeo e perfis de qualidade
  storage/       Contrato StorageProvider e implementação MinIO
  prisma/        Ciclo de vida da conexão Prisma
  config/        Validação centralizada do ambiente
  common/        Erros, DTOs e configuração do Swagger
  app.module.ts
  main.ts
  worker.ts
apps/web/        Interface React e Streaming Lab
client/          Cliente de arquivos em HTML, CSS e JavaScript
prisma/
  schema.prisma
  migrations/    Migrações versionadas
docker/minio/    Build do MinIO a partir do código-fonte
scripts/         Demonstrações e validações
test/            Testes unitários, HTTP e de integração
docs/            Registros de validação
```

### Modelo de dados e migrações

Os modelos completos estão em [`prisma/schema.prisma`](prisma/schema.prisma).

| Modelo                | Campos e restrições principais                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `Bucket`              | UUID `id`, `name` único, `createdAt` e `updatedAt`                                                                                |
| `StorageObject`       | UUID `id`, UUID `bucketId`, `key`, `originalName`, `contentType`, `size` em bytes, `storageKey` única, `checksum` SHA-256 e datas |
| `MultipartUpload`     | Estado, ID no provedor, chave física imutável, metadados, quantidade esperada de partes e checksum completo opcional              |
| `MultipartUploadPart` | Chave composta `(uploadId, partNumber)`, tamanho BIGINT, ETag e SHA-256                                                           |

Um bucket possui vários objetos. `(bucketId, key)` é único. A chave estrangeira usa `ON DELETE RESTRICT`, impedindo atomicamente a exclusão de buckets com objetos, inclusive durante uploads concorrentes. Uma restrição impede tamanhos negativos. Listagens ordenam por `createdAt` e depois `id`; itens e contagem usam a mesma transação repeatable read.

A migração `20260923000100_v2` amplia `StorageObject.size` para BIGINT sem remover dados. Os tamanhos na API continuam como números JSON, exatos até o limite configurável de 5 TiB. A V1 usava INTEGER, limitado a 2.147.483.647 bytes, e upload completo em Buffer; a V2 acrescentou streaming sem remover o POST legado.

Aplique migrações com `npm run prisma:migrate`. Para alterar o schema em desenvolvimento, use `npm run prisma:dev -- --name NAME`, versione a migração e regenere o cliente. A instalação normal não exige `db push` nem reset do banco. No Windows, pare o processo Node antes de regenerar o Prisma caso sua DLL esteja bloqueada.

## V4: processamento de vídeos em HLS

```text
Upload → StorageProvider (original) + PostgreSQL (PENDING, gravação atômica)
                                            ↓ outbox a cada 3 segundos
                                       Redis / BullMQ
                                            ↓
                                 Worker Node independente
                                 ffprobe → FFmpeg → HLS local
                                            ↓ streams
                                 StorageProvider (arquivos HLS)
                                            ↓ COMPLETED
                                 Endpoints HLS → Player React
                                     HLS nativo / hls.js ABR
```

Envie um MP4 pela biblioteca e abra o **Streaming Lab**. O estado é consultado a cada dois segundos. Após o processamento, o vídeo usa HLS se esse modo estiver selecionado. **Original / HTTP Range** permite comparar com a reprodução da V3. Vídeos antigos oferecem **Generate HLS for this video**.

### Conceitos e perfis

- **Transcodificação:** decodifica o original e gera um vídeo com codec, resolução e taxa de bits definidos. O FFmpeg executa esse trabalho fora das requisições HTTP.
- **Variante de qualidade (rendition):** versão codificada do vídeo. Os perfis em `src/videos/profiles.ts` usam H.264 em 360p/800 kbps, 480p/1400 kbps e 720p/2800 kbps, com AAC estéreo opcional de 128 kbps. O teto de taxa de bits e o buffer são explícitos.
- **HLS:** distribui vídeos por playlists HTTP e pequenos arquivos. O projeto usa segmentos VOD MPEG-TS (`video/mp2t`) de aproximadamente quatro segundos. Quadros-chave alinhados e GOPs fechados permitem trocar a qualidade.
- **Playlist:** documento `application/vnd.apple.mpegurl` que lista segmentos. A principal aponta para playlists relativas das qualidades e informa banda e resolução. Cada playlist VOD termina em `EXT-X-ENDLIST`.
- **Segmentos:** trechos decodificáveis de forma independente, solicitados progressivamente. O worker não carrega todo o original na memória.
- **Taxa de bits adaptativa (ABR):** escolhe a qualidade conforme banda e buffer. `Auto` delega ao hls.js; opções manuais fixam um nível. Em localhost, o player pode permanecer em 720p. Limite a rede nas ferramentas do navegador e use um vídeo longo para observar adaptação.

Os perfis não ultrapassam a altura original e preservam a proporção com dimensões pares. Fontes abaixo de 360p recebem uma variante `source`. Rotação e vídeos sem áudio são suportados. Os metadados incluem duração, dimensões de exibição, codecs e taxa de bits da fonte, quando disponível.

O laboratório mostra resolução/taxa de bits atuais, níveis disponíveis, trocas de qualidade com horário, segmentos carregados e erros HLS. O HLS nativo tem preferência quando suportado, mas suas APIs não expõem níveis manuais de ABR nem eventos de troca: esses controles ficam desativados com uma explicação.

Selecione **HLS engine → hls.js · quality controls and ABR diagnostics** para habilitar seleção manual e telemetria, inclusive em navegadores com HLS nativo, desde que suportem Media Source Extensions. Diagnósticos de buffer e mídia HTML funcionam nos dois modos. O monitor Range do servidor se aplica ao original.

### API e falhas

| Endpoint                                       | Finalidade                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /objects/:id/video-processing`            | Estado, tentativas, metadados, qualidades, datas, erro e URL principal            |
| `POST /objects/:id/video-processing`           | Agenda vídeo anterior à V4 de forma idempotente, sem reiniciar trabalho existente |
| `GET /videos/:id/hls/master.m3u8`              | Playlist principal concluída                                                      |
| `GET /videos/:id/hls/:quality/playlist.m3u8`   | Playlist de uma qualidade                                                         |
| `GET /videos/:id/hls/:quality/segment00000.ts` | Segmento de mídia                                                                 |

Uploads por formulário, stream direto e conclusão multipart criam atomicamente trabalho `PENDING` para metadados `video/*`. Redis indisponível não desfaz nem perde uploads aceitos: o worker despacha o registro persistido após a recuperação. IDs dos trabalhos correspondem aos objetos, evitando duplicações.

O BullMQ faz três tentativas no total, com intervalos de 5 e 10 segundos. Entre tentativas, o estado volta a `PENDING` com o último erro; a falha definitiva vira `FAILED`. O despachante reconcilia trabalhos paralisados que esgotaram tentativas para evitar `PROCESSING` permanente. Um worker indisponível precisa ser reiniciado.

Os arquivos ficam em `videos/<objectId>/<quality>/...`, por meio do `StorageProvider`. Somente inventários concluídos são servidos, com caminhos validados. O inventário é salvo antes do envio para permitir limpeza após falhas parciais. Diretórios temporários são removidos em `finally`; novas tentativas limpam resíduos de interrupções. Comandos de mídia têm limite de uma hora por qualidade; ffprobe, um minuto.

Falhas não apagam o original. Excluir vídeo ativo retorna `409` até o processamento atingir estado terminal. A exclusão terminal também remove HLS e pode ser repetida com segurança. Após falha, enviar o original sob outra chave cria novo trabalho.

### Demonstração e validação

```sh
npm run typecheck
npm test
npm run web:test
npm run web:build
npm run test:client
# PostgreSQL, MinIO, Redis e worker independente devem estar em execução:
npm run test:integration
```

`test/v4.integration.ts` usa MP4 sintéticos, sem mídia de terceiros, para testar fila real, três qualidades, vídeo sem áudio, ausência de ampliação, MIME/CORS HLS, Range original, limpeza e novas tentativas após entrada inválida. Consulte [a validação da V4](docs/V4-VALIDATION.md) para resultados e regeneração dos arquivos de teste.

Com API e worker ativos, execute `node scripts/v4-demo.cjs`. Ele cria ou reutiliza um vídeo sintético de seis segundos em `v4-lab-demo`, aguarda o processamento, exibe as URLs do laboratório e da playlist principal e as salva em `.validation/v4-demo.json`. Use vídeos mais longos para explorar limitações de rede.

Referências: [HLS no FFmpeg](https://ffmpeg.org/ffmpeg-formats.html#hls), [novas tentativas no BullMQ](https://docs.bullmq.io/guide/retrying-failing-jobs), [trabalhos paralisados no BullMQ](https://docs.bullmq.io/guide/workers/stalled-jobs) e [API do hls.js](https://hlsjs.video-dev.org/api-docs/hls.js.hls).

## V3: biblioteca de vídeos e Streaming Lab

A aplicação React em `apps/web/` usa TypeScript estrito, Vite e Tailwind. A API Nest permanece independente em `src/`. A V3 não exige migração própria; o cliente de arquivos da V2 continua disponível.

### Enviar e explorar

1. Selecione um bucket ou crie um com **New bucket**.
2. Escolha um vídeo compatível com o navegador, como MP4/H.264 ou WebM, e uma chave única. Clique em **Upload video** e mantenha a página aberta até **Completed**.
3. Arquivos de até 16 MiB usam PUT direto. Maiores usam multipart com até três partes paralelas, tamanho-alvo de 8 MiB ajustado aos limites públicos. XHR informa bytes enviados; 100% enviado ainda não significa conclusão. **Completing** permanece durante a montagem e a verificação do checksum.
4. Clique em **Watch** ou no link do upload concluído para abrir o laboratório.
5. Inicie a reprodução e acompanhe **Player Diagnostics**, **Buffer Timeline**, **Network Monitor** e **Player Events**.
6. Avance para fora do buffer pela linha do tempo nativa e observe `seeking`, `waiting`, `seeked`, a nova região e respostas `206`.

A biblioteca filtra `video/*` no banco antes de paginar e contar. A rota `/videos/:bucketId/:encodedObjectKey` codifica a chave inteira em um segmento e decodifica uma vez, preservando barras, Unicode, `#`, `%`, `?` e espaços. A API resolve a chave exata para o ID antes de atribuir a URL de download ao `<video>`.

O buffer depende do navegador. Um vídeo pequeno local pode já estar completo, e avançar pode não gerar requisição. Para observar novos intervalos, use vídeo maior, desative cache, limite a rede e avance além do buffer. Metadados MP4 no fim podem gerar uma requisição inicial ao trecho final. A aplicação não simula Range nem implementa busca manual de trechos.

Falhas de partes interrompem o agendamento, aguardam requisições em andamento e tentam cancelar a sessão. Se a limpeza falhar, seu ID é exibido para repetição manual. Falhas de conclusão preservam o ID para repetir `POST /multipart-uploads/:id/complete` de forma idempotente.

A V3 não oferece retomada persistente: use o cliente V2 para esse fluxo. Não feche a aba durante transferências; uma sessão interrompida pode exigir cancelamento pela API.

### Observabilidade

- `GET /buckets/:bucketId/objects?mediaType=video&page=1&limit=10`: metadados dos vídeos.
- `GET /buckets/:bucketId/objects/by-key?key=...`: consulta pela chave exata.
- `GET /diagnostics/stream-requests`: observações mais recentes primeiro, com filtros opcionais `bucket` (UUID), `objectId` (UUID), `session` e `limit` (1–500).

Cada player usa `diagnosticSession` único na URL `GET /buckets/:bucketId/objects/:objectId/download`. O monitor consulta a cada segundo sem substituir requisições de vídeo. O servidor registra horário, bucket, ID/chave quando encontrado, método, Range, status real, Content-Range, Content-Length, duração, bytes escritos e estado. Requisições pendentes/em transmissão aparecem antes de terminar. Conclusão e desconexão são separadas, incluindo `200`, `206`, `416` e erros.

`Content-Length` anuncia o tamanho. `bytesWritten` conta bytes passados à resposta Node, sem confirmar recebimento nem medir exatamente o buffer do navegador. Intervalos podem se sobrepor ou repetir downloads. O total soma registros retidos, não bytes únicos nem um contador permanente.

O histórico fica em memória, com até 500 requisições globais e expiração de 15 minutos, e se perde ao reiniciar. O filtro de sessão separa abas, mas não autoriza acesso. Consultas do monitor não são registradas. Este laboratório local não tem autenticação; não exponha os diagnósticos como serviço público de produção. Eventos do player têm limite separado de 150 entradas. A linha do tempo usa `video.buffered`: uma região vazia indica ausência atual no buffer, não que nunca foi baixada.

### Como a reprodução funciona

```text
<video src="URL direta da API">
    ↓ Requisição HTTP Range
API Mini S3
    ↓ StorageProvider
MinIO
    ↓ 206 Partial Content + Content-Range
Buffer do navegador
    ↓ Decodificação, reprodução e mudança de posição
```

O navegador decide quais bytes precisa. A API valida o intervalo, busca só esse trecho e transmite com backpressure. A interface observa as transferências e `HTMLMediaElement`, sem usar `fetch → blob → URL.createObjectURL`.

- **Download completo:** transfere todo o arquivo, normalmente para salvá-lo.
- **Streaming progressivo com Range:** reproduz um arquivo por trechos; o navegador gerencia contêiner e codecs, sem troca de qualidade.
- **Streaming adaptativo:** usa variantes, manifestos e segmentos, como HLS/DASH. HLS foi acrescentado na V4.

Veja [a validação da V3](docs/V3-VALIDATION.md) para resultados dos testes e do navegador.

## Cliente de arquivos

O [cliente](http://127.0.0.1:3000/client/) usa HTML/CSS/JavaScript de `client/`, servido pelo Nest sem build próprio, CDN externa ou servidor separado. Mantenha essa pasta ao lado de `dist/` ao executar o build. A interface está em português.

Selecione/crie um bucket, escolha ou arraste um arquivo e clique em **Enviar arquivo**. O cliente lê `/client/config`, usa partes de 16 MiB ajustadas aos limites e envia até três em paralelo. Calcula SHA-256 por parte com Web Crypto e envia `X-Checksum-Sha256`. O nome original vira a chave; em conflito, renomeie ou troque de bucket. Arquivos vazios usam PUT direto.

O progresso distingue **bytes enviados**, medidos por XHR com percentual e velocidade média, e **partes confirmadas**, reconhecidas após validação no servidor. 100% enviado não significa conclusão. **Finalizando no servidor** permanece durante composição e hash completo, sem percentual inventado. **Upload concluído** só aparece após sucesso.

**Pausar** cancela requisições sem abortar a sessão. O localStorage guarda ID e plano, sem bytes. Após recarregar, selecione o original e clique em **Retomar upload**. O cliente confere nome/tamanho/modificação e SHA-256 de cada parte confirmada antes de enviar as ausentes. Respostas ambíguas são reconciliadas por GET. Bytes não confirmados podem sumir da barra após pausa, pois não são progresso persistido.

**Cancelar upload** aborta no servidor e limpa o registro local só após confirmação. Há uma sessão pendente por origem: use uma aba. Sem localStorage, é possível continuar na aba atual, mas não retomar após recarregar.

**Baixar** usa o seletor da File System Access API quando disponível. Lê `fetch().body` incrementalmente, aguarda cada escrita em disco e mostra bytes, percentual e velocidade. Fecha a escrita antes do sucesso e aborta gravações parciais em erros/cancelamentos. Não usa `response.blob()` nem acumula o arquivo inteiro. Exige navegador compatível, contexto seguro (localhost serve) e permissão de gravação; políticas de janelas incorporadas podem restringir o seletor.

**Pelo navegador** usa Content-Disposition e é a alternativa automática sem seletor. O gerenciador do navegador acompanha o progresso. O cliente não calcula um SHA-256 completo independente no download; consulte o checksum nos metadados da API.

A execução registrada em 24/09/2026 enviou 40 MiB em três partes, pausou/retomou, concluiu e baixou o arquivo no navegador. O resultado tinha 41.943.040 bytes e SHA-256 `80a3721188e40218b08b26776bc53bdae81e4784fff71d71450a197319cba113`, igual ao original. Naquele registro passaram 91 testes unitários/HTTP, oito testes do cliente, tipos e build. A lógica de escrita em disco foi testada com gravador controlado; o seletor real depende de permissões e não é apresentado como validação automatizada.

## API HTTP de armazenamento

| Método | Caminho                                         | Resposta de sucesso        |
| ------ | ----------------------------------------------- | -------------------------- |
| POST   | `/buckets`                                      | `201`, metadados do bucket |
| GET    | `/buckets`                                      | `200`, lista de buckets    |
| GET    | `/buckets/:bucketId`                            | `200`, metadados do bucket |
| DELETE | `/buckets/:bucketId`                            | `204`, se vazio            |
| POST   | `/buckets/:bucketId/objects`                    | `201`, metadados do objeto |
| GET    | `/buckets/:bucketId/objects`                    | `200`, metadados paginados |
| GET    | `/buckets/:bucketId/objects/:objectId`          | `200`, metadados do objeto |
| GET    | `/buckets/:bucketId/objects/:objectId/download` | `200`, arquivo completo    |
| DELETE | `/buckets/:bucketId/objects/:objectId`          | `204`                      |

Nomes de buckets têm 3–63 letras ASCII minúsculas, dígitos ou hífens e começam/terminam com letra ou dígito. IDs são UUIDs. Propriedades JSON/query desconhecidas são rejeitadas. Consulta, download e exclusão sempre respeitam o bucket informado.

O POST legado exige `multipart/form-data`, um campo `file` e `key` opcional. A chave deve ser não vazia, ter até 1024 bytes UTF-8 e não conter caracteres de controle. Nomes de buckets duplicados e chaves repetidas no mesmo bucket retornam `409`; buckets distintos podem usar a mesma chave. Arquivos vazios são aceitos. O tipo vem da requisição, sem inspeção nem garantia de segurança. Downloads usam `Content-Type`, `Content-Length`, `Content-Disposition` seguro como anexo e `X-Content-Type-Options: nosniff`.

Listagens aceitam `page` (padrão 1, máximo 1.000.000), `limit` (padrão 20, máximo 100) e `prefix` opcional sensível a maiúsculas. Prefixos são literais: `%`, `_` e barra invertida são escapados antes da comparação SQL.

```json
{ "items": [], "total": 0, "page": 1, "limit": 20, "totalPages": 0 }
```

Erros usam um formato comum; a mensagem real abaixo permanece em inglês:

```json
{
  "statusCode": 409,
  "message": "Object key already exists in this bucket",
  "path": "/buckets/UUID/objects",
  "timestamp": "2026-09-22T12:00:00.000Z"
}
```

Validação pode retornar uma lista de mensagens. Códigos incluem `400` (validação), `404` (recurso ausente no escopo), `409` (conflito/bucket não vazio), `413` (tamanho), `415` (formato de upload inválido) e `500` (falha interna). Detalhes internos e rastreamentos de pilha não são expostos.

### Exemplo de uso

Os exemplos usam shell POSIX. No PowerShell, use `curl.exe` e adapte as aspas. O Swagger oferece o mesmo fluxo com seletor de arquivos.

```sh
curl -X POST http://127.0.0.1:3000/buckets \
  -H 'Content-Type: application/json' -d '{"name":"profile-images"}'
# Copie o id retornado para BUCKET_ID.
curl -X POST "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects" \
  -F 'key=users/123/avatar.jpg' -F 'file=@avatar.jpg'
# Copie o id do objeto para OBJECT_ID.
curl "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects?prefix=users/&page=1&limit=20"
curl "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID"
curl "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID/download" -o downloaded.jpg
curl -X DELETE "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID"
curl -X DELETE "http://127.0.0.1:3000/buckets/$BUCKET_ID"
```

## Streaming, checksum e controle de fluxo

```mermaid
flowchart LR
    HTTP[HTTP Readable] --> Hash[Transform SHA-256 e limite de bytes]
    Hash --> SDK[Consumidor MinIO com buffers limitados]
    SDK --> MinIO
    MinIO --> Download[Readable do objeto ou intervalo]
    Download --> Response[Resposta HTTP Writable]
```

O corpo do PUT direto é `Readable`. `HashingStream` atualiza `crypto.createHash('sha256')` por bloco, conta bytes e confere o checksum esperado opcional em `_flush`, sem acumular o arquivo. `pipeline()` coordena erros e backpressure: quando o consumidor fica lento, as leituras anteriores pausam. O SDK usa buffers multipart limitados, inicialmente de 8 MiB, que podem crescer para objetos declarados muito grandes.

O fluxo de transferência e a promessa do armazenamento devem terminar antes de inserir metadados ou remover o objeto por compensação. Erros de stream, tamanho divergente, checksum incorreto, timeout e falhas de armazenamento não criam metadados válidos. Falha no banco provoca remoção do objeto exclusivo e registro em log se a limpeza falhar. Desconexões propagam-se pelo `Readable`; downloads usam `StreamableFile`, e o fechamento da resposta destrói o stream de armazenamento.

Use POST por formulário para arquivos pequenos, PUT direto quando for aceitável repetir o envio inteiro e multipart para retomada, paralelismo ou repetição por parte. Não há tamanho fixo que obrigue multipart: considere rede e custo de repetição.

| Método | Caminho                                                               | Resposta de sucesso                          |
| ------ | --------------------------------------------------------------------- | -------------------------------------------- |
| PUT    | `/buckets/:bucketId/objects?key=...&originalName=...&contentType=...` | `200`, metadados                             |
| POST   | `/buckets/:bucketId/multipart-uploads`                                | `201`, sessão                                |
| PUT    | `/multipart-uploads/:uploadId/parts/:partNumber`                      | `200`, parte confirmada                      |
| GET    | `/multipart-uploads/:uploadId`                                        | `200`, estado e partes confirmadas ordenadas |
| POST   | `/multipart-uploads/:uploadId/complete`                               | `200`, metadados do objeto                   |
| DELETE | `/multipart-uploads/:uploadId`                                        | `204`, sessão cancelada                      |

PUT direto e de partes exigem `Content-Type: application/octet-stream`. O tipo final é informado por `contentType` na query do PUT direto ou nos metadados JSON de início multipart, evitando que Express interprete JSON/texto antes do streaming. `Content-Length` é opcional no PUT direto (chunked aceito) e obrigatório por parte. `X-Checksum-Sha256` é opcional e usa hexadecimal minúsculo. PUT direto aceita vazio; partes devem conter bytes.

```sh
curl -X PUT "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects?key=big.bin&originalName=big.bin" \
  -H 'Content-Type: application/octet-stream' \
  -H "X-Checksum-Sha256: $SHA256" --data-binary @big.bin
```

Chaves são strings lógicas, nunca caminhos locais. O servidor gera nomes temporários; nomes do cliente não selecionam diretórios. IDs e números de partes são validados, e credenciais não são retornadas.

## HTTP Range

Downloads anunciam `Accept-Ranges: bytes`. Sem Range, retornam `200` e o objeto completo. `bytes=start-end` ou `bytes=start-` retorna `206` com `Content-Range`, `Content-Length` do trecho, tipo e disposição segura como anexo. O fim é limitado ao tamanho do arquivo.

Intervalos inválidos, impossíveis, por sufixo ou múltiplos retornam `416` e `Content-Range: bytes */TOTAL`. Range em objeto vazio é impossível. Sufixos, intervalos múltiplos, `If-Range` e validadores de cache não fazem parte do contrato implementado na V2.

O provedor chama `getPartialObject(start, length)` do MinIO, sem baixar o arquivo inteiro para recortá-lo.

```sh
curl -D range-headers.txt -H 'Range: bytes=0-999' \
  "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID/download" -o first-1000.bin
# Para objetos com pelo menos 1000 bytes: 206, Content-Length: 1000,
# Content-Range: bytes 0-999/TOTAL. Compare com os primeiros 1000 bytes do original.
curl -i -H 'Range: bytes=1000-' \
  "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID/download"
curl -i -H 'Range: bytes=999999999999999-' \
  "http://127.0.0.1:3000/buckets/$BUCKET_ID/objects/$OBJECT_ID/download"
# 416; Content-Range: bytes */TOTAL
```

## Multipart: iniciar, retomar, concluir e cancelar

Multipart nativo de armazenamento difere de HTTP `multipart/form-data`. O início exige `key` e `expectedParts` (1 até o máximo configurado). `originalName`, `contentType` e `checksum` completo são opcionais. Na conclusão, as partes devem cobrir exatamente `1..expectedParts`, evitando conjuntos truncados. Partes não finais exigem pelo menos 5 MiB; a última pode ser menor.

```sh
curl -X POST "http://127.0.0.1:3000/buckets/$BUCKET_ID/multipart-uploads" \
  -H 'Content-Type: application/json' \
  -d '{"key":"large.bin","originalName":"large.bin","expectedParts":2}'
# Salve o id como UPLOAD_ID; part-1.bin deve ter pelo menos 5 MiB.
curl -X PUT "http://127.0.0.1:3000/multipart-uploads/$UPLOAD_ID/parts/2" \
  -H 'Content-Type: application/octet-stream' --data-binary @part-2.bin
curl "http://127.0.0.1:3000/multipart-uploads/$UPLOAD_ID"
# Retome enviando apenas números ausentes de parts[].
curl -X PUT "http://127.0.0.1:3000/multipart-uploads/$UPLOAD_ID/parts/1" \
  -H 'Content-Type: application/octet-stream' --data-binary @part-1.bin
curl -X POST "http://127.0.0.1:3000/multipart-uploads/$UPLOAD_ID/complete"
# Ou cancele uma sessão pendente:
curl -X DELETE "http://127.0.0.1:3000/multipart-uploads/$UPLOAD_ID"
```

Cada parte passa por um Transform SHA-256 incremental e arquivo temporário privado, limitado por `MULTIPART_MAX_PART_SIZE`. Um `Readable` então o envia ao MinIO. Essa etapa em disco fornece o hash exigido pelo SigV4 em HTTP antes da transmissão, sem manter a parte inteira em RAM. O espaço temporário é aproximadamente tamanho das partes vezes requisições ativas.

O fluxo normal remove diretórios em `finally`. Interrupções podem deixar `mini-s3-part-*` no temporário do sistema; remova somente resíduos comprovadamente inativos, com a API parada. Essa solução usa disco temporário e não é um proxy zero-copy.

O adaptador encapsula chamadas de baixo nível do MinIO 8.0.7, incluindo `makeRequestStreamAsync`. A versão é fixa; atualizações exigem integração real. Novas tentativas automáticas de streams consumidos são desativadas. Em HTTP, o hash SigV4 verifica bytes transmitidos. O SHA-256 opcional verifica a parte antes do armazenamento; ETag identifica a parte aceita e não é o hash final. Em TLS, o SDK assina `UNSIGNED-PAYLOAD`; TLS protege o transporte e o checksum opcional ainda valida a parte.

### Concorrência e idempotência

As requisições usam bloqueios consultivos transacionais compartilhados por sessão no PostgreSQL e exclusivos por número de parte. Partes distintas rodam em paralelo; envios simultâneos do mesmo número produzem um vencedor e `409` para o outro. Confirmadas são imutáveis e novos envios retornam `409`. Após resposta ambígua, consulte estado e checksum. Partes não confirmadas podem ser reenviadas, sobrescrevendo resíduos nativos com o mesmo número.

Restrições impedem metadados duplicados. Bloqueios funcionam entre processos e são liberados em rollback/desconexão. Cada operação ocupa uma conexão: o pool Prisma limita concorrência. Comece com três partes simultâneas. Esse mecanismo da V2 não depende de worker nem de concessão distribuída de bloqueio.

Conclusão e cancelamento adquirem bloqueio exclusivo da sessão e retornam `409` com partes ativas. A conclusão ordena/valida partes, compõe no MinIO e lê o objeto uma vez para calcular SHA-256 completo. Hashes de partes não podem ser concatenados para obtê-lo. Checksum opcional e tamanho total são verificados antes de gravar atomicamente `StorageObject` e `COMPLETED`. Isso acrescenta uma leitura completa. Repetir a conclusão retorna o mesmo objeto; após sua exclusão, `404`.

Se a composição funcionar, mas o commit falhar ou sua confirmação se perder, nova tentativa detecta o binário exclusivo e recalcula o hash sem repetir a composição nativa. Nenhum objeto válido é exposto antes do commit. Checksum divergente mantém a sessão pendente: cancele e reinicie, pois partes confirmadas não podem ser trocadas. Cancelamento remove partes nativas e binário montado não confirmado, depois grava `ABORTED`. Repetir é idempotente; concluir sessão cancelada retorna `409`.

### Limites e uploads abandonados

| Variável                  | Padrão  | Finalidade                                       |
| ------------------------- | ------- | ------------------------------------------------ |
| `MAX_UPLOAD_SIZE`         | 10 MiB  | Upload legado em memória, máximo de 100 MiB      |
| `MAX_STREAM_SIZE`         | 10 GiB  | Limite por objeto, configurável até 5 TiB        |
| `MULTIPART_MIN_PART_SIZE` | 5 MiB   | Mínimo MinIO para partes não finais              |
| `MULTIPART_MAX_PART_SIZE` | 64 MiB  | Disco temporário por requisição, até 5 GiB       |
| `MULTIPART_MAX_PARTS`     | 10000   | Máximo nativo de partes                          |
| `TRANSFER_TIMEOUT_MS`     | 1800000 | Limite de 30 minutos por transferência/transação |

O total é verificado na conclusão. Partes pendentes ocupam armazenamento até cancelar. O laboratório não tem autenticação nem cotas por usuário. Pool e timeouts limitam concorrência. O HTTP do Node também aplica timeout próprio, de cinco minutos por padrão: escolha partes que terminem nesse intervalo.

Revise sessões pendentes e use DELETE para cada ID confirmado como abandonado:

```sql
SELECT id, "bucketId", "createdAt"
FROM "MultipartUpload"
WHERE status = 'PENDING' AND "createdAt" < now() - interval '1 day';
```

Não apague registros diretamente: isso deixa partes órfãs. Sessões pendentes impedem exclusão do bucket. Após excluir objetos e concluir/cancelar sessões, a exclusão do bucket remove seu histórico terminal atomicamente. Interrupções antes de confirmar metadados iniciais e uploads simples incompletos podem exigir limpeza manual no MinIO. O multipart V2 não tem agendador/outbox/reconciliação automática; a outbox V4 é específica de vídeos.

## Consistência e falhas de armazenamento

O upload valida bucket/chave, gera chave física exclusiva, calcula hash, grava no MinIO e insere metadados. Falha no MinIO impede inserção. Falha no banco provoca tentativa de remover o novo objeto físico. Duplicações concorrentes são detectadas pela restrição única; só o arquivo da operação perdedora é removido. Se compensação falhar, a `storageKey` órfã é registrada para limpeza manual.

A exclusão remove bytes antes dos metadados. Falha no armazenamento preserva metadados. Falha posterior no banco pode deixar referência temporária a bytes ausentes; repetir DELETE conclui, pois MinIO remove de forma idempotente. Exclusões concorrentes bem-sucedidas são toleradas. Nova requisição para objeto desconhecido retorna `404`.

Não existe transação distribuída entre banco e armazenamento. Interrupção entre gravação e inserção pode deixar órfão; perda da confirmação de commit torna a compensação ambígua. Essas limitações do armazenamento básico são distintas da fila/outbox de vídeos da V4.

## Testes e validação

Consulte [V1](docs/VALIDATION.md), [V2](docs/V2-VALIDATION.md), [V3](docs/V3-VALIDATION.md) e [V4](docs/V4-VALIDATION.md) para execuções registradas, cobertura, configuração e limitações, incluindo avisos moderados registrados na cadeia de dependências do SDK MinIO.

Os testes iniciais de serviços/configuração foram escritos e executados em falha antes da implementação; depois vieram contratos HTTP e integração real.

```sh
npm test
npm run test:coverage
npm run typecheck
npm run build
npm run test:client
npm run web:test
npm run web:build
```

Testes unitários e de contrato não exigem banco/MinIO ativos. Simulam `StorageProvider` e cobrem regras, conflitos, ordem de upload, checksums, compensação e falhas, prefixos, isolamento de consultas, downloads, exclusões, configuração, limites, validação, códigos e Swagger. Testes do adaptador simulam o cliente MinIO.

Os oito testes de transferência do cliente cobrem paralelismo, pausa/retomada, confirmações ambíguas, conteúdo divergente, falhas de armazenamento, backpressure em disco, download truncado e cancelamento. Testes HTTP verificam arquivos estáticos, redirecionamento e configuração pública sem credenciais.

Na V5, execute as integrações em uma pilha descartável, com migrações, Redis e worker independente. Ela não lê as credenciais do `.env` da aplicação:

```sh
docker compose -f compose.test.yaml build
docker compose -f compose.test.yaml run --rm tests
docker compose -f compose.test.yaml down --volumes --remove-orphans
```

A suíte usa banco e MinIO reais, inspeciona bytes/metadados, verifica SHA-256 e testa ciclo completo, prefixos literais, isolamento entre buckets, arquivos vazios/grandes demais, duplicações concorrentes e Swagger. A instância dos testes de tamanho usa limite de 1 KiB para reduzir custo. Cada execução cria buckets exclusivos e limpa só seus dados. Infraestrutura indisponível causa falha, sem ignorar testes silenciosamente. Não aponte para produção.

### Arquivos grandes e memória

```sh
npm run build
npm run test:large -- 512
# Opcional, conforme os recursos locais:
npm run test:large -- 1024
npm run test:large -- 2048
```

O script gera binário temporário em blocos de 64 KiB, inicia API separada na porta 3101 (alterável por `VALIDATION_PORT`) e mede RSS a cada 50 ms por IPC. Cliente/gerador ficam em outro processo para não contaminar a medição.

Testa upload direto, download completo, Range de 1000 bytes, multipart fora de ordem, estado/retomada, três partes paralelas, conclusão e download final. Compara SHA-256 completos e informa tempos, RSS inicial/pico e crescimento. Remove apenas seus objetos, bucket, processo e arquivo temporário. Reserve disco para arquivo, cópias e partes; não versione arquivos enormes. Resultados descrevem a máquina, sem garantir capacidade concorrente. RSS inclui runtime/SDK e pode não cair imediatamente.

## Limites de escopo

A V4 inclui HLS, FFmpeg, qualidade adaptativa, filas, Redis e worker independente. A V5 acrescenta preparação para produção, imagens Docker e CI para PRs. DASH, miniaturas, autenticação/RBAC, usuários, URLs pré-assinadas, AWS S3 e deploy automatizado permanecem fora do escopo. A implantação real depende da configuração dos serviços externos descrita no [guia da V5](docs/V5-DEPLOYMENT.md).
