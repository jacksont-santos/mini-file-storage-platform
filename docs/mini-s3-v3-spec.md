# Cloud Storage / Mini S3 — V3

Implemente a **V3 do projeto Cloud Storage / Mini S3**.

As versões anteriores já possuem o backend de armazenamento de objetos e suporte profissional a transferência de arquivos grandes.

## Contexto atual

### V1 — Storage básico

Já existe:

- API desenvolvida com NestJS + TypeScript;
- PostgreSQL + Prisma para metadados;
- MinIO para armazenamento dos objetos;
- criação e remoção de buckets;
- upload de objetos;
- download de objetos;
- exclusão de objetos;
- listagem de objetos;
- filtros por prefixo;
- paginação;
- cálculo de SHA-256;
- abstração `StorageProvider`;
- Swagger/OpenAPI;
- testes.

### V2 — Streaming e arquivos grandes

Já existe:

- upload utilizando streams;
- download utilizando streams;
- controle de backpressure;
- cálculo incremental de checksum;
- suporte a HTTP Range Requests;
- respostas `200`, `206` e `416`;
- suporte a `Content-Range`;
- suporte a `Accept-Ranges`;
- Multipart Upload;
- upload de partes;
- upload paralelo;
- retomada de uploads;
- finalização de Multipart Upload;
- cancelamento de Multipart Upload;
- persistência das sessões e partes;
- testes relacionados ao fluxo de streaming.

Não reimplemente essas funcionalidades.

---

# Objetivo da V3

Criar um **cliente web em React para consumo e análise de vídeos armazenados no Mini S3**.

A V3 deve demonstrar, de maneira visual, como um navegador reproduz vídeos utilizando **HTTP Range Requests**, permitindo observar:

- carregamento progressivo;
- seeking;
- buffering;
- ranges solicitados;
- quantidade de dados transferidos;
- comportamento da rede durante a reprodução.

O frontend não deve ser apenas uma interface bonita para assistir vídeos.

Ele deve funcionar também como um pequeno **Streaming Lab**, permitindo visualizar o comportamento do streaming implementado na V2.

---

# Stack

Criar uma aplicação frontend separada utilizando:

- React;
- TypeScript;
- Vite;
- Tailwind CSS;
- Axios ou `fetch`;
- HTML5 `<video>` API.

Manter TypeScript em modo strict.

Estrutura esperada:

```text
apps/
  api/
  web/
```

ou estrutura equivalente caso o projeto atual utilize outra organização.

O backend existente deve continuar independente do frontend.

---

# 1. Listagem de vídeos

Criar uma página:

```text
/videos
```

Ela deve listar objetos de vídeo armazenados no Mini S3.

Exibir pelo menos:

- nome;
- object key;
- tamanho;
- MIME type;
- data de criação.

Mostrar apenas objetos com MIME type relacionado a vídeo.

Exemplos:

```text
video/mp4
video/webm
```

Cada item deve possuir uma ação:

```text
Watch
```

que abre:

```text
/videos/:bucket/:objectKey
```

A object key deve ser corretamente codificada na URL.

---

# 2. Video Player

Criar um componente:

```text
VideoPlayer
```

utilizando o elemento nativo:

```html
<video controls />
```

O vídeo deve ser carregado diretamente pelo endpoint de download/streaming criado na V2.

Exemplo conceitual:

```text
GET /buckets/:bucket/objects/:key/content
```

Não baixar o vídeo inteiro antes da reprodução.

Não utilizar:

```text
fetch → blob → URL.createObjectURL
```

para reprodução normal.

O `<video>` deve apontar diretamente para a URL do backend.

Isso é importante para permitir que o navegador faça automaticamente requisições HTTP Range.

---

# 3. Seeking

O player deve permitir que o usuário avance para qualquer posição do vídeo utilizando a timeline nativa.

Exemplo:

```text
00:10 → 05:30
```

O navegador deverá solicitar automaticamente outro trecho do arquivo utilizando:

```http
Range: bytes=...
```

O backend deve responder utilizando o suporte a Range Requests implementado na V2.

Não implementar seeking manualmente no frontend.

O objetivo é observar o comportamento nativo do navegador.

---

# 4. Player diagnostics

Criar um painel chamado:

```text
Player Diagnostics
```

Exibir em tempo real:

```text
Current Time
Duration
Buffered Ahead
Buffered Ranges
Ready State
Network State
Playback Rate
Paused
Seeking
```

Utilizar APIs nativas do HTMLMediaElement.

Exemplo:

```ts
video.currentTime
video.duration
video.buffered
video.readyState
video.networkState
video.playbackRate
video.paused
video.seeking
```

Atualizar essas informações durante a reprodução.

---

# 5. Buffer visualization

Criar uma visualização gráfica simples da timeline.

Exemplo conceitual:

```text
0s                                             600s
|------------------------------------------------|
         ███████
                    ██████████
                                      ████
```

Cada bloco representa um range disponível em:

```ts
video.buffered
```

Mostrar também a posição atual do player.

A visualização deve permitir compreender:

```text
played position
buffered ranges
not downloaded
```

Não é necessário criar um player customizado.

A timeline é apenas uma ferramenta de diagnóstico.

---

# 6. Network Monitor

Criar um painel:

```text
Network Monitor
```

O objetivo é visualizar as requisições relacionadas ao streaming do vídeo.

Exibir informações como:

```text
timestamp
HTTP method
status
Range requested
Content-Range
Content-Length
duration
```

Exemplo:

```text
GET

Range:
bytes=1048576-

Response:

206 Partial Content

Content-Range:
bytes 1048576-2097151/52428800

Content-Length:
1048576
```

---

# 7. Observabilidade das Range Requests

Como as requisições do elemento `<video>` são controladas diretamente pelo navegador, não tente substituir o comportamento nativo utilizando Axios ou fetch.

Implemente no backend um mecanismo simples de observabilidade para registrar Range Requests.

Cada requisição de streaming deve poder gerar informações como:

```ts
{
  timestamp: string;
  bucket: string;
  objectKey: string;
  range?: string;
  statusCode: number;
  contentRange?: string;
  contentLength?: number;
  durationMs: number;
}
```

Esses dados poderão ser enviados ao frontend por um endpoint de diagnóstico.

Exemplo:

```text
GET /diagnostics/stream-requests
```

Pode ser utilizada uma solução simples em memória para esta versão.

Não é necessário persistir esses logs no PostgreSQL.

---

# 8. Streaming Lab

Criar uma página ou seção:

```text
Streaming Lab
```

Ela deve reunir:

```text
Video Player
Player Diagnostics
Buffer Visualization
Network Monitor
```

Layout conceitual:

```text
------------------------------------------------

              VIDEO PLAYER

------------------------------------------------

Player Diagnostics

Current Time:      24.3s
Duration:          600s
Buffered Ahead:    18.4s
Ready State:       HAVE_ENOUGH_DATA
Network State:     NETWORK_IDLE

------------------------------------------------

Buffer Timeline

[██████████------██████-----------------------]

------------------------------------------------

Network Requests

GET 206 bytes=0-1048575
GET 206 bytes=1048576-2097151
GET 206 bytes=15728640-16777215

------------------------------------------------
```

Ao realizar seeking no vídeo, deve ser possível observar uma nova Range Request no painel.

---

# 9. Ready State

Converter os valores numéricos de:

```ts
video.readyState
```

para nomes legíveis:

```text
HAVE_NOTHING
HAVE_METADATA
HAVE_CURRENT_DATA
HAVE_FUTURE_DATA
HAVE_ENOUGH_DATA
```

Fazer o mesmo para:

```ts
video.networkState
```

mostrando:

```text
NETWORK_EMPTY
NETWORK_IDLE
NETWORK_LOADING
NETWORK_NO_SOURCE
```

---

# 10. Eventos do player

Registrar eventos importantes do `<video>`.

Exemplos:

```text
loadstart
loadedmetadata
loadeddata
canplay
canplaythrough
play
pause
waiting
stalled
seeking
seeked
progress
ended
error
```

Criar um pequeno painel:

```text
Player Events
```

Exemplo:

```text
13:20:10 loadedmetadata
13:20:11 canplay
13:20:15 play
13:20:42 seeking
13:20:42 waiting
13:20:43 seeked
13:20:43 playing
```

Limitar a quantidade de eventos mantidos na tela para evitar crescimento indefinido.

---

# 11. Upload de vídeo

Adicionar uma interface simples para upload de vídeos.

O upload deve utilizar a infraestrutura criada anteriormente.

Para arquivos pequenos, pode utilizar o upload convencional.

Para arquivos grandes, utilizar o Multipart Upload implementado na V2.

Mostrar:

```text
file name
file size
upload progress
uploaded bytes
percentage
status
```

Estados possíveis:

```text
Preparing
Uploading
Completing
Completed
Failed
```

Não implementar novas regras complexas de upload nesta versão.

O objetivo principal continua sendo streaming e reprodução.

---

# 12. Tratamento de erros

Tratar pelo menos:

```text
video não encontrado
bucket não encontrado
formato não suportado
erro de rede
erro durante upload
erro durante multipart upload
erro de reprodução
```

O player não deve quebrar a aplicação em caso de erro.

---

# 13. CORS

Configurar corretamente o backend para permitir que o frontend acesse os endpoints necessários.

Garantir especialmente que headers relacionados a Range Requests possam ser utilizados/observados.

Quando necessário, expor:

```text
Accept-Ranges
Content-Range
Content-Length
Content-Type
```

através de:

```http
Access-Control-Expose-Headers
```

---

# 14. Testes

Adicionar testes para as partes relevantes da V3.

Backend:

- criação do registro de diagnóstico;
- captura do header `Range`;
- status registrado corretamente;
- Content-Range registrado corretamente;
- endpoint de diagnóstico.

Frontend:

testar pelo menos funções utilitárias relacionadas a:

- cálculo de buffered ranges;
- cálculo de buffered ahead;
- conversão de readyState;
- conversão de networkState;
- formatação de bytes;
- formatação de duração.

Não é necessário criar testes E2E complexos nesta versão.

---

# 15. README

Atualizar a documentação explicando:

```text
como executar backend
como executar frontend
como fazer upload de um vídeo
como abrir o Streaming Lab
como testar seeking
como observar Range Requests
```

Adicionar uma seção:

```text
How browser video streaming works
```

Explicar brevemente:

```text
<video>
    ↓
HTTP Range Request
    ↓
Mini S3 API
    ↓
StorageProvider
    ↓
MinIO
    ↓
206 Partial Content
    ↓
Browser Buffer
```

Explicar também a diferença entre:

```text
download completo
streaming HTTP com Range Requests
streaming adaptativo
```

Deixar claro que o projeto nesta versão utiliza **HTTP progressive streaming com Range Requests**.

---

# Fora do escopo da V3

Não implementar nesta versão:

- FFmpeg;
- transcoding;
- geração de thumbnails via FFmpeg;
- HLS;
- DASH;
- `.m3u8`;
- segmentos `.ts`;
- múltiplas resoluções;
- adaptive bitrate;
- escolha automática de qualidade;
- CDN;
- DRM;
- presigned URLs;
- autenticação/autorização complexa;
- integração com AWS S3;
- Kubernetes.

Essas funcionalidades não fazem parte da V3.

---

# Resultado esperado

Ao finalizar a V3, deve ser possível executar o seguinte fluxo:

```text
1. Abrir o frontend

2. Fazer upload de um vídeo

3. Abrir a lista de vídeos

4. Selecionar um vídeo

5. Iniciar reprodução

6. Observar o buffer sendo preenchido

7. Observar as Range Requests

8. Avançar para uma posição distante do vídeo

9. Ver uma nova Range Request

10. Ver o novo trecho aparecer no buffer

11. Acompanhar eventos e estados internos do player
```

A V3 deve transformar o projeto em uma demonstração prática de como **streaming HTTP de vídeo funciona por baixo dos panos**.

---

# Critério de conclusão

A V3 estará concluída quando:

- o frontend React estiver funcionando;
- vídeos puderem ser listados;
- vídeos puderem ser reproduzidos diretamente pelo backend;
- seeking funcionar através de HTTP Range Requests;
- buffered ranges forem visualizados;
- estados do HTMLMediaElement forem exibidos;
- eventos do player forem registrados;
- Range Requests puderem ser observadas no Network Monitor;
- upload de vídeo funcionar;
- testes estiverem passando;
- documentação estiver atualizada.

Não avance para funcionalidades da V4.

A próxima versão será responsável pela evolução de **progressive streaming para streaming adaptativo**, introduzindo conceitos como FFmpeg, transcoding, segmentação, HLS, múltiplas qualidades e adaptive bitrate.