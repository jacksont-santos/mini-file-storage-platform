# Contexto

Estamos desenvolvendo um projeto de **Cloud Storage / Mini S3**, com backend responsável pelo armazenamento e entrega de arquivos e um cliente frontend para demonstrar algumas funcionalidades, especialmente reprodução de vídeo.

Um requisito importante do projeto é que as principais funcionalidades sejam **claramente separadas na estrutura de arquivos e pastas**.

O objetivo é conseguir abrir o projeto e identificar facilmente onde está implementada cada funcionalidade, evitando concentrar toda a lógica em controllers, services ou arquivos genéricos.

## Funcionalidades que devem permanecer claramente separadas

O projeto possui quatro funcionalidades principais:

1. **Armazenamento básico**
2. **Multipart Upload**
3. **Download / Streaming com HTTP Range**
4. **Cliente de vídeo**

Cada uma deve possuir responsabilidades, arquivos e diretórios claramente identificáveis.

---

# 1. Armazenamento básico

Responsável pelas operações fundamentais do Mini S3.

Exemplos:

- upload simples de arquivos;
- geração/identificação de objetos;
- persistência de metadados;
- leitura de arquivos;
- exclusão de arquivos;
- abstração do storage utilizado;
- informações como:
  - filename;
  - mime type;
  - tamanho;
  - object key;
  - timestamps.

A implementação dessa funcionalidade deve ficar separada das funcionalidades específicas de multipart upload e streaming.

Exemplo conceitual:

```text
storage/
├── controllers/
├── services/
├── repositories/
├── adapters/
├── dto/
└── types/
```

Não é obrigatório seguir exatamente esses nomes.

O importante é que seja possível identificar facilmente que esses arquivos pertencem à funcionalidade de **armazenamento básico**.

---

# 2. Multipart Upload

Multipart Upload deve ser tratado como uma funcionalidade independente.

Ele é responsável pelo fluxo de upload de arquivos grandes em partes.

O fluxo conceitual é:

```text
Create Multipart Upload
        ↓
Upload Part 1
Upload Part 2
Upload Part 3
        ↓
Complete Multipart Upload
        ↓
Arquivo final
```

Essa funcionalidade pode conter responsabilidades como:

- criação de uma sessão de multipart upload;
- geração de `uploadId`;
- recebimento individual das partes;
- identificação através de `partNumber`;
- armazenamento temporário das partes;
- listagem/controle das partes recebidas;
- conclusão do upload;
- união das partes;
- cancelamento do upload;
- limpeza dos arquivos temporários.

Sua implementação NÃO deve ficar misturada com o upload simples.

Exemplo conceitual:

```text
multipart-upload/
├── controllers/
├── services/
├── repositories/
├── dto/
└── types/
```

O multipart upload pode utilizar abstrações do módulo de storage quando necessário, mas sua lógica específica deve permanecer dentro do próprio módulo.

---

# 3. Download / Streaming com HTTP Range

A entrega de arquivos utilizando HTTP Range deve possuir implementação própria e facilmente identificável.

Essa funcionalidade será especialmente utilizada para arquivos de vídeo.

Deve ser responsável por interpretar requisições como:

```http
Range: bytes=1000000-1999999
```

e produzir respostas apropriadas, por exemplo:

```http
HTTP/1.1 206 Partial Content

Accept-Ranges: bytes
Content-Range: bytes 1000000-1999999/50000000
Content-Length: 1000000
Content-Type: video/mp4
```

Essa funcionalidade deve concentrar responsabilidades como:

- parsing do header `Range`;
- validação dos ranges;
- cálculo de `start` e `end`;
- leitura parcial do arquivo;
- criação de streams;
- resposta `206 Partial Content`;
- headers `Content-Range`;
- headers `Accept-Ranges`;
- tratamento de ranges inválidos.

Exemplo conceitual:

```text
range-streaming/
├── controllers/
├── services/
├── utils/
├── types/
└── errors/
```

Evitar colocar toda essa lógica diretamente dentro de um controller genérico de arquivos.

O controller pode delegar para essa funcionalidade, mas parsing, cálculo de ranges e criação do stream devem estar claramente separados.

IMPORTANTE:

Neste projeto estamos implementando **HTTP Range / Progressive Download**.

Não implementar:

- HLS;
- MPEG-DASH;
- adaptive bitrate;
- transcoding;
- FFmpeg;
- geração de múltiplas resoluções;
- processamento avançado de vídeo.

Esses recursos estão deliberadamente fora do escopo.

---

# 4. Cliente de vídeo

O frontend deve possuir uma área específica responsável por demonstrar a reprodução dos vídeos armazenados no Mini S3.

Essa funcionalidade também deve ser facilmente identificável dentro da estrutura do frontend.

Exemplo conceitual:

```text
features/
└── video-player/
    ├── components/
    ├── hooks/
    ├── services/
    ├── types/
    └── pages/
```

O cliente deve utilizar o player nativo do navegador quando possível:

```html
<video controls />
```

O objetivo é permitir que o navegador utilize HTTP Range automaticamente contra nosso backend.

O cliente não deve implementar algoritmos próprios de streaming.

Ele serve principalmente para demonstrar:

```text
Video Player
     ↓
HTTP Range Request
     ↓
Mini S3
     ↓
Partial Content (206)
     ↓
Video Player
```

Também queremos conseguir demonstrar que o usuário pode avançar para outra posição do vídeo sem precisar baixar o arquivo inteiro.

---

# Regra arquitetural principal

A estrutura do projeto deve permitir que um desenvolvedor identifique rapidamente:

```text
Onde está o armazenamento?

Onde está o multipart upload?

Onde está o HTTP Range?

Onde está o player de vídeo?
```

Não criar estruturas como:

```text
services/
├── file.service.ts
├── upload.service.ts
├── helper.service.ts
└── utils.ts
```

onde várias responsabilidades diferentes acabam misturadas.

Preferimos organização por **feature/domínio**.

Por exemplo:

```text
backend/src/

storage/
multipart-upload/
range-streaming/
```

e:

```text
frontend/src/

features/
├── files/
└── video-player/
```

A estrutura definitiva pode ser adaptada à arquitetura e framework já existentes no projeto.

Não reorganizar partes do projeto sem necessidade apenas para seguir literalmente os exemplos acima.

---

# Compartilhamento de código

Separação por feature NÃO significa duplicação.

Código realmente compartilhado pode ficar em áreas como:

```text
shared/
common/
infrastructure/
```

Por exemplo:

```text
infrastructure/
└── filesystem/

shared/
├── errors/
└── types/
```

Mas uma abstração só deve ser movida para `shared` quando realmente for utilizada por múltiplas funcionalidades.

Evitar criar abstrações genéricas antecipadamente.

---

# Dependências esperadas

A relação entre as funcionalidades pode ser aproximadamente:

```text
                ┌─────────────────┐
                │     Storage     │
                └────────┬────────┘
                         │
             ┌───────────┴───────────┐
             │                       │
             ▼                       ▼
   Multipart Upload          Range Streaming
                                     │
                                     │ HTTP
                                     ▼
                              Video Client
```

Storage representa a capacidade básica de armazenar e acessar objetos.

Multipart Upload utiliza essa infraestrutura para criar arquivos através de múltiplas partes.

Range Streaming utiliza o objeto armazenado para realizar leituras parciais.

O Video Client consome a API HTTP de Range Streaming.

---

# Testes

Os testes também devem refletir essa separação.

Queremos conseguir identificar claramente testes para:

```text
storage/
multipart-upload/
range-streaming/
video-player/
```

Especialmente no backend, evitar um único arquivo gigantesco de testes cobrindo todas as funcionalidades.

Cada feature deve possuir seus próprios testes unitários e/ou de integração quando apropriado.

---

# Objetivo educacional

Este projeto também será utilizado como projeto de portfólio.

Portanto, a organização do código deve tornar evidente que foram estudados separadamente os conceitos de:

- armazenamento de objetos;
- manipulação eficiente de arquivos;
- streams do Node.js;
- multipart upload;
- HTTP Range Requests;
- `206 Partial Content`;
- leitura parcial de arquivos;
- reprodução eficiente de vídeos no navegador.

Não esconder esses conceitos atrás de abstrações excessivamente genéricas.

Queremos código limpo, mas também queremos que seja possível observar claramente **onde e como cada conceito foi implementado**.

---

# Instrução final

Antes de implementar uma nova funcionalidade:

1. identifique a qual das quatro funcionalidades ela pertence;
2. coloque sua implementação dentro da feature correspondente;
3. reutilize código compartilhado somente quando houver necessidade real;
4. evite dependências desnecessárias entre as features;
5. mantenha controllers pequenos;
6. mantenha regras específicas dentro dos services/use cases da respectiva feature;
7. mantenha os testes próximos ou claramente associados à feature correspondente.

Ao sugerir ou criar novos arquivos, preserve essa separação durante toda a evolução do projeto.