# Validação da V5 — 2026-10-09

## Verificações executadas

| Verificação | Resultado |
| --- | --- |
| TypeScript backend (`npm run typecheck`) | Passou |
| TypeScript frontend | Passou |
| ESLint (`npm run lint`) | Passou após remover um import não utilizado de um teste da V2 |
| Backend (`npm test`) | 8 suítes, 125 testes passaram |
| Cliente de arquivos (`npm run test:client`) | 8 testes passaram |
| Frontend (`npm run web:test`) | 2 arquivos, 12 testes passaram |
| Build frontend (`npm run web:build`) | Passou; aviso de bundle acima de 500 kB, principalmente player HLS |
| Build backend (`npm run build`) | Passou na repetição, após a liberação de recursos da tentativa Docker interrompida |
| Sintaxe Compose local, produção e teste | Passou com `config --quiet`; produção verificada sem resolver o arquivo real de segredos |
| Build Docker completo | Passou: API, worker, frontend, migrações, runner de testes e MinIO |
| Runtime da API/worker | Prisma Client carregou; Prisma CLI e TypeScript ausentes; usuário `node` |
| Inicialização Compose isolada | PostgreSQL, Redis, MinIO, API e frontend saudáveis; migrações com saída 0; worker iniciado |
| Integrações V1–V4 | 4 suítes, 24 testes passaram em 75,263 s, incluindo multipart e transcodificação real |
| Smoke de produção | SPA, assets, proxy, cliente original, upload/download, 206, 416 e exclusão passaram |
| Navegador — frontend de produção | Vídeo sintético 720p/6 s: reprodução e seek em HLS nativo, hls.js e original HTTP Range |
| Backend em desenvolvimento | `start:dev` iniciou; alteração de timestamp no código do container acionou reinício automático bem-sucedido |
| Frontend em desenvolvimento | Vite carregou biblioteca pela API; navegador registrou conexão HMR e atualização de `styles.css` |
| Encerramento | Worker e Nginx com saída 0; API com saída 143 (SIGTERM); sem timeout de parada |
| Limpeza | Pilha `mini-s3-v5-test` e dados temporários removidos; Vite de validação encerrado |

As verificações locais de tipos, lint, testes unitários e builds foram executadas em 08/10. A construção Docker completa, integrações, smoke, navegador, desenvolvimento e encerramento foram concluídos em 09/10.

## Escopo e limites

O bloqueio anterior por falta de espaço/memória foi superado: as imagens finais foram construídas e executadas. Nenhum deploy foi realizado. O workflow está configurado para PRs destinados à `main`, mas sua execução no GitHub depende de publicar o projeto em um repositório; a pasta atual não contém `.git`.

O worker, PostgreSQL, Redis e MinIO de produção não foram acessados. A configuração de teste criada não usa o `.env` da aplicação nem volumes locais da V4.

O teste de navegador usou um vídeo sintético da suíte V4 e portas temporárias restritas a loopback. Foram observados `playing`, `seeking` e `seeked`, três qualidades HLS disponíveis e respostas 206 no monitor do modo original. Isso valida o navegador testado, não uma matriz de codecs/dispositivos. O encerramento foi exercitado com o worker ocioso; não simula interrupção durante transcodificação longa.

O hot reload foi verificado sem alterar o conteúdo dos arquivos: apenas timestamps de uma cópia de `src/main.ts` dentro do container e de `apps/web/src/styles.css`. A biblioteca de desenvolvimento carregou o objeto pela API com CORS configurado para sua origem temporária.

## Como repetir a validação automatizada

Usar Node 22 e Docker com espaço livre para as imagens:

```sh
npm run build
docker compose -f compose.test.yaml build
docker compose -f compose.test.yaml run --rm tests
docker compose -f compose.test.yaml down --volumes --remove-orphans
```

O runner de integração executa todos os testes reais existentes e, em seguida, `scripts/production-smoke.cjs`. Esse script verifica SPA, assets, rotas do cliente original, upload/download, `206`, `416` e exclusão através do proxy de produção.

Para preparação e comandos de desenvolvimento/produção, consulte [V5-DEPLOYMENT.md](V5-DEPLOYMENT.md). Endereços, credenciais, TLS e controle de acesso do ambiente real continuam sob configuração da implantação.
