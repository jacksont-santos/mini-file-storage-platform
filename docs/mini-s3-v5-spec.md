# V5 — Preparação para Produção, Docker e CI/CD

## Contexto do projeto

Estamos desenvolvendo um projeto **Cloud Storage / Mini S3**, que inclui funcionalidades de armazenamento de arquivos e streaming de vídeo.

As versões anteriores implementaram funcionalidades como:

1. Armazenamento básico de arquivos.
2. Multipart Upload.
3. Download e streaming de arquivos utilizando HTTP Range.
4. Cliente de vídeo com carregamento otimizado.

Agora iniciaremos a **V5**, cujo objetivo é preparar a aplicação para execução em ambientes de desenvolvimento e produção.

**Importante:** antes de implementar qualquer funcionalidade, analise o código existente, a arquitetura, as dependências, os scripts e a estrutura de diretórios. Não presuma que determinada configuração ou funcionalidade já existe.

## Objetivo principal

Preparar o projeto para execução em produção, mantendo um ambiente de desenvolvimento simples e funcional.

O escopo desta versão deve permanecer restrito a:

- Configuração de ambientes.
- Docker.
- CI com GitHub Actions.
- Testes unitários e de integração.
- Build do backend e frontend.
- Documentação de execução e implantação.

Não adicionar funcionalidades de negócio.

---

## 1. Configuração de ambientes

A aplicação deverá suportar dois ambientes:

### Desenvolvimento

- Execução local com hot reload.
- Variáveis de ambiente específicas para desenvolvimento.
- Logs detalhados para facilitar depuração.
- Possibilidade de executar backend e frontend fora do Docker.
- Configurações adequadas para conexão com serviços locais.

### Produção

- Execução utilizando código compilado.
- Variáveis de ambiente próprias de produção.
- Logs apropriados para produção.
- Tratamento seguro de erros, sem exposição de detalhes internos.
- Configurações adequadas de CORS, cookies e conexões, quando aplicáveis.
- Inicialização e encerramento adequado dos serviços.

Utilizar `NODE_ENV` quando aplicável, sem depender exclusivamente dessa variável para determinar configurações.

Criar arquivos `.env.example` documentando as variáveis necessárias.

Não incluir credenciais reais no repositório.

Manter a validação das variáveis de ambiente e evitar duplicação desnecessária de configurações.

## 2. Docker

Criar ou ajustar a configuração Docker do backend e frontend.

### Requisitos

- Utilizar Dockerfiles multi-stage.
- Separar dependências de build das dependências necessárias em runtime.
- Utilizar imagens oficiais e versões compatíveis com o projeto.
- Executar os processos com usuário não root sempre que possível.
- Criar arquivos `.dockerignore`.
- Evitar copiar arquivos desnecessários para as imagens.
- Não incluir segredos nas imagens.
- Configurar health checks quando fizer sentido.
- Garantir que a aplicação seja encerrada corretamente ao receber sinais de término.

### Docker Compose

Configurar Docker Compose para facilitar a execução dos serviços.

O projeto deve permitir:

- Execução local para desenvolvimento.
- Execução com configurações de produção.
- Configuração de portas e redes.
- Injeção de variáveis de ambiente.

Pode utilizar arquivos separados ou configurações complementares, como:

- `compose.yml`
- `compose.dev.yml`
- `compose.prod.yml`

Escolher a abordagem mais simples e adequada à arquitetura existente.

**Importante:** PostgreSQL e Redis, caso utilizados pelo projeto, serão conectados a serviços reais externos em produção.

Não criar containers de PostgreSQL ou Redis para o ambiente de produção.

Em desenvolvimento, preservar a possibilidade de utilizar serviços locais ou externos, conforme a configuração existente.

O mesmo princípio deve ser aplicado a outros serviços externos necessários, incluindo armazenamento, respeitando a arquitetura atual.

## 3. Testes unitários e de integração

Analisar a estrutura atual de testes e complementar a cobertura das funcionalidades principais.

### Testes unitários

Priorizar:

- Validações de entrada.
- Regras de negócio.
- Tratamento de erros.
- Serviços responsáveis pelo armazenamento.
- Lógica de multipart upload.
- Processamento de requisições HTTP Range.

### Testes de integração

Cobrir os principais fluxos:

- Upload de arquivo.
- Download de arquivo.
- Multipart upload.
- Recuperação parcial de arquivos utilizando Range.
- Respostas HTTP e tratamento de erros.

Utilizar mocks ou serviços de teste isolados quando apropriado.

Os testes não devem depender de credenciais ou recursos reais de produção.

Evitar reescrever testes existentes sem necessidade.

## 4. CI com GitHub Actions

Implementar um pipeline de integração contínua executado automaticamente quando um Pull Request for aberto ou atualizado para a branch `main`.

O pipeline deverá executar:

1. Instalação das dependências.
2. Verificação de tipos TypeScript, quando aplicável.
3. Lint.
4. Testes unitários.
5. Testes de integração.
6. Build do backend.
7. Build do frontend.

### Requisitos

- Utilizar GitHub Actions.
- Separar jobs quando isso melhorar a organização.
- Utilizar cache de dependências quando adequado.
- Falhar o pipeline caso alguma etapa obrigatória apresente erro.
- Evitar execução duplicada desnecessária.
- Não utilizar credenciais de produção.
- Não realizar deploy automaticamente.

O pipeline deve validar se o código está pronto para ser integrado à branch principal.

**Nesta versão, implementar somente CI. Não implementar CD.**

## 5. Build do backend e frontend

Verificar e corrigir os processos de build existentes.

### Backend

- Compilar TypeScript corretamente.
- Garantir resolução adequada dos imports.
- Garantir que o código compilado possa ser executado sem dependências de desenvolvimento.
- Disponibilizar scripts claros de build e start.
- Garantir que o processo utilize as configurações corretas do ambiente.

### Frontend

- Gerar build otimizado para produção.
- Utilizar corretamente variáveis de ambiente públicas.
- Não expor segredos no bundle.
- Garantir funcionamento das rotas e dos recursos estáticos.
- Configurar corretamente a comunicação com o backend.

Evitar URLs fixas de `localhost` no código de produção.

## 6. Preservação das funcionalidades anteriores

A implementação da V5 não deve alterar o comportamento das funcionalidades já concluídas.

Verificar especialmente:

- Upload convencional.
- Multipart upload.
- Download de arquivos.
- Requisições HTTP Range.
- Streaming de vídeo.
- Reprodução e navegação do vídeo no frontend.

Preservar a organização dos diretórios que diferencia as responsabilidades de cada funcionalidade.

Não realizar refatorações extensas que não sejam necessárias para o objetivo desta versão.

## 7. Documentação

Atualizar o README com instruções para:

- Instalação das dependências.
- Configuração das variáveis de ambiente.
- Execução em desenvolvimento.
- Execução com Docker.
- Build de produção.
- Execução dos testes.
- Funcionamento do pipeline de CI.
- Preparação para implantação em um servidor.

Incluir exemplos de comandos reais, compatíveis com os scripts implementados.

Documentar as dependências externas necessárias e quais configurações devem ser fornecidas pelo ambiente.

## 8. Critérios de aceite

A V5 estará concluída quando:

- [ ] O backend funcionar em desenvolvimento.
- [ ] O frontend funcionar em desenvolvimento.
- [ ] O backend gerar um build executável de produção.
- [ ] O frontend gerar um build funcional de produção.
- [ ] As imagens Docker forem construídas com sucesso.
- [ ] Os serviços funcionarem utilizando Docker Compose.
- [ ] As configurações de desenvolvimento e produção estiverem separadas.
- [ ] Os testes unitários passarem.
- [ ] Os testes de integração passarem.
- [ ] O pipeline de CI estiver configurado para Pull Requests direcionados à `main`.
- [ ] As funcionalidades anteriores continuarem funcionando.
- [ ] O README estiver atualizado.
- [ ] Nenhuma credencial real estiver incluída no código ou nas imagens.

## 9. Instruções para implementação

Antes de escrever código:

1. Analise a arquitetura atual do projeto.
2. Identifique backend, frontend e serviços externos.
3. Verifique os scripts e ferramentas já utilizados.
4. Identifique quais requisitos da V5 já estão implementados.
5. Apresente um plano objetivo das alterações necessárias.

Durante a implementação:

- Reutilize as ferramentas e padrões existentes.
- Evite adicionar dependências desnecessárias.
- Mantenha a separação de responsabilidades.
- Não altere contratos de API sem necessidade.
- Não modifique funcionalidades fora do escopo.
- Priorize soluções simples, seguras e fáceis de manter.
- Não introduza Kubernetes, Terraform, monitoramento avançado ou serviços adicionais.
- Não implemente deploy automatizado.

Ao finalizar:

1. Apresente os arquivos criados e modificados.
2. Explique brevemente as decisões técnicas.
3. Informe os comandos para executar em desenvolvimento e produção.
4. Informe os resultados dos testes e builds efetivamente executados.
5. Destaque eventuais configurações que dependam do ambiente de implantação.

**Objetivo final:** entregar uma V5 enxuta, com Docker, testes, builds e CI, deixando o Cloud Storage / Mini S3 preparado para implantação em produção sem aumentar desnecessariamente a complexidade do projeto.