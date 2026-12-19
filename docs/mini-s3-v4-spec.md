# Mini S3 — V4: Adaptive Video Streaming com HLS e FFmpeg

Quero evoluir o projeto **Mini S3 / Cloud Storage** para a **V4**.

As versões anteriores já estão concluídas e NÃO devem ser reimplementadas.

## Contexto atual

### V1 — Object Storage

Já implementado:

- Backend em NestJS + TypeScript;
- PostgreSQL + Prisma para metadados;
- MinIO para armazenamento dos objetos;
- abstração `StorageProvider`;
- buckets;
- upload de objetos;
- download;
- exclusão;
- listagem;
- prefix filtering;
- paginação;
- SHA-256;
- Swagger;
- testes.

### V2 — Large Files

Já implementado:

- upload/download utilizando streams;
- Node.js Streams;
- backpressure;
- SHA-256 incremental;
- HTTP Range Requests;
- respostas `200`, `206` e `416`;
- `Content-Range`;
- `Accept-Ranges`;
- Multipart Upload;
- upload paralelo de partes;
- retomada de uploads;
- cancelamento;
- persistência das sessões e partes;
- checksum das partes;
- testes relacionados.

### V3 — Video Streaming Client

Já implementado:

- frontend React + TypeScript + Vite + Tailwind;
- reprodução de vídeos armazenados no Mini S3;
- player utilizando `<video>`;
- seeking utilizando HTTP Range;
- visualização do comportamento do streaming;
- informações de buffer;
- monitoramento de eventos do player;
- informações de rede/download;
- Streaming Lab / ferramentas de diagnóstico;
- observabilidade do streaming no backend;
- upload convencional e multipart pelo frontend;
- configuração de CORS;
- testes;
- documentação.

Portanto, **não reimplemente essas funcionalidades**.

---

# Objetivo da V4

Transformar o Mini S3 em uma plataforma capaz de realizar **processamento e streaming adaptativo de vídeo**, semelhante, em escala reduzida e educacional, ao pipeline utilizado por plataformas modernas de vídeo.

Nesta versão quero aprender e implementar:

- processamento assíncrono de vídeo;
- FFmpeg;
- transcoding;
- múltiplas qualidades;
- segmentação;
- HLS;
- playlists `.m3u8`;
- segmentos de vídeo;
- Adaptive Bitrate Streaming (ABR);
- reprodução HLS no frontend.

A prioridade da V4 é entender o pipeline:

```text
Upload do vídeo
      ↓
Objeto original
      ↓
Job de processamento
      ↓
FFmpeg
      ↓
Transcoding
      ↓
Múltiplas qualidades
      ↓
Segmentação HLS
      ↓
Storage
      ↓
Master Playlist
      ↓
Player HLS
      ↓
Adaptive Bitrate
```

---

# 1. Processamento assíncrono

O processamento de vídeo NÃO deve acontecer durante a requisição HTTP de upload.

Após um vídeo ser enviado com sucesso:

1. o objeto original deve continuar armazenado normalmente;
2. deve ser criado um job de processamento;
3. o processamento deve acontecer em background;
4. o usuário deve conseguir consultar o estado desse processamento.

Utilize uma arquitetura baseada em fila.

Pode ser utilizado:

- Redis;
- BullMQ.

Exemplo conceitual:

```text
API
 ↓
Upload concluído
 ↓
VideoProcessingJob
 ↓
Redis / BullMQ
 ↓
Worker
 ↓
FFmpeg
```

O worker deve ser separado da execução HTTP principal.

---

# 2. Estado do processamento

Persistir o estado do processamento do vídeo.

Exemplo:

```text
PENDING
PROCESSING
COMPLETED
FAILED
```

Registrar informações úteis como:

- objectId;
- status;
- startedAt;
- completedAt;
- error;
- quantidade de renditions geradas.

Criar endpoint para consultar o processamento.

Exemplo:

```http
GET /objects/:id/video-processing
```

Resposta aproximada:

```json
{
  "status": "PROCESSING",
  "renditions": 0
}
```

---

# 3. FFmpeg

Adicionar FFmpeg ao ambiente responsável pelo processamento.

O worker deve utilizar FFmpeg para:

- analisar o vídeo;
- obter informações relevantes;
- realizar transcoding;
- gerar múltiplas resoluções;
- segmentar o conteúdo para HLS.

Não utilizar FFmpeg apenas como uma "caixa preta".

Organize o código para deixar explícitos conceitos como:

```text
input
codec
resolution
bitrate
transcoding
segment
playlist
```

Quero conseguir estudar esses conceitos posteriormente pelo próprio código.

---

# 4. Metadata do vídeo

Antes ou durante o processamento, obter informações do vídeo utilizando `ffprobe`.

Persistir pelo menos:

- duração;
- largura;
- altura;
- codec de vídeo;
- codec de áudio;
- bitrate quando disponível.

Essas informações devem poder ser consultadas posteriormente.

---

# 5. Renditions

Gerar múltiplas versões do vídeo.

Como ponto inicial, utilizar:

```text
360p
480p
720p
```

Entretanto, NÃO fazer upscale desnecessário.

Por exemplo:

```text
vídeo original = 480p

gerar:
360p
480p

não gerar:
720p
```

Cada rendition deve possuir configuração própria de:

- resolução;
- bitrate;
- codec.

Criar uma abstração/configuração clara para os profiles.

Exemplo conceitual:

```ts
const profiles = [
  {
    name: '360p',
    height: 360,
    videoBitrate: '800k',
  },
  {
    name: '480p',
    height: 480,
    videoBitrate: '1400k',
  },
  {
    name: '720p',
    height: 720,
    videoBitrate: '2800k',
  },
];
```

Os valores podem ser ajustados caso exista uma justificativa técnica melhor.

---

# 6. HLS

Utilizar **HLS (HTTP Live Streaming)** como protocolo de streaming adaptativo desta versão.

Para cada qualidade, gerar:

```text
playlist.m3u8
segment000.ts
segment001.ts
segment002.ts
...
```

Ou outro formato de segmento apropriado ao HLS, caso tecnicamente justificável.

Estrutura conceitual:

```text
videos/
  <video-id>/
    master.m3u8

    360p/
      playlist.m3u8
      segment000.ts
      segment001.ts

    480p/
      playlist.m3u8
      segment000.ts
      segment001.ts

    720p/
      playlist.m3u8
      segment000.ts
      segment001.ts
```

Esses arquivos devem ser armazenados utilizando o próprio `StorageProvider`.

Não acople o pipeline diretamente ao MinIO.

---

# 7. Master Playlist

Gerar uma **Master Playlist HLS** contendo as renditions disponíveis.

Exemplo conceitual:

```text
master.m3u8
 ├── 360p/playlist.m3u8
 ├── 480p/playlist.m3u8
 └── 720p/playlist.m3u8
```

Ela deve conter informações necessárias para o player escolher adequadamente entre as qualidades.

---

# 8. API de streaming HLS

Criar endpoints necessários para servir:

- master playlist;
- playlists das renditions;
- segmentos.

Por exemplo:

```http
GET /videos/:objectId/hls/master.m3u8
```

Os caminhos internos podem ser diferentes se houver uma arquitetura melhor.

Garantir os `Content-Type` corretos para:

```text
.m3u8
.ts
```

ou para os formatos escolhidos.

---

# 9. Player HLS

Evoluir o frontend criado na V3.

Adicionar suporte a reprodução HLS.

Utilizar:

- suporte HLS nativo quando disponível;
- `hls.js` nos navegadores que necessitarem.

O player deve receber a URL da `master.m3u8`.

Exemplo conceitual:

```text
Mini S3
   ↓
master.m3u8
   ↓
hls.js
   ↓
HTMLVideoElement
```

---

# 10. Adaptive Bitrate

Quero visualizar o funcionamento do **Adaptive Bitrate Streaming**.

No Streaming Lab da V3, adicionar informações como:

- qualidade atual;
- resolução atual;
- bitrate/level selecionado;
- mudanças de qualidade;
- quantidade de levels disponíveis;
- eventos relacionados ao HLS.

Exemplo:

```text
Current quality: 720p
Available levels: 360p / 480p / 720p

Quality changes:

00:00 → 360p
00:05 → 480p
00:12 → 720p
00:25 → 480p
```

O objetivo é conseguir observar claramente quando o algoritmo ABR troca de qualidade.

---

# 11. Seleção manual de qualidade

Além do modo automático:

```text
Auto
```

permitir selecionar manualmente:

```text
360p
480p
720p
```

Quando `Auto` estiver selecionado, deixar o algoritmo ABR do player controlar a qualidade.

Isso permitirá comparar:

```text
Adaptive Bitrate

vs

Fixed Quality
```

---

# 12. Progresso do processamento

No frontend, quando um vídeo ainda estiver sendo processado, mostrar seu estado.

Exemplo:

```text
Processing video...

Status: PROCESSING
```

Quando terminar:

```text
Processing completed

Renditions:
✓ 360p
✓ 480p
✓ 720p
```

Não é necessário implementar WebSocket nesta versão.

Polling simples pode ser utilizado.

---

# 13. Falhas no processamento

O pipeline precisa lidar adequadamente com falhas.

Se FFmpeg falhar:

```text
PROCESSING
     ↓
FAILED
```

Registrar a causa do erro de maneira útil para diagnóstico.

O worker não deve deixar o vídeo indefinidamente em `PROCESSING`.

Configurar comportamento razoável de:

- retries;
- backoff;
- limite de tentativas.

---

# 14. Limpeza de arquivos temporários

FFmpeg provavelmente precisará trabalhar com arquivos temporários locais.

Implementar estratégia segura para:

```text
download original
      ↓
temporary directory
      ↓
FFmpeg
      ↓
upload HLS artifacts
      ↓
cleanup
```

Os arquivos temporários devem ser removidos tanto em caso de sucesso quanto em caso de erro.

Evitar carregar o vídeo inteiro em memória.

---

# 15. Docker

Atualizar o ambiente Docker para suportar o worker de processamento.

Arquitetura esperada:

```text
Frontend

Backend API

Video Worker
    ↓
FFmpeg

Redis

PostgreSQL

MinIO
```

Backend e worker podem compartilhar código do projeto, mas devem ser processos independentes.

---

# 16. Testes

Adicionar testes para as partes importantes da V4.

Priorizar:

### Unitários

- seleção dos profiles;
- regra para não fazer upscale;
- geração dos paths HLS;
- atualização dos estados do processamento;
- tratamento de falhas.

### Integração

Testar:

```text
upload
→ criação do job
→ processamento
→ geração dos artifacts HLS
→ atualização para COMPLETED
```

Não é necessário executar grandes vídeos nos testes.

Criar fixtures pequenas e adequadas para testes.

---

# 17. Observabilidade

Adicionar logs úteis para o pipeline.

Exemplo:

```text
video.processing.started

video.metadata.extracted

video.rendition.started

video.rendition.completed

video.hls.generated

video.processing.completed

video.processing.failed
```

Sempre que possível incluir:

```text
objectId
jobId
rendition
duration
```

---

# 18. Documentação

Atualizar o README explicando:

## Arquitetura

```text
Upload
  ↓
Storage
  ↓
Queue
  ↓
Video Worker
  ↓
FFmpeg
  ↓
HLS
  ↓
Storage
  ↓
Player
```

Documentar também:

- o que é transcoding;
- o que é uma rendition;
- o que é HLS;
- o que é uma playlist;
- o que são segmentos;
- o que é Adaptive Bitrate;
- por que múltiplas qualidades são necessárias;
- como FFmpeg participa do pipeline.

Criar uma seção:

```text
Video Processing Pipeline
```

---

# Fora do escopo da V4

NÃO implementar nesta versão:

- DASH;
- DRM;
- CDN;
- autenticação complexa;
- autorização avançada;
- presigned URLs;
- signed URLs;
- processamento distribuído entre várias máquinas;
- autoscaling de workers;
- GPU transcoding;
- thumbnails avançadas;
- legendas;
- live streaming;
- WebRTC;
- WebSocket para progresso;
- infraestrutura cloud de produção.

Esses pontos podem ser tratados em versões futuras.

---

# Resultado esperado

Ao final da V4 quero conseguir executar:

```text
1. Upload de um MP4
        ↓
2. Objeto original armazenado
        ↓
3. Job enviado para BullMQ
        ↓
4. Worker recebe o job
        ↓
5. ffprobe analisa o vídeo
        ↓
6. FFmpeg gera múltiplas qualidades
        ↓
7. FFmpeg gera HLS
        ↓
8. Playlists e segmentos são armazenados
        ↓
9. Processamento fica COMPLETED
        ↓
10. Frontend carrega master.m3u8
        ↓
11. hls.js reproduz o vídeo
        ↓
12. ABR alterna entre 360p / 480p / 720p
```

O **Streaming Lab** deve permitir visualizar essas mudanças de qualidade em tempo real.

A V4 deve continuar sendo um projeto educacional e de portfólio, com arquitetura limpa e próxima de sistemas reais, mas sem adicionar complexidade de produção que não seja necessária para compreender o pipeline de processamento e streaming adaptativo.