# Mini S3 --- V1: Cloud Storage Básico

Quero desenvolver um projeto de portfólio chamado **Mini S3**, inspirado
nos conceitos fundamentais de serviços de Object Storage como Amazon S3.

O objetivo não é recriar o Amazon S3, mas construir progressivamente um
serviço de armazenamento de objetos para estudar conceitos de backend,
HTTP, arquivos grandes e, futuramente, streaming de vídeo.

Esta é apenas a **V1**.

Implemente somente o escopo definido neste documento. Não antecipe
funcionalidades das próximas versões.

------------------------------------------------------------------------

## 1. Objetivo da V1

Construir um serviço capaz de:

1.  criar buckets;
2.  listar buckets;
3.  consultar um bucket;
4.  excluir buckets vazios;
5.  realizar upload de objetos;
6.  armazenar os arquivos em Object Storage;
7.  armazenar os metadados no PostgreSQL;
8.  listar objetos;
9.  consultar metadados de um objeto;
10. realizar download;
11. excluir objetos.

Arquitetura principal:

``` text
                 Client
                    │
                    ▼
              ┌───────────┐
              │  NestJS   │
              │    API    │
              └─────┬─────┘
                    │
          ┌─────────┴─────────┐
          ▼                   ▼
     PostgreSQL             MinIO
      metadata              objects
```

O PostgreSQL deve armazenar apenas informações sobre os objetos.

O conteúdo binário dos arquivos deve ser armazenado no MinIO.

------------------------------------------------------------------------

## 2. Stack

Utilizar:

``` text
Node.js
TypeScript
NestJS
PostgreSQL
Prisma
MinIO
Docker
Docker Compose
Swagger / OpenAPI
Jest
```

Utilizar versões estáveis e compatíveis.

Manter TypeScript em modo strict.

Evitar `any`.

------------------------------------------------------------------------

## 3. Estrutura sugerida

Organizar o backend aproximadamente em:

``` text
src/
├── buckets/
├── objects/
├── storage/
├── prisma/
├── config/
├── common/
├── app.module.ts
└── main.ts
```

Não é obrigatório seguir exatamente essa estrutura se existir uma
organização melhor.

Manter responsabilidades separadas.

------------------------------------------------------------------------

## 4. Conceitos principais

Existem dois conceitos principais:

``` text
Bucket
Object
```

Um bucket contém objetos.

Exemplo:

``` text
profile-images
│
├── users/1/avatar.jpg
├── users/2/avatar.jpg
└── default/avatar.png
```

Não implementar diretórios reais.

Tratar `users/1/avatar.jpg` como uma **object key**.

A aparência de diretórios vem apenas dos prefixos das keys.

------------------------------------------------------------------------

## 5. Bucket

Criar entidade/modelo `Bucket`.

Campos mínimos:

``` text
id
name
createdAt
updatedAt
```

Requisitos:

-   `id` UUID;
-   `name` obrigatório;
-   `name` único;
-   timestamps.

Criar validação razoável para nomes.

Não tente reproduzir todas as regras de nomes do Amazon S3.

------------------------------------------------------------------------

## 6. Object

Criar entidade/modelo para representar os metadados do arquivo.

Evitar chamar a classe TypeScript simplesmente de `Object` caso isso
gere conflito ou ambiguidade.

Pode utilizar algo como:

``` text
StorageObject
FileObject
StoredObject
```

Campos mínimos:

``` text
id
bucketId
key
originalName
contentType
size
storageKey
checksum
createdAt
updatedAt
```

Relacionamento:

``` text
Bucket
  │
  └── 1:N
       │
       ▼
  StorageObject
```

Criar unique constraint adequada para impedir duas keys iguais dentro do
mesmo bucket.

Conceitualmente `(bucketId, key)` deve ser único.

Buckets diferentes podem possuir a mesma key.

------------------------------------------------------------------------

## 7. Separação metadata × binary

Esta separação é fundamental.

PostgreSQL:

``` text
id
bucket
key
filename
contentType
size
checksum
storageKey
timestamps
```

MinIO:

``` text
bytes reais do arquivo
```

Não armazenar o conteúdo do arquivo em `bytea`, base64 ou JSON no
PostgreSQL.

------------------------------------------------------------------------

## 8. Storage abstraction

Não acoplar diretamente os módulos de negócio ao SDK do MinIO.

Criar uma abstração semelhante a:

``` ts
interface StorageProvider {
  upload(...): Promise<...>;
  download(...): Promise<...>;
  delete(...): Promise<void>;
}
```

A assinatura real deve ser definida conforme a implementação.

Criar `MinioStorageProvider` como implementação da V1.

Objetivo:

``` text
Buckets/Objects
      │
      ▼
StorageProvider
      │
      ▼
MinIO
```

Assim, versões futuras poderão utilizar outro storage S3-compatible sem
alterar regras de negócio.

Não implemente AWS S3 nesta versão.

------------------------------------------------------------------------

## 9. MinIO

Utilizar MinIO como Object Storage local.

Docker Compose deve disponibilizar:

``` text
PostgreSQL
MinIO
```

e os recursos necessários para desenvolvimento local.

Configurar MinIO por variáveis de ambiente.

Exemplos conceituais:

``` env
MINIO_ENDPOINT=
MINIO_PORT=
MINIO_ACCESS_KEY=
MINIO_SECRET_KEY=
MINIO_USE_SSL=
```

Utilizar nomes coerentes com a implementação real.

Não hardcode credentials.

------------------------------------------------------------------------

## 10. Bucket físico × bucket lógico

Defina claramente a estratégia utilizada entre os buckets da aplicação e
o MinIO.

Uma estratégia simples para a V1 é:

``` text
Bucket da aplicação
        ↓
prefixo/namespace dentro de um bucket físico do MinIO
```

ou:

``` text
Bucket da aplicação
        ↓
bucket correspondente no MinIO
```

Escolha uma estratégia simples e documente a decisão.

Evite adicionar complexidade apenas para copiar exatamente o
comportamento do S3.

------------------------------------------------------------------------

## 11. Criar bucket

Endpoint:

``` http
POST /buckets
```

Body:

``` json
{
  "name": "profile-images"
}
```

Resposta conceitual:

``` json
{
  "id": "uuid",
  "name": "profile-images",
  "createdAt": "..."
}
```

Retornar status HTTP apropriado.

Nome duplicado deve gerar erro de conflito apropriado.

------------------------------------------------------------------------

## 12. Listar buckets

Endpoint:

``` http
GET /buckets
```

Retornar os buckets cadastrados.

Como a quantidade inicialmente será pequena, paginação não é obrigatória
na V1.

Não implementar filtros complexos.

------------------------------------------------------------------------

## 13. Consultar bucket

Endpoint:

``` http
GET /buckets/:bucketId
```

Retornar informações do bucket.

Não retornar automaticamente todos os objetos.

A listagem de objetos deve possuir endpoint próprio.

------------------------------------------------------------------------

## 14. Excluir bucket

Endpoint:

``` http
DELETE /buckets/:bucketId
```

Um bucket somente pode ser excluído quando estiver vazio.

Se possuir objetos, retornar `409 Conflict` ou resposta equivalente
apropriada.

Não implementar `force delete`.

------------------------------------------------------------------------

## 15. Upload

Criar endpoint semelhante a:

``` http
POST /buckets/:bucketId/objects
```

Utilizar `multipart/form-data`.

Receber:

``` text
file
key
```

Exemplo:

``` text
file = avatar.jpg
key  = users/123/avatar.jpg
```

Se `key` não for fornecida, pode utilizar uma estratégia simples e
documentada para gerar uma key.

Não implementar multipart upload do S3 nesta versão.

`multipart/form-data` HTTP e **S3 Multipart Upload são conceitos
diferentes**.

A V1 utiliza apenas `multipart/form-data` convencional.

------------------------------------------------------------------------

## 16. Fluxo do upload

Fluxo conceitual:

``` text
Client
  │
  │ multipart/form-data
  ▼
NestJS
  │
  ├── valida request
  │
  ├── calcula metadata
  │
  ├── envia arquivo
  │       │
  │       ▼
  │     MinIO
  │
  └── persiste metadata
          │
          ▼
      PostgreSQL
```

Tratar falhas para evitar registros inconsistentes sempre que possível.

Se o upload no MinIO falhar, não criar metadata.

Se o upload no MinIO funcionar e o PostgreSQL falhar, tentar remover o
objeto enviado como compensação.

Não implementar Transactional Outbox ou arquitetura distribuída complexa
para isso.

Uma compensação simples é suficiente para a V1.

------------------------------------------------------------------------

## 17. Upload na V1 e memória

A V1 pode utilizar a abordagem convencional suportada pelo framework
para arquivos pequenos/moderados.

Não é necessário otimizar upload de arquivos gigantes nesta versão.

Entretanto, documentar a limitação.

Não tente antecipar a V2.

Na V2 serão estudados:

``` text
Node Streams
Backpressure
Large Files
```

------------------------------------------------------------------------

## 18. Limites

Definir um limite razoável de tamanho de arquivo na V1.

Configurar via variável de ambiente, por exemplo:

``` env
MAX_UPLOAD_SIZE=
```

Não permitir upload ilimitado.

Retornar erro HTTP apropriado quando excedido.

------------------------------------------------------------------------

## 19. Content-Type

Registrar `contentType` com base nas informações recebidas.

Não confiar no Content-Type como mecanismo de segurança absoluto.

Na V1 não é necessário implementar inspeção profunda do conteúdo.

------------------------------------------------------------------------

## 20. Storage key

Não depender obrigatoriamente do nome original como identificador
físico.

Gerar uma `storageKey` segura.

Exemplo conceitual:

``` text
UUID
```

ou:

``` text
bucket-id/object-id
```

Separar `key`, que pertence à API lógica, de `storageKey`, utilizada
internamente pelo provider.

------------------------------------------------------------------------

## 21. Checksum

Calcular um checksum do arquivo.

Preferir SHA-256.

Persistir no metadata.

O objetivo nesta versão é introduzir o conceito de integridade.

Não implementar deduplicação baseada em checksum.

------------------------------------------------------------------------

## 22. Listar objetos

Endpoint:

``` http
GET /buckets/:bucketId/objects
```

Implementar paginação.

Exemplo:

``` text
?page=1
&limit=20
```

Permitir opcionalmente busca por prefixo:

``` text
?prefix=users/123/
```

Isso ajuda a introduzir o conceito de prefixos em Object Storage.

------------------------------------------------------------------------

## 23. Consultar objeto

Endpoint:

``` http
GET /buckets/:bucketId/objects/:objectId
```

Retornar somente metadata.

Não retornar conteúdo binário nesse endpoint.

------------------------------------------------------------------------

## 24. Download

Criar endpoint separado:

``` http
GET /buckets/:bucketId/objects/:objectId/download
```

Buscar metadata no PostgreSQL e conteúdo no MinIO.

Retornar headers adequados, incluindo quando aplicável:

``` text
Content-Type
Content-Length
Content-Disposition
```

Não implementar HTTP Range nesta versão.

Download parcial será tratado posteriormente.

------------------------------------------------------------------------

## 25. Exclusão de objeto

Endpoint:

``` http
DELETE /buckets/:bucketId/objects/:objectId
```

Remover:

``` text
MinIO object
+
PostgreSQL metadata
```

Tratar falhas razoavelmente.

Não implementar soft delete na V1, salvo se já houver uma razão
arquitetural concreta.

------------------------------------------------------------------------

## 26. Sobrescrita

Na V1, não sobrescrever silenciosamente um objeto quando a mesma
combinação `bucket + key` já existir.

Retornar `409 Conflict`.

Versionamento de objetos não faz parte da V1.

------------------------------------------------------------------------

## 27. Erros

Padronizar respostas de erro.

Tratar pelo menos:

``` text
400 Bad Request
404 Not Found
409 Conflict
413 Payload Too Large
415 Unsupported Media Type
500 Internal Server Error
```

Utilizar somente os status que fizerem sentido para cada situação.

Não retornar stack traces ao cliente.

------------------------------------------------------------------------

## 28. Configuração

Centralizar configuração.

Exemplo conceitual:

``` text
DATABASE_URL
MINIO_ENDPOINT
MINIO_PORT
MINIO_ACCESS_KEY
MINIO_SECRET_KEY
MINIO_USE_SSL
MAX_UPLOAD_SIZE
PORT
```

Validar variáveis obrigatórias durante startup.

Pode utilizar Zod, Joi ou mecanismo já adotado no projeto.

------------------------------------------------------------------------

## 29. Docker Compose

Criar ambiente local simples com:

``` bash
docker compose up
```

Subir:

``` text
PostgreSQL
MinIO
```

A API pode rodar localmente ou via Docker, conforme a estratégia
escolhida.

Não adicionar Redis, RabbitMQ ou Kafka.

------------------------------------------------------------------------

## 30. Swagger

Documentar os endpoints.

Incluir corretamente:

``` text
multipart/form-data
file upload
responses
DTOs
pagination
errors principais
```

Garantir que seja possível testar upload pelo Swagger quando viável.

------------------------------------------------------------------------

## 31. Testes

### Buckets

Testar:

``` text
create
duplicate name
get
list
delete empty
reject delete non-empty
```

### Objects

Testar:

``` text
upload
metadata persistence
duplicate key
list
prefix
get metadata
download
delete
upload too large
```

### StorageProvider

Não fazer unit tests dependerem de MinIO real.

Mockar `StorageProvider` nos testes unitários.

Criar alguns testes de integração com MinIO quando isso trouxer valor.

------------------------------------------------------------------------

## 32. README

Criar README explicando:

``` text
objetivo
arquitetura
stack
setup
environment variables
Docker Compose
Prisma migrations
como executar
como testar
endpoints
```

Explicar principalmente:

-   Metadata → PostgreSQL
-   Binary data → MinIO

E por que essa separação existe.

------------------------------------------------------------------------

## 33. Diagrama

Adicionar ao README:

``` mermaid
flowchart LR
    Client --> API[NestJS Storage API]

    API --> PostgreSQL[(PostgreSQL)]
    API --> StorageProvider

    StorageProvider --> MinIO[(MinIO Object Storage)]

    PostgreSQL --> Metadata[Object Metadata]
    MinIO --> Binary[Binary Content]
```

------------------------------------------------------------------------

## 34. Fora do escopo da V1

NÃO implementar ainda:

``` text
Node Streams avançados
Backpressure
HTTP Range Requests
Video streaming
Video player
React frontend
Multipart Upload do S3
Resumable Upload
Parallel Upload
HLS
DASH
FFmpeg
Transcoding
Adaptive Bitrate
Presigned URLs
JWT
Users
RBAC
Public/private objects
Object versioning
CDN
Cache
Redis
Queues
Workers
AWS S3
CI/CD
```

------------------------------------------------------------------------

## 35. Roadmap futuro

``` text
V1 — Cloud Storage
├── Buckets
├── Objects
├── Upload
├── Download
├── PostgreSQL
└── MinIO

V2 — Large Files
├── Node Streams
├── Backpressure
├── Range Requests
├── Checksums avançados
└── Multipart Upload

V3 — Video Streaming Client
├── React
├── Video Player
├── Seeking
├── Buffer visualization
├── Network visualization
└── Streaming Lab

V4 — Adaptive Streaming
├── FFmpeg
├── Transcoding
├── HLS
├── Multiple qualities
├── Segmentation
└── Adaptive Bitrate

V5 — Production
├── Presigned URLs
├── Access control
├── External S3-compatible storage
├── Docker
├── Tests
└── CI
```

Não implementar funcionalidades dessas versões durante a V1.

------------------------------------------------------------------------

## 36. Implementação incremental

### Fase 1 --- Bootstrap

Criar NestJS, configuração, Prisma, PostgreSQL e Docker Compose.

### Fase 2 --- Buckets

Implementar model, service, controller, validações e testes.

### Fase 3 --- Storage abstraction

Criar `StorageProvider` e implementação MinIO. Validar comunicação com
MinIO.

### Fase 4 --- Object metadata

Criar modelo Prisma, relacionamento e constraints.

### Fase 5 --- Upload

Implementar `multipart/form-data`, storage e persistência. Adicionar
compensação simples em caso de falha.

### Fase 6 --- Queries

Implementar listagem, paginação, prefix e metadata.

### Fase 7 --- Download

Implementar download convencional. Não implementar Range Requests.

### Fase 8 --- Delete

Implementar exclusão de objetos e buckets vazios.

### Fase 9 --- Checksum

Adicionar SHA-256 e testes.

### Fase 10 --- Swagger

Documentar toda a API.

### Fase 11 --- Tests

Finalizar unit/integration tests.

### Fase 12 --- Documentation

README, arquitetura, setup e decisões técnicas.

------------------------------------------------------------------------

## 37. Critérios de conclusão

A V1 estará concluída quando for possível executar:

``` text
Create Bucket
     ↓
Upload Object
     ↓
Binary → MinIO
Metadata → PostgreSQL
     ↓
List Objects
     ↓
Get Metadata
     ↓
Download Object
     ↓
Delete Object
     ↓
Delete Empty Bucket
```

Também validar:

``` text
✓ bucket names únicos
✓ object key única por bucket
✓ paginação
✓ prefix filtering
✓ upload limit
✓ SHA-256
✓ StorageProvider abstraction
✓ Swagger
✓ tests
✓ README
```

------------------------------------------------------------------------

## 38. Validação final

Antes de considerar a V1 concluída:

1.  executar migrations;
2.  executar unit tests;
3.  executar integration tests;
4.  executar build;
5.  subir PostgreSQL;
6.  subir MinIO;
7.  criar bucket;
8.  testar nome duplicado;
9.  realizar upload;
10. verificar metadata no PostgreSQL;
11. verificar objeto no MinIO;
12. verificar checksum;
13. listar objetos;
14. testar prefix;
15. baixar objeto;
16. confirmar integridade do download;
17. testar key duplicada;
18. testar limite de upload;
19. excluir objeto;
20. excluir bucket vazio;
21. tentar excluir bucket não vazio;
22. validar Swagger;
23. validar README.

Corrigir erros encontrados antes de considerar a V1 concluída.

------------------------------------------------------------------------

## 39. Entrega final

Ao terminar, apresentar:

-   arquitetura implementada;
-   estrutura de pastas;
-   models Prisma;
-   endpoints;
-   implementação do `StorageProvider`;
-   estratégia utilizada no MinIO;
-   estratégia de `storageKey`;
-   cálculo de checksum;
-   tratamento de inconsistências entre PostgreSQL e MinIO;
-   testes implementados;
-   comandos para executar;
-   limitações conhecidas;
-   decisões técnicas relevantes.

Também listar explicitamente os pontos que ficarão para a V2:

``` text
Streams
Backpressure
Large files
HTTP Range
Multipart Upload
```

Não implementar esses pontos nesta versão.
