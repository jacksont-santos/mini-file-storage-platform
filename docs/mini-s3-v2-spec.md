# Mini S3 — V2: Large Files, Streaming e Multipart Upload

O projeto **Mini S3** já possui sua V1 implementada e funcional.

A V1 implementou a base de Object Storage:

```text
Buckets
Objects
Upload
Download
PostgreSQL para metadata
MinIO para conteúdo binário
StorageProvider abstraction
Checksum SHA-256
Paginação
Prefix filtering
Swagger
Testes
Docker Compose
```

A V2 deve evoluir essa arquitetura para suportar **arquivos grandes de maneira eficiente**, sem carregar arquivos completos na memória da aplicação.

O foco desta versão é estudar e implementar:

```text
Node.js Streams
Backpressure
Streaming Upload
Streaming Download
HTTP Range Requests
Multipart Upload
Resumable Upload
Parallel Upload
Integridade por partes
```

Não implementar ainda frontend React, player de vídeo, HLS, FFmpeg ou Adaptive Bitrate Streaming.

---

# 1. Objetivo da V2

Ao final da V2, o Mini S3 deverá conseguir lidar com arquivos grandes utilizando streaming.

Arquitetura conceitual:

```text
                     UPLOAD

Client
   │
   │ chunks
   ▼
HTTP Request
   │
   ▼
Readable Stream
   │
   ▼
NestJS
   │
   ▼
StorageProvider
   │
   ▼
MinIO
```

Download:

```text
MinIO
   │
   │ stream
   ▼
StorageProvider
   │
   ▼
NestJS
   │
   │ stream
   ▼
Client
```

O objetivo principal é evitar:

```text
Large File
    ↓
Entire File in RAM
    ↓
Storage
```

e trabalhar com:

```text
Large File
    ↓
chunk
    ↓
chunk
    ↓
chunk
    ↓
Storage
```

---

# 2. Regra fundamental

Arquivos grandes não devem ser completamente carregados em memória.

A V1 provavelmente utiliza alguma estratégia semelhante a:

```text
multipart/form-data
       ↓
Multer
       ↓
Buffer
       ↓
StorageProvider
```

Essa abordagem pode continuar existindo para uploads simples caso seja útil para compatibilidade.

Porém, a V2 deve possuir um caminho de upload apropriado para arquivos grandes baseado em streaming.

Não simplesmente aumentar:

```text
MAX_UPLOAD_SIZE
```

e continuar armazenando tudo em `Buffer`.

---

# 3. Primeiro passo: analisar a V1

Antes de modificar código:

1. analisar como upload funciona atualmente;
2. analisar como download funciona;
3. identificar onde buffers são utilizados;
4. analisar `StorageProvider`;
5. analisar `MinioStorageProvider`;
6. analisar cálculo de checksum;
7. analisar tratamento de erros;
8. analisar models Prisma;
9. analisar testes existentes;
10. preservar compatibilidade sempre que razoável.

Documentar brevemente quais limitações da V1 serão resolvidas pela V2.

Não realizar refatorações não relacionadas.

---

# 4. Node.js Streams

Utilizar os mecanismos nativos de streams do Node.js.

Entender e aplicar:

```text
Readable
Writable
Transform
pipeline()
```

Preferir:

```ts
pipeline(...)
```

ou APIs equivalentes apropriadas em vez de encadear `.pipe()` sem tratamento robusto de erros.

O código deve tratar:

```text
stream error
client disconnect
storage error
aborted request
partial transfer
```

adequadamente.

---

# 5. Backpressure

Backpressure deve ser um conceito explicitamente tratado e documentado.

Problema:

```text
Client envia 100 MB/s

Storage grava 20 MB/s
```

Sem controle:

```text
Client
██████████████████████████████
                ↓
             memória
██████████████████████████████
                ↓
Storage
██████
```

Com backpressure:

```text
Client
   ↓
Readable
   ↓
buffer controlado
   ↓
Writable
   ↓
Storage
```

O produtor não deve continuar inundando memória quando o consumidor não consegue acompanhar.

Não implementar uma solução manual de backpressure se as Streams do Node já resolvem corretamente o problema.

Documentar como a implementação utilizada aplica backpressure.

---

# 6. Streaming Upload

Adicionar suporte a upload streaming.

A API pode manter o endpoint existente ou criar um endpoint específico caso isso deixe a arquitetura mais clara.

Exemplo conceitual:

```http
PUT /buckets/:bucketId/objects/:key
```

ou estratégia equivalente adequada à API existente.

Fluxo:

```text
HTTP Request
      │
      ▼
Readable Stream
      │
      ├── checksum
      │
      ▼
StorageProvider
      │
      ▼
MinIO
```

Não converter o stream inteiro para:

```text
Buffer
ArrayBuffer
base64
```

antes de enviar ao storage.

---

# 7. StorageProvider streaming

Evoluir a abstração criada na V1.

Ela deve conseguir trabalhar naturalmente com streams.

Exemplo conceitual:

```ts
interface StorageProvider {
  upload(...): Promise<StorageUploadResult>;

  getStream(...): Promise<Readable>;

  getRangeStream(...): Promise<Readable>;

  delete(...): Promise<void>;
}
```

Não copiar obrigatoriamente essas assinaturas.

Projetar a interface de acordo com o código real.

O domínio não deve depender diretamente do SDK MinIO.

---

# 8. Streaming Download

O download completo também deve funcionar através de streaming.

Evitar:

```text
MinIO
 ↓
Buffer inteiro
 ↓
Controller
 ↓
Response
```

Utilizar:

```text
MinIO
 ↓
Readable
 ↓
HTTP Response
```

Preservar headers importantes:

```http
Content-Type
Content-Length
Content-Disposition
```

Tratar desconexão do cliente.

---

# 9. Observação de memória

Criar uma maneira simples de demonstrar que o arquivo não está sendo carregado completamente em memória.

Não é necessário criar sistema complexo de métricas.

Pode ser documentado um teste manual como:

```text
arquivo: 2 GB

process memory:
antes: ~X MB
durante: ~Y MB
```

O objetivo é demonstrar que:

```text
arquivo de 2 GB
```

não significa:

```text
+2 GB RAM
```

no processo Node.

Adicionar instruções ao README para reproduzir esse experimento.

---

# 10. Checksum em streaming

A V1 já possui SHA-256.

Na V2, o checksum deve poder ser calculado enquanto os dados passam pelo pipeline.

Conceitualmente:

```text
                 ┌── SHA-256
                 │
Upload Stream ───┤
                 │
                 └── Storage
```

Evitar:

```text
read entire file
↓
calculate hash
↓
upload
```

Preferir cálculo incremental.

Utilizar APIs apropriadas do módulo `crypto` do Node.js.

---

# 11. Falha durante upload

Se ocorrer erro durante:

```text
Client
  ↓
API
  ↓
MinIO
```

não deve permanecer um objeto considerado válido no PostgreSQL.

Tratar pelo menos:

```text
client disconnect
storage failure
stream error
checksum error
database failure
```

Preservar ou melhorar a estratégia de compensação criada na V1.

Não introduzir Transactional Outbox para resolver esse problema.

---

# 12. HTTP Range Requests

Adicionar suporte a:

```http
Range: bytes=start-end
```

no download.

Exemplo:

```http
GET /buckets/:bucketId/objects/:objectId/download

Range: bytes=1000000-1999999
```

Responder corretamente com:

```http
206 Partial Content
```

e headers apropriados:

```http
Accept-Ranges: bytes
Content-Range: bytes 1000000-1999999/TOTAL
Content-Length: 1000000
Content-Type: ...
```

---

# 13. Download sem Range

Se não houver:

```http
Range
```

continuar retornando download normal.

Exemplo:

```http
200 OK
```

com conteúdo completo via stream.

Não obrigar clientes existentes a utilizar Range.

---

# 14. Range inválido

Validar ranges.

Exemplo:

```http
Range: bytes=999999999999-
```

para arquivo menor.

Utilizar resposta HTTP apropriada:

```http
416 Range Not Satisfiable
```

com:

```http
Content-Range: bytes */TOTAL
```

quando aplicável.

---

# 15. Formatos de Range

Suportar inicialmente o formato necessário para nosso caso:

```text
bytes=start-end
```

Pode suportar também:

```text
bytes=start-
```

caso seja simples e correto.

Não é obrigatório implementar múltiplos ranges:

```http
Range: bytes=0-100,200-300
```

nesta versão.

Documentar essa limitação.

---

# 16. Seeking

Embora ainda não exista player React, HTTP Range deve ser implementado pensando no uso futuro por navegadores e players.

Arquitetura futura:

```text
Video Player
     │
     │ Range: bytes=...
     ▼
Mini S3
     │
     ▼
MinIO Range
     │
     ▼
206 Partial Content
```

Não baixar o arquivo inteiro do MinIO para depois recortar o range na API.

O `StorageProvider` deve solicitar somente a região necessária ao storage quando possível.

---

# 17. Teste manual de Range

Adicionar documentação para testar com:

```bash
curl
```

ou ferramenta equivalente.

Exemplo conceitual:

```bash
curl \
  -H "Range: bytes=0-999" \
  http://localhost:3000/...
```

Validar:

```text
status = 206
Content-Length = 1000
Content-Range correto
arquivo parcial correto
```

---

# 18. Multipart Upload

Depois que streaming simples estiver funcionando, implementar **Multipart Upload** para arquivos grandes.

Não confundir:

```text
multipart/form-data
```

com:

```text
Multipart Upload de Object Storage
```

São conceitos diferentes.

Multipart Upload deve dividir logicamente um arquivo em partes independentes.

Exemplo:

```text
5 GB file

Part 1
Part 2
Part 3
...
Part 50
```

---

# 19. Fluxo Multipart

Fluxo conceitual:

```text
Client
  │
  │ initiate
  ▼
Mini S3
  │
  ▼
uploadId
```

Depois:

```text
Part 1 ──→
Part 2 ──→
Part 3 ──→ Mini S3 → MinIO
Part 4 ──→
```

Finalmente:

```text
Client
  │
  │ complete
  ▼
Mini S3
  │
  ▼
final object
```

---

# 20. Multipart endpoints

Projetar endpoints equivalentes a:

```http
POST /buckets/:bucketId/multipart-uploads
```

para iniciar.

Depois:

```http
PUT /multipart-uploads/:uploadId/parts/:partNumber
```

para enviar uma parte.

Depois:

```http
POST /multipart-uploads/:uploadId/complete
```

para finalizar.

E:

```http
DELETE /multipart-uploads/:uploadId
```

para abortar.

As URLs exatas podem ser adaptadas à API existente.

---

# 21. Multipart Upload Session

Persistir informações necessárias sobre uploads em andamento.

Criar modelo equivalente a:

```text
MultipartUpload
```

Campos conceituais:

```text
id
bucketId
key
storageUploadId
status
contentType
originalName
createdAt
updatedAt
completedAt
```

Estados possíveis:

```text
PENDING
COMPLETED
ABORTED
```

ou nomenclatura equivalente.

Não criar uma state machine excessivamente complexa.

---

# 22. Multipart Parts

Se necessário para controle da aplicação, criar:

```text
MultipartUploadPart
```

Campos conceituais:

```text
id
uploadId
partNumber
size
etag
checksum
createdAt
```

Criar constraints apropriadas.

Por exemplo:

```text
(uploadId, partNumber)
```

deve ser único.

---

# 23. Part Number

Cada parte deve possuir um número determinístico:

```text
1
2
3
...
```

Validar limites coerentes.

Não permitir:

```text
partNumber <= 0
```

---

# 24. Integridade das partes

Quando viável, registrar checksum ou identificador equivalente de cada parte.

Exemplo:

```text
Part 1 → checksum A
Part 2 → checksum B
Part 3 → checksum C
```

O objetivo é conseguir detectar partes incorretas/corrompidas.

Não inventar um algoritmo incompatível com o provider.

Documentar como a integridade é verificada.

---

# 25. Complete Multipart Upload

A finalização deve:

1. validar upload existente;
2. validar status;
3. validar partes;
4. solicitar ao storage a conclusão do multipart;
5. obter metadata final;
6. persistir `StorageObject`;
7. marcar upload como concluído.

Resultado:

```text
MultipartUpload
       ↓
    COMPLETE
       ↓
StorageObject
```

O objeto final passa a aparecer normalmente nos endpoints de objetos.

---

# 26. Abort Multipart Upload

Permitir cancelar upload em andamento.

Fluxo:

```text
MultipartUpload
       │
       ▼
abort
       │
       ├── remover partes temporárias/storage
       │
       └── marcar ABORTED
```

Após abortado, não deve ser possível completar normalmente o upload.

---

# 27. Resumable Upload

A arquitetura deve permitir que o cliente descubra quais partes já foram enviadas.

Criar endpoint ou mecanismo equivalente:

```http
GET /multipart-uploads/:uploadId
```

Resposta conceitual:

```json
{
  "id": "...",
  "status": "PENDING",
  "parts": [
    {
      "partNumber": 1,
      "size": 10485760
    },
    {
      "partNumber": 2,
      "size": 10485760
    }
  ]
}
```

Assim, se ocorrer:

```text
Part 1 ✓
Part 2 ✓
Part 3 ✓
Part 4 ✕
```

o cliente poderá continuar a partir das partes ausentes.

---

# 28. Parallel Upload

Não criar ainda um frontend para multipart.

Mas garantir que a API permita chamadas concorrentes como:

```text
             ┌── Part 1 ──→
             ├── Part 2 ──→
Client ──────┼── Part 3 ──→ Mini S3
             ├── Part 4 ──→
             └── Part 5 ──→
```

Tratar concorrência corretamente.

Não depender da ordem HTTP das partes.

---

# 29. Concorrência

Considere situações como:

```text
Part 3 chegando ao mesmo tempo que Part 4
```

ou tentativas duplicadas para:

```text
Part 3
```

Definir comportamento determinístico.

Evitar metadata duplicada.

Utilizar constraints do banco quando apropriado.

---

# 30. Limpeza de uploads abandonados

Uploads multipart podem ser iniciados e nunca concluídos.

Exemplo:

```text
Upload iniciado
Parts 1-7 enviadas
cliente desaparece
```

Não implementar scheduler/worker complexo nesta versão.

Mas:

1. registrar `createdAt`;
2. documentar o problema;
3. se simples, fornecer operação manual de limpeza;
4. deixar automação periódica para versão futura se necessário.

---

# 31. Compatibilidade com upload simples

O upload simples da V1 não deve necessariamente desaparecer.

Podemos ter:

```text
Simple Upload
```

para arquivos menores.

E:

```text
Multipart Upload
```

para arquivos grandes.

Documentar quando utilizar cada um.

Exemplo conceitual:

```text
Small file
   ↓
Simple streaming upload

Large file
   ↓
Multipart upload
```

Não definir limites arbitrários sem justificativa.

---

# 32. Limites

Continuar utilizando limites configuráveis.

Adicionar, quando necessário:

```env
MAX_UPLOAD_SIZE=
MULTIPART_MIN_PART_SIZE=
MULTIPART_MAX_PARTS=
```

Utilizar nomes adequados à implementação real.

Evitar hardcode de regras importantes.

---

# 33. Segurança básica

Continuamos sem autenticação nesta versão.

Entretanto:

- validar keys;
- validar IDs;
- validar part numbers;
- impedir path traversal quando aplicável;
- não confiar em filename fornecido pelo cliente;
- não expor credenciais do MinIO;
- não retornar stack traces.

JWT/RBAC continuam fora do escopo.

---

# 34. Swagger

Atualizar documentação para incluir:

```text
streaming upload
streaming download
Range Requests
Multipart Upload
initiate
upload part
list/status
complete
abort
```

Documentar claramente a diferença entre:

```text
multipart/form-data
```

e:

```text
Multipart Upload
```

---

# 35. Testes de streaming

Criar testes para:

```text
streaming upload
streaming download
checksum
stream failure
storage failure
client interruption quando viável
```

Evitar testes que dependam de carregar arquivos enormes na memória.

---

# 36. Testes de HTTP Range

Testar:

```text
download sem Range → 200
Range válido → 206
start/end corretos
Content-Range
Content-Length
Accept-Ranges
Range start-
Range inválido → 416
```

Verificar também que somente a região necessária é solicitada ao `StorageProvider`.

---

# 37. Testes de Multipart Upload

Testar pelo menos:

```text
initiate
upload one part
upload multiple parts
parts fora de ordem
parallel parts
duplicate part
list/status
complete
abort
complete aborted upload
invalid part number
missing upload
storage failure
```

---

# 38. Testes de integração

Utilizar MinIO real em testes de integração quando necessário para validar comportamento real de:

```text
streams
ranges
multipart
```

Os testes unitários devem continuar mockando `StorageProvider` quando apropriado.

Não transformar todos os testes em integração.

---

# 39. Teste com arquivo grande

Adicionar um procedimento manual para testar um arquivo grande.

Não versionar um arquivo gigante no Git.

Pode ser criado temporariamente por comando.

Testar, por exemplo:

```text
500 MB
1 GB
2 GB
```

dependendo dos recursos da máquina.

O teste deve observar:

```text
RAM
tempo
upload
download
checksum
```

Não exigir hardware específico.

---

# 40. README — seção Streams

Adicionar explicação sobre:

```text
Readable
Writable
pipeline
backpressure
```

Explicar como esses conceitos aparecem no projeto.

Não apenas listar definições.

Relacionar diretamente ao fluxo implementado.

---

# 41. README — seção HTTP Range

Explicar:

```text
200 OK
```

versus:

```text
206 Partial Content
```

e:

```text
416 Range Not Satisfiable
```

Mostrar exemplo de request/response.

Explicar por que Range será importante para a futura V3 de vídeo.

---

# 42. README — seção Multipart

Explicar:

```text
Initiate
   ↓
Upload Parts
   ↓
Complete
```

e:

```text
Initiate
   ↓
Upload Parts
   ↓
Abort
```

Explicar benefícios:

```text
resume
parallelism
large files
retry de partes individuais
```

---

# 43. Observabilidade educacional

Não adicionar Prometheus/Grafana nesta versão.

Logs estruturados simples podem registrar informações úteis como:

```text
objectId
uploadId
partNumber
bytesTransferred
rangeStart
rangeEnd
duration
```

Evitar logar conteúdo dos arquivos.

Evitar excesso de logs por chunk.

---

# 44. Performance

Não fazer micro-otimizações prematuras.

O objetivo da V2 é eliminar problemas arquiteturais claros:

```text
arquivo inteiro em RAM
download inteiro para atender Range
reenvio completo após falha multipart
```

Não perseguir benchmarks artificiais.

---

# 45. Fora do escopo da V2

NÃO implementar:

```text
React frontend
Video Player
Streaming Lab
HLS
MPEG-DASH
FFmpeg
Transcoding
Multiple video qualities
Adaptive Bitrate Streaming
Video thumbnails
Subtitles
DRM
CDN
Redis
Queues
Workers
JWT
RBAC
Users
Presigned URLs
AWS S3
Production deployment
CI/CD
```

Esses itens pertencem às versões posteriores.

---

# 46. Relação com a futura V3

A V3 utilizará a infraestrutura desta versão para estudar vídeo.

Fluxo futuro:

```text
React Video Player
       │
       │ Range
       ▼
Mini S3 V2
       │
       ▼
Object Storage
```

A V3 deverá conseguir visualizar:

```text
buffer
played range
seeking
network requests
downloaded ranges
```

Portanto, implementar HTTP Range corretamente na V2 é essencial.

---

# 47. Implementação incremental

Executar a V2 nesta ordem.

## Fase 1 — Baseline

Validar V1:

```text
tests
build
upload
download
MinIO
PostgreSQL
```

## Fase 2 — StorageProvider streaming

Evoluir a abstração para trabalhar com streams.

## Fase 3 — Streaming download

Eliminar buffering completo no download.

## Fase 4 — Streaming upload

Eliminar buffering completo para o caminho destinado a arquivos grandes.

## Fase 5 — Checksum streaming

Calcular SHA-256 durante transferência.

## Fase 6 — Backpressure

Validar e documentar comportamento.

## Fase 7 — HTTP Range

Implementar:

```text
200
206
416
```

e headers corretos.

## Fase 8 — Multipart model

Criar migrations/models para upload multipart.

## Fase 9 — Multipart initiate/upload

Implementar criação e envio de partes.

## Fase 10 — Multipart resume

Consultar partes já enviadas.

## Fase 11 — Multipart complete/abort

Finalização e cancelamento.

## Fase 12 — Concorrência

Validar partes paralelas e duplicadas.

## Fase 13 — Tests

Unitários + integração.

## Fase 14 — Large file validation

Realizar teste manual observando memória.

## Fase 15 — Documentation

Atualizar README, Swagger e diagramas.

---

# 48. Arquitetura esperada ao final

```text
                         Mini S3 V2

                            Client
                              │
                 ┌────────────┼─────────────┐
                 │            │             │
                 ▼            ▼             ▼
              Upload        Range        Multipart
                 │          Download        Upload
                 │            │             │
                 └────────────┼─────────────┘
                              ▼
                         NestJS API
                              │
                              ▼
                       StorageProvider
                              │
                 ┌────────────┴────────────┐
                 ▼                         ▼
            PostgreSQL                   MinIO
             metadata                  binary data
```

---

# 49. Critérios de conclusão

A V2 estará concluída quando:

```text
✓ upload de arquivo grande não exigir arquivo inteiro em RAM
✓ download utilizar streaming
✓ checksum funcionar durante streaming
✓ backpressure estiver corretamente tratado
✓ Range válido retornar 206
✓ download normal retornar 200
✓ Range inválido retornar 416
✓ storage receber somente range necessário
✓ multipart upload puder ser iniciado
✓ partes puderem ser enviadas
✓ partes puderem chegar fora de ordem
✓ partes puderem ser enviadas concorrentemente
✓ upload interrompido puder ser retomado
✓ multipart puder ser completado
✓ multipart puder ser abortado
✓ objeto final aparecer normalmente na API
✓ testes da V1 continuarem funcionando
✓ novos testes estiverem passando
✓ build estiver funcionando
✓ Swagger estiver atualizado
✓ README explicar os conceitos
```

---

# 50. Validação final

Antes de considerar a V2 concluída:

1. executar migrations;
2. executar testes da V1;
3. executar novos unit tests;
4. executar integration tests;
5. executar build;
6. subir PostgreSQL;
7. subir MinIO;
8. realizar streaming upload;
9. verificar metadata;
10. verificar checksum;
11. realizar streaming download;
12. comparar checksum do arquivo original e baixado;
13. testar `Range: bytes=0-999`;
14. confirmar `206`;
15. confirmar `Content-Range`;
16. testar range aberto;
17. testar range inválido;
18. confirmar `416`;
19. iniciar multipart upload;
20. enviar múltiplas partes;
21. enviar partes fora de ordem;
22. testar partes paralelas;
23. consultar partes enviadas;
24. simular interrupção;
25. retomar upload;
26. completar upload;
27. baixar objeto final;
28. validar integridade;
29. iniciar outro multipart;
30. abortá-lo;
31. confirmar comportamento após abort;
32. testar arquivo grande;
33. observar consumo de memória;
34. validar Swagger;
35. validar README.

Corrigir os problemas encontrados antes de considerar a V2 pronta.

---

# 51. Entrega final

Ao terminar a implementação, apresentar:

- alterações arquiteturais da V1 para V2;
- como streaming upload funciona;
- como streaming download funciona;
- como backpressure é tratado;
- como SHA-256 é calculado durante streaming;
- implementação de HTTP Range;
- comportamento de `200`, `206` e `416`;
- mudanças no `StorageProvider`;
- models/migrations de Multipart Upload;
- fluxo de initiate/upload/resume/complete/abort;
- tratamento de concorrência;
- estratégia para partes duplicadas;
- testes implementados;
- resultado do teste com arquivo grande;
- comportamento observado de memória;
- endpoints adicionados;
- comandos para validação;
- limitações conhecidas.

Finalizar listando explicitamente o que ficará para a V3:

```text
React Video Client
HTML5 Video
Seeking visual
Buffer visualization
Network visualization
Streaming Lab
```

Não implementar essas funcionalidades na V2.