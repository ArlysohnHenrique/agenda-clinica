# Clínica: sistema de gestão de consultórios

Sistema web para clínicas e consultórios: agenda, pacientes, prontuário eletrônico, financeiro, agendamento online, lembretes por WhatsApp e ferramentas de LGPD.
Foi inspirado nas funcionalidades públicas do consultorio.me, mas tem layout e código próprios.

## Demonstração online

**https://agenda-clinica-production-33b706b5.up.railway.app**

| E-mail | Senha |
| --- | --- |
| `demo@agenda-clinica.demo` | `demonstracao2026` |

A conta de demonstração é uma clínica fictícia (Clínica Bem Viver) com agenda das últimas e das próximas duas semanas, pacientes, prontuário, financeiro e a página pública de agendamento em [/agendar/demo-bem-viver](https://agenda-clinica-production-33b706b5.up.railway.app/agendar/demo-bem-viver). Todos os dados são fictícios e podem ser apagados a qualquer momento. Por ser pública, essa conta não troca a senha nem conecta uma conta Google. **Não cadastre dados reais nela.**

Quem abre o endereço principal sem estar logado vê a página de apresentação (`/conheca`), com o botão **Ver demonstração**, que já abre o login com essa conta preenchida.

```
projeto/
├── backend/   API em NestJS + Prisma + PostgreSQL (TypeScript)
├── frontend/  Aplicação web em React + Vite + Tailwind (TypeScript)
├── .github/workflows/ci.yml  Testes e build automáticos no GitHub
└── docker-compose.yml  Banco PostgreSQL para desenvolvimento
```

## O que já funciona (versão 0.2)

| Módulo | Recursos |
|---|---|
| **Conta** | Cadastro da clínica (o primeiro usuário vira administrador), login, logout e troca de senha |
| **Painel** | Resumo do dia, números do período, agenda de hoje, pedidos do site para aprovar, **Acontecendo agora** (questionário respondido, pagamento aprovado e aniversários) e **recebido no mês** com os últimos 6 meses (administrador e recepção) |
| **Aparência** | Dois temas com menu lateral, escolhidos por pessoa em Configurações → Minha conta: **Azul Clínico** (padrão) e **Sálvia**. Busca de paciente no menu (atalho Ctrl+K) |
| **Equipe** | Membros com perfil (Administrador, Profissional ou Recepção), especialidade e cor na agenda; desativar acesso |
| **Pacientes** | Cadastro com validação de CPF, busca, arquivamento e **ficha do paciente** com abas (atendimentos, prontuário, financeiro, privacidade) |
| **Agenda** | Dia e semana, filtro por profissional, valor do atendimento, situação (agendado, confirmado, atendido, cancelado, faltou) e bloqueio de conflito |
| **Prontuário** | Registros por paciente, vinculados ou não a um atendimento, **criptografados (AES-256-GCM)**, imutáveis e visíveis só para quem escreveu |
| **Financeiro** | Recebimentos e despesas, cancelamento com histórico, **recibo com valor por extenso** (imprimir ou salvar em PDF), resumo do mês por forma de pagamento e por profissional, faltas, cancelamentos e taxa de comparecimento |
| **Pagamento online** | Botão **Cobrar pelo WhatsApp** no atendimento: o paciente paga por **PIX ou cartão** (Mercado Pago), a receita e a taxa entram sozinhas no financeiro e o atendimento passa de *A receber* para *Pago*; repasse opcional da taxa ao paciente. **Valor da sessão por paciente**, **mensalidade** (as sessões do mês cobradas sozinhas no dia escolhido) e **pacotes de sessões** pagos antes, renovados sozinhos na última sessão |
| **Agendamento online** | Página pública `/agendar/<endereço>` em que o paciente escolhe profissional, dia e horário livre, com consentimento LGPD e proteção contra robôs |
| **Horários** | Grade semanal de atendimento por profissional (base do agendamento online) |
| **WhatsApp** | **Mensagens** pelo WhatsApp próprio do sistema (QR Code, sem custo por mensagem): confirmação do agendamento, lembretes 24h e 2h antes, aviso de cancelamento ou mudança de horário, **cobrança automática** (link de pagamento) e parabéns no aniversário, com **textos editáveis** no painel da plataforma. O paciente responde **1** (confirma), **2** (cancela) ou **3** (pede para remarcar) e a agenda muda sozinha. Alternativa: API oficial da Meta (um lembrete, pago por mensagem) |
| **Google Agenda** | Link de calendário por profissional para assinar no Google Agenda, Outlook ou iPhone |
| **LGPD** | Consentimento registrado com data, autorização de WhatsApp, exportação dos dados do paciente, anonimização e retenção automática de registros técnicos |
| **Qualidade** | 53 testes unitários, teste de ponta a ponta das regras de segurança e CI no GitHub Actions |

### Perfis de acesso

| Perfil | Pode fazer |
|---|---|
| Administrador | Tudo: equipe, clínica, financeiro completo, exportação e anonimização; o **próprio** prontuário |
| Profissional | Ver e gerenciar **apenas a própria agenda**; cadastrar pacientes; o **próprio** prontuário |
| Recepção | Agendar para todos, cadastrar pacientes e registrar recebimentos; **sem acesso ao prontuário** |

**Regra do prontuário:** cada profissional lê só os registros que escreveu, e nem o administrador lê os dos outros. Os registros não podem ser editados nem apagados: para corrigir, escreve-se um novo registro. Se a clínica quiser outra regra (por exemplo, compartilhar o prontuário entre profissionais que atendem o mesmo paciente), a mudança fica em `backend/src/records/records.service.ts`.

As permissões são garantidas **no backend**. O frontend só esconde o que a pessoa não pode usar.

## Segurança

- **Senhas** com Argon2id (algoritmo recomendado pela OWASP) e regra mínima de 10 caracteres com letras e números.
- **Sessão em cookies httpOnly + Secure + SameSite=Strict.** O JavaScript da página não consegue ler o token, o que reduz o impacto de XSS.
- **Token de acesso curto (15 min)** ligado a uma sessão no banco. Logout, troca de senha ou desativação do usuário cortam o acesso na hora.
- **Refresh token rotativo**: cada renovação gera um token novo. Se um token antigo for reutilizado, o sistema entende como roubo e encerra todas as sessões do usuário.
- **Proteção contra força bruta**: limite de tentativas por IP (5 logins por minuto) e bloqueio de 15 minutos após 5 senhas erradas **no mesmo e-mail e IP**. Quem erra é que fica bloqueado, não o dono da conta: ninguém consegue travar o login de outra pessoa. Tentativas espalhadas por muitos IPs bloqueiam o e-mail depois de 100 senhas erradas em uma hora.
- **Mensagem de login genérica** e tempo de resposta constante, para não revelar quais e-mails estão cadastrados.
- **Confirmação de e-mail no cadastro** (com o envio de e-mail ligado): a conta só entra depois de abrir o link, e a tela de cadastro responde igual exista o e-mail ou não. Quem já tem conta recebe um aviso por e-mail em vez do link. Cadastros nunca confirmados são apagados em 7 dias.
- **CSRF**: cookies SameSite=Strict, mais o cabeçalho obrigatório `X-Requested-With` e CORS restrito ao domínio do frontend.
- **Isolamento entre clínicas**: toda consulta ao banco é filtrada pela clínica do usuário logado, então uma clínica nunca enxerga dados de outra.
- **Validação rigorosa** de toda entrada. Campos não previstos fazem a requisição ser recusada.
- **Cabeçalhos de segurança** com Helmet, limite de 100 KB no corpo das requisições e erros sem detalhes internos.
- **Auditoria** de login, criação, alteração, visualização de paciente e arquivamento, registrando quem fez, quando e de qual IP (útil para a LGPD).
- **Agendamento sem conflito mesmo com acessos simultâneos**, graças a transações serializáveis no PostgreSQL.
- **Configuração validada ao iniciar**: a API não sobe com segredos fracos ou ausentes.
- **Prontuário criptografado** com AES-256-GCM e chave própria (`RECORDS_ENCRYPTION_KEY`). Mesmo com acesso ao banco, o texto não pode ser lido sem a chave, e qualquer adulteração é detectada.
- **Conexão com Google e Mercado Pago presa ao navegador** de quem clicou em "Conectar" (cookie com o `state`): um link de autorização repassado a outra pessoa não liga a conta dela à clínica de quem enviou.
- **Rotas públicas protegidas**: o agendamento online e o link de calendário têm limite de requisições (no agendamento, também até 30 marcações por hora por clínica e 3 em aberto por telefone, contra robôs que trocam de IP), não expõem dados de outros pacientes e usam um campo invisível que pega robôs. O link de calendário usa um token aleatório (só o hash fica no banco), mostra apenas as iniciais do paciente e pode ser revogado.

## Como rodar no Windows

### 1. Instale

- [Node.js 22 LTS](https://nodejs.org)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), para rodar o PostgreSQL. Se preferir, instale o PostgreSQL direto e ajuste a `DATABASE_URL`.

### 2. Suba o banco

```powershell
cd C:\projeto
docker compose up -d
```

### 3. Backend

```powershell
cd C:\projeto\backend
copy .env.example .env
```

Abra o `.env` e preencha:

- `JWT_ACCESS_SECRET` e `JWT_REFRESH_SECRET`, com valores diferentes. Para gerar cada um:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  ```
- `RECORDS_ENCRYPTION_KEY`, a chave do prontuário:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
  > **Guarde uma cópia desta chave em local seguro** (por exemplo, um gerenciador de senhas). Sem ela, os registros de prontuário não podem mais ser lidos.

Depois:

```powershell
npm install
npx prisma migrate dev
npm run start:dev
```

A API sobe em `http://localhost:3000/api` (teste em `/api/health`).

Para criar dados de demonstração (opcional):

```powershell
$env:SEED_ADMIN_PASSWORD="EscolhaUmaSenha123"; npm run prisma:seed
```

O login fica `admin@demo.local` com a senha que você escolheu. A demonstração já vem com horários de atendimento e a página pública em `http://localhost:5173/agendar/demo`.

### 4. Frontend

Em outro terminal:

```powershell
cd C:\projeto\frontend
npm install
npm run dev
```

Acesse `http://localhost:5173` e cadastre sua clínica.

> Em desenvolvimento, o Vite repassa `/api` para o backend, então frontend e API ficam na mesma origem.

### 5. Testes

```powershell
cd C:\projeto\backend
npm test                 # testes unitários
npm run test:e2e         # testes de segurança de ponta a ponta (use um banco de TESTE)

cd C:\projeto\frontend
npm test
```

Para o `test:e2e`, crie um banco separado (por exemplo `clinica_test`), aponte o `DATABASE_URL` para ele e rode `npx prisma db push` antes. **Nunca rode os testes no banco de produção**, porque eles criam dados.

Se o projeto estiver no GitHub, o arquivo `.github/workflows/ci.yml` roda tudo isso automaticamente a cada envio de código.

## Configurações opcionais

Tudo fica no menu **Configurações**, em abas: Minha conta, Documentos, Horários, Agendamento online, WhatsApp, Google, Pagamentos e Clínica. Cada perfil vê só as suas (a recepção vê só Minha conta).

### Agendamento online

1. Em **Configurações → Horários** (o administrador escolhe o profissional), cadastre os horários semanais de cada profissional.
2. Em **Configurações → Agendamento online**, escolha o endereço da página e clique em **Ativar**.
3. Divulgue o link (Instagram, Google Meu Negócio, WhatsApp). Os agendamentos aparecem na agenda marcados como "Marcado pela internet".
4. Cada profissional preenche, em **Configurações → Agendamento online → WhatsApp para os avisos**, o celular em que recebe pelo WhatsApp do sistema o aviso de cada agendamento feito pelo site (o administrador preenche o de todos na mesma aba).

Regras atuais: antecedência mínima de 2 horas e até 60 dias à frente (constantes em `backend/src/booking/booking.service.ts`).

### Lembretes automáticos por WhatsApp

Nada abre o WhatsApp de quem usa o sistema: tudo sai pelo WhatsApp do sistema, inclusive os botões do agendamento (**Enviar lembrete pelo WhatsApp**, **Enviar link pelo WhatsApp** da sala do Meet e **Cobrar pelo WhatsApp**). Quando não dá para enviar (WhatsApp desconectado, paciente não autorizou, plano Gratuito), a tela mostra o motivo e permite copiar o link.

#### WhatsApp próprio do sistema (recomendado, sem custo por mensagem)

A API conecta um número de WhatsApp comum, como o WhatsApp Web (biblioteca Baileys, embutida; sem serviço extra). A sessão fica criptografada no banco, então a conexão continua depois de cada publicação.

1. Separe um **chip só para o sistema** e use o número normalmente por alguns dias antes de ligar os envios.
2. No **Painel da plataforma → WhatsApp**, clique em **Conectar WhatsApp** e leia o QR Code no celular (*Aparelhos conectados → Conectar um aparelho*).
3. Cada clínica liga em **Configurações → WhatsApp** e escolhe quais mensagens saem. Na ficha do paciente, aba **Mensagens**, dá para abrir exceções (a escolha do paciente vale mais que a da clínica).

Como funciona:
- **Confirmação do agendamento** logo depois de marcar (equipe ou site); numa repetição, uma mensagem só.
- **Lembrete 24h antes** com as opções 1/2/3 (só se ainda não confirmou) e **lembrete 2h antes**, com o link do Meet na sessão online. Remarcou: os lembretes do novo horário saem de novo.
- **Respostas:** 1 confirma, 2 cancela (a sala do Meet é apagada) e 3 marca "Pediu para remarcar" (↻ na agenda); o paciente recebe a confirmação. Qualquer outro texto recebe, no máximo uma vez por dia, o aviso de que a conversa é automática e o WhatsApp do profissional.
- **Aniversário** a partir das 9h no fuso da clínica (desligado por padrão).
- **Envio na hora pelos botões:** cobrança (link de pagamento com os valores do PIX e do cartão), link da sala do Meet e lembrete (texto do lembrete de 24h, com as opções 1/2/3 se ainda não confirmou). Não dependem das mensagens automáticas ligadas na clínica, mas exigem plano pago e paciente que autorizou. Se não der, a tela mostra o motivo e oferece copiar o link.
- **Textos editáveis:** no **Painel da plataforma → WhatsApp → Textos das mensagens**, cada mensagem (inclusive as respostas ao 1/2/3 e o aviso de conversa automática) tem até 3 versões, com campos como `{nome}`, `{dia}`, `{hora}` e `{link_sala}` e prévia ao vivo. O sistema sorteia uma versão a cada envio. Campos obrigatórios: `{opcoes}` no lembrete de 24h e `{link_pagamento}` na cobrança. **Restaurar padrão** volta ao texto original.
- Fila no banco (`WhatsAppMessage`): tudo é conferido de novo na hora do envio; envios com intervalo de 6 a 15 s, "digitando…" antes e textos variados. Avisos presos com o WhatsApp desconectado expiram em 12 h. Histórico guardado por 90 dias.
- Só nos planos pagos, só para pacientes que autorizaram e com a clínica com os lembretes ligados.
- Rode **uma instância só** da API com o WhatsApp ligado (duas disputariam a mesma sessão).
- Risco: conexões não oficiais podem ter o número bloqueado pelo WhatsApp. Tenha um chip reserva; trocar é só conectar outro número pelo QR Code.

#### API oficial da Meta (alternativa, paga por mensagem)

Envia um lembrete só, por modelo aprovado:

1. Crie o app e o número no painel da Meta for Developers e gere um token de acesso permanente.
2. Crie um **modelo de mensagem** e aguarde a aprovação. O corpo deve ter 4 variáveis, nesta ordem: `{{1}}` primeiro nome, `{{2}}` data, `{{3}}` hora e `{{4}}` nome da clínica. Exemplo: *"Olá, {{1}}! Lembramos do seu atendimento em {{2}} às {{3}} na {{4}}."*
3. No `.env` do backend, preencha `WHATSAPP_PROVIDER=meta`, `WHATSAPP_API_VERSION`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_TEMPLATE_NAME`.
4. Em **Configurações → WhatsApp**, ative o envio.

O sistema verifica a cada 10 minutos e manda o lembrete `REMINDER_HOURS_BEFORE` horas antes (padrão: 24), **só para pacientes que autorizaram** receber mensagens.

### Google Agenda

Cada profissional, em **Configurações → Google**, gera um link e o adiciona no Google Agenda em *Outras agendas → Do URL*. A sincronização é de mão única (do sistema para o Google), e o Google atualiza assinaturas periodicamente, então mudanças podem levar algumas horas para aparecer. Em produção, defina `PUBLIC_API_URL` com o endereço público da API.

### Documentos psicológicos (Resolução CFP nº 06/2019) e prontuário

Em **Configurações → Documentos**, cada profissional preenche nome nos documentos, conselho (CRP), número, UF, telefone, endereço, cidade, logo e assinatura digitalizada (PNG/JPG/WebP, reduzidos no navegador e guardados no banco). Na ficha do paciente, **Documentos** abre a declaração, o atestado psicológico, o relatório psicológico, o laudo psicológico ou o parecer psicológico, com os itens que a Resolução CFP nº 06/2019 pede em cada um, já com cabeçalho, data por extenso, assinatura e rodapé, pronto para imprimir ou salvar em PDF. Ao imprimir, uma cópia vai para o prontuário (opcional).

No **prontuário**, cada registro tem um tipo, seguindo o registro documental da Resolução CFP nº 01/2009: anamnese (com roteiro pronto), evolução da sessão, encaminhamento/encerramento, documento emitido ou outro registro. Os registros são criptografados, só quem escreveu lê, e não podem ser alterados nem apagados. O recibo também usa o cabeçalho e a assinatura do profissional do lançamento.

A assinatura digitalizada não substitui assinatura eletrônica qualificada (ICP-Brasil), exigida em receitas de controle especial e documentos enviados apenas em formato digital.

### Videochamada pelo Google Meet

Atendimentos marcados como **videochamada** ganham uma sala do Meet exclusiva, criada no Google Agenda do profissional, e um botão que abre o WhatsApp com a mensagem e o link para o paciente (no Início, em "Próximo atendimento", e na janela do atendimento).

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto e ative a **Google Calendar API**.
2. Configure a **tela de consentimento OAuth** (tipo Externo). Enquanto estiver em modo *Teste*, só os e-mails cadastrados como usuários de teste podem conectar (até 100), e a conexão expira a cada 7 dias.
3. Crie um **ID do cliente OAuth** do tipo *Aplicativo da Web* com o URI de redirecionamento `<PUBLIC_API_URL>/google/callback` (ex.: `http://localhost:3000/api/google/callback`).
4. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env` (ou nas variáveis do Railway).
5. Cada profissional conecta a própria conta em **Configurações → Google → Videochamada pelo Google Meet**.

O sistema não convida o paciente pelo Google: o evento leva só as iniciais, e o paciente pede para entrar na sala. Remarcar atualiza o horário do evento; cancelar, desmarcar a videochamada ou trocar o profissional apaga a sala.

### Pagamento online (PIX e cartão pelo Mercado Pago)

**Com o botão "Conectar com Mercado Pago" (recomendado).** Quem hospeda o sistema faz isto uma vez:

1. No [painel de desenvolvedor do Mercado Pago](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação do sistema (Pagamentos online, Checkout Pro) e cadastre a URL de redirecionamento `<PUBLIC_API_URL>/mercadopago/callback`.
2. Preencha `MERCADOPAGO_CLIENT_ID` e `MERCADOPAGO_CLIENT_SECRET` no `.env` (ou nas variáveis do Railway), com o *Client ID* e o *Client Secret* dessa aplicação.

Depois disso, o administrador de cada clínica clica em **Configurações → Pagamentos → Conectar com Mercado Pago**, entra na conta da clínica e autoriza. As credenciais ficam criptografadas, e uma rotina diária as renova antes de vencerem (o Mercado Pago dá 180 dias por vez).

**Colando o Access Token (alternativa, em "Avançado").** A clínica cria a própria aplicação no painel do Mercado Pago e cola o **Access Token** na mesma tela. Com a credencial de teste (`TEST-...`) dá para experimentar sem dinheiro de verdade. Opcional: em *Webhooks*, copie a **assinatura secreta** e cole junto, para o sistema conferir a assinatura de cada aviso.

No atendimento com valor, **Cobrar pelo WhatsApp** gera o link `/pagar/<código>` e o sistema o manda ao paciente pelo WhatsApp do sistema (se não der, mostra o motivo e oferece copiar o link). O paciente escolhe PIX ou cartão e paga no Mercado Pago. O aviso de pagamento chega em `<PUBLIC_API_URL>/public/payments/mercadopago/<clínica>`, e o sistema **sempre consulta o pagamento na API do Mercado Pago** antes de dar baixa (um aviso falso não lança nada). Avisos repetidos não duplicam o lançamento. Com o repasse ligado, o valor de cada forma inclui a taxa (ex.: sessão de R$ 200,00 → R$ 202,00 no PIX e R$ 210,49 no cartão, com 0,99% e 4,98%). Estornos e contestações ainda não são tratados automaticamente.

### Cobrança do paciente: valor da sessão, mensalidade e pacotes

Na ficha do paciente, aba **Cobrança**:

- **Valor da sessão:** preenche sozinho o valor ao agendar o paciente (pela tela ou pela API, quando o valor não é informado).
- **Por sessão** (padrão): cada sessão é cobrada sozinha, como antes.
- **Mensalidade:** no dia escolhido (1 a 28), a partir das 9h, o sistema junta as sessões do mês (marcadas, realizadas e faltas; canceladas não entram), mais as do mês anterior que ficaram sem cobrança, e manda **um link só** pelo WhatsApp (texto "Cobrança da mensalidade", editável no painel). Sessão cancelada depois do envio sai da cobrança e o valor do link diminui. Ao pagar, cada sessão recebe a sua parte no financeiro e fica *Paga*. O botão **Cobrar mensalidade agora** faz o mesmo na hora (e junta sessões novas à mensalidade em aberto). Se a rotina não rodar no dia, ainda cobra até 3 dias depois; uma mensalidade por mês.
- **Pacote:** a equipe cria um pacote (quantas sessões, valor total, profissional) e pode mandar a cobrança na hora. As sessões marcadas entram nele em ordem; **falta usa uma sessão, cancelamento devolve**. Sessão de pacote não é cobrada sozinha (etiqueta *Pacote pago* ou *Pacote a pagar*). Quando a última sessão do pacote acontece, o sistema cria um pacote igual e manda a cobrança pelo WhatsApp (texto "Cobrança do pacote de sessões"); dá para desligar a renovação por pacote. **Registrar pagamento** (administrador e recepção) dá baixa em dinheiro, transferência etc., com ou sem link enviado.
- **Financeiro → Mensalidades e pacotes:** tudo o que foi cobrado nos últimos 60 dias (inclusive o que o sistema mandou sozinho) e quanto falta receber.

Sem Mercado Pago conectado, os pacotes funcionam e o pagamento é registrado à mão; a mensalidade automática precisa do Mercado Pago. Os links contam no limite diário de cobranças do plano Gratuito.

### Formulários do paciente: anamnese, PHQ-9 e GAD-7

Na ficha do paciente, aba **Formulários** (profissional e administrador):

- O profissional escolhe **Ficha de anamnese** (perguntas abertas; só o motivo da procura é obrigatório), **PHQ-9** (sintomas depressivos, 0 a 27) ou **GAD-7** (ansiedade, 0 a 21) e manda o link pelo WhatsApp do sistema (texto "Formulário para o paciente", editável no painel) ou copia o link para mandar por onde quiser. O link vale 14 dias e aceita uma resposta só; dá para reenviar ou cancelar enquanto não foi respondido.
- O paciente abre `/formulario/<link>`, responde pelo celular e as respostas viram um registro no **prontuário do profissional que enviou** (criptografado; tipo *Anamnese* ou *Escala*). Nas escalas, o sistema calcula a pontuação e a faixa (mínima, leve, moderada, moderadamente grave, grave).
- PHQ-9 com o item 9 (pensamentos de se ferir) acima de zero: aviso em vermelho para o profissional, e o paciente vê na hora os contatos do CVV (188) e do SAMU (192).
- Mesma regra do prontuário: cada profissional vê só os formulários que enviou; nem o administrador vê os de outro profissional, e a recepção não tem acesso.

### Agenda online completa: aprovação, bloqueios, lista de espera e link do paciente

- **Aprovar os pedidos do site**: cada profissional liga em *Configurações > Agendamento online* (o administrador liga para cada profissional na mesma aba). O pedido fica como **Aguardando aprovação** e reserva o horário; aparece no início e na agenda (borda roxa tracejada) com os botões **Aprovar** e **Recusar**. O paciente recebe a resposta pelo WhatsApp do sistema. Sem resposta até 2 horas antes, o pedido é cancelado sozinho e o paciente é avisado. O pagamento só é pedido depois da aprovação.
- **Bloqueios** (botão na agenda): férias, feriados, cursos. Valem para um profissional ou para a clínica toda. Tiram os horários do site e impedem sessões novas no período; as sessões já marcadas continuam e são listadas para a equipe remarcar.
- **Lista de espera** (botão na agenda): quando uma sessão do profissional é cancelada com mais de 2 horas de antecedência, todos da lista dele recebem o horário pelo WhatsApp (no máximo 3 avisos por dia por paciente). Quem marcar primeiro pelo link fica com o horário e sai da lista.
- **Link do paciente** (botão na ficha): página `/paciente/<link>`, sem senha, mandada pelo WhatsApp ou copiada. O paciente vê as próximas sessões, entra na sala do Meet, paga, remarca ou cancela até 24 horas antes, responde formulários e pega horários da lista de espera. **Gerar novo link** desativa o anterior. O link também vai na confirmação da aprovação e nos avisos da lista de espera.

### Confirmação de e-mail no cadastro (Brevo)

Sem configuração, o cadastro entra direto, como antes. Para pedir a confirmação do e-mail:

1. Crie uma conta gratuita na [Brevo](https://www.brevo.com) (300 e-mails por dia, sem precisar de domínio próprio).
2. Em **Remetentes, domínios e IPs dedicados → Remetentes**, adicione o e-mail que vai aparecer como remetente e confirme pelo link que a Brevo envia.
3. Em **SMTP e API → Chaves de API**, gere uma chave.
4. Defina `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY=<a chave>` e `EMAIL_FROM=<o remetente confirmado>` no `.env` (ou nas variáveis do Railway).

Para desenvolver sem enviar nada, use `EMAIL_PROVIDER=log`: o e-mail, com o link, aparece no log da API. Remetentes gratuitos (Gmail, Outlook) sem domínio próprio podem cair no spam; com um domínio, autentique-o na Brevo (SPF e DKIM) e use um remetente dele.

## Painel da plataforma (/plataforma)

Área só para quem administra o sistema (não para as clínicas):

- **Acesso:** e-mails da variável `PLATFORM_ADMIN_EMAILS` (separados por vírgula, definida só no Railway) **e** o código de um app autenticador (Google Authenticator, Microsoft Authenticator, Authy). No primeiro acesso, o painel mostra um QR code para ativar. Depois do código, fica liberado por 30 minutos. Quem não está na lista nem vê o painel.
- **Visão geral:** clínicas, contas, pacientes (só a contagem), atendimentos, pagamentos online, planos, novas clínicas por mês e uso dos recursos. A clínica de demonstração não entra nos números.
- **Clínicas e planos:** busca por nome, endereço ou e-mail; detalhe com usuários (último acesso, bloqueios, e-mail confirmado) e números; troca do plano (Gratuito, Profissional, Clínica), com ciclo mensal ou anual e data de vencimento.
- **Cadastro de teste:** no detalhe da clínica, "Cadastro de teste" tira a clínica de todos os números do painel (a conta continua funcionando). A clínica de demonstração já fica fora sozinha.
- **Preços:** valor mensal e anual dos planos Profissional e Clínica, e se a taxa do Mercado Pago (PIX e cartão, em %) é repassada a quem assina. Vale para as próximas cobranças. Na mesma aba ficam os limites dos planos e os dias de teste grátis.
- **Configurações:** chaves do Google, Mercado Pago (inclusive o Access Token da plataforma, para as assinaturas), Brevo e WhatsApp, contas de demonstração e retenção da auditoria. O valor salvo no painel vale no lugar da variável do Railway, na hora, criptografado no banco; segredos nunca aparecem inteiros. Chaves centrais (banco, login, criptografia do prontuário, a própria lista de administradores) só mudam no Railway.
- **Governança:** senhas erradas, contas bloqueadas, suspeitas de sessão roubada, consentimento LGPD, exportações e anonimizações, retenção da auditoria, administradores com 2FA (um pode redefinir o do outro) e a trilha de tudo o que foi feito no painel.

O painel nunca mostra nome, CPF, contato ou prontuário de pacientes.

### Assinatura (tela "Assinatura" do administrador da clínica)

A clínica escolhe o plano e o ciclo e paga por PIX ou cartão no Mercado Pago **da plataforma** (Access Token definido no painel, em Configurações). Quando o Mercado Pago avisa que o pagamento foi aprovado, o sistema confere o pagamento na API e ativa o plano na hora: 1 mês ou 1 ano. Renovar antes de vencer soma ao período atual; plano vencido volta a valer como Gratuito. Não há cobrança recorrente automática: cada período é pago de novo pela mesma tela.

### Limites dos planos

Valores padrão (todos mudam no painel, aba Preços):

| Plano | Profissionais | Recepção | Pacientes ativos | Cobrança por link | Salas do Meet | Lembretes por WhatsApp |
| --- | --- | --- | --- | --- | --- | --- |
| Gratuito | 1 | nenhuma | 8 (arquivados não contam) | 4 por dia | 4 por dia | não |
| Profissional | 1 | 1 | sem limite | sem limite | sem limite | sim |
| Clínica | até 10 | sem limite | sem limite | sem limite | sem limite | sim |

Agendamento online vale em todos. Avisos na tela: janela de boas-vindas com comemoração ao ganhar o teste grátis, janela de fim do teste com convite para assinar, faixa quando o teste ou o plano está acabando e quando os pacientes chegam ao limite, e janela "Ver planos" quando uma ação esbarra no limite. Conta nova ganha 7 dias do Profissional e depois passa ao Gratuito. Os limites só travam o que é novo (cadastrar ou desarquivar paciente, adicionar ou reativar pessoa da equipe, criar cobrança, ligar lembretes): nada existente é bloqueado, escondido ou apagado. Pela página pública, se o limite de pacientes acabou, a pessoa vê que a agenda não está recebendo pacientes novos e a consulta não é marcada. A clínica de demonstração não tem limites.

## LGPD: o que o sistema faz e o que depende da clínica

O sistema oferece:

- **Consentimento** com data registrada (no cadastro ou no agendamento online) e autorização separada para WhatsApp.
- **Acesso e portabilidade**: na ficha do paciente, aba *Privacidade*, o administrador baixa um arquivo com todos os dados cadastrais, atendimentos e pagamentos.
- **Eliminação**: anonimização dos dados pessoais e cancelamento de atendimentos futuros. Fica **bloqueada para pacientes com prontuário**, porque a Lei 13.787/2018 (art. 6º) exige guardar o prontuário por no mínimo 20 anos a partir do último registro. Conselhos profissionais podem ter regras próprias, então confirme com o seu.
- **Retenção automática** (todo dia às 03:15): apaga sessões de login vencidas há mais de 30 dias e registros de auditoria mais antigos que `AUDIT_RETENTION_DAYS` (padrão: 1825 dias). Prontuários, atendimentos e lançamentos financeiros **não** são apagados automaticamente.
- **Trilha de auditoria** de acessos e alterações.

Fica a cargo da clínica, com orientação jurídica: política de privacidade e termo de consentimento, prazos de guarda de documentos financeiros e fiscais, nomeação de encarregado (DPO) e contrato com os fornecedores de hospedagem.

## Hospedagem com custo baixo

O custo de hospedagem é praticamente o mesmo entre NestJS e Express, porque os dois são Node.js. O que muda o preço é **onde** você hospeda.

Sugestão para começar gastando pouco:

| Parte | Onde | Custo aproximado |
|---|---|---|
| Frontend (arquivos estáticos) | Cloudflare Pages, Netlify ou Vercel | plano gratuito |
| API + PostgreSQL | Railway (plano Hobby) | a partir de US$ 5/mês, com créditos de uso incluídos |
| Domínio próprio | Registro.br (.com.br) | anuidade do domínio |

Alternativas: Render (cerca de US$ 7/mês pela API e um valor parecido pelo banco) ou uma VPS própria rodando o `Dockerfile`. Confira sempre os preços atuais no site de cada serviço, porque eles mudam.

**Importante:** use o **mesmo domínio** para os dois, por exemplo `app.suaclinica.com.br` (frontend) e `api.suaclinica.com.br` (API). Os cookies de sessão são `SameSite=Strict`, e domínios diferentes como `*.vercel.app` e `*.railway.app` bloqueariam o login. No frontend, defina `VITE_API_URL=https://api.suaclinica.com.br/api` no build. No backend, defina `FRONTEND_URL=https://app.suaclinica.com.br` e `NODE_ENV=production`.

### Serviço único no Railway (sem domínio próprio)

O `Dockerfile` da raiz gera uma imagem só, em que a API também entrega o site. Como tudo fica no mesmo endereço (`https://<nome>.up.railway.app`), os cookies funcionam sem domínio próprio.

```powershell
npm i -g @railway/cli
railway login
cd C:\Projetos\agenda-clinica
railway up --ci        # publica a versão atual (o projeto já está vinculado)
railway logs           # acompanha o servidor
```

Variáveis do serviço no Railway: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `NODE_ENV=production`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RECORDS_ENCRYPTION_KEY`, `FRONTEND_URL` e `PUBLIC_API_URL` (o endereço do serviço, o segundo terminando em `/api`). Ao ligar um domínio próprio depois, atualize essas duas últimas. Defina também `CLIENT_IP_HEADER=x-real-ip`: no Railway, o `X-Forwarded-For` termina no IP de um servidor de borda do próprio Railway (que muda a cada requisição), e sem essa variável o limite de tentativas e o bloqueio de login não enxergam o IP de cada visitante.

O `package-lock.json` (backend e frontend) e a pasta `backend/prisma/migrations` já fazem parte do projeto: mantenha-os no git. O lockfile fixa as versões das bibliotecas (a imagem Docker usa `npm ci`), e em produção o container aplica as migrações ao iniciar. Ao mudar o `schema.prisma`, rode `npx prisma migrate dev --name descricao-da-mudanca` para gerar uma migração nova e faça commit dela.

Em produção, configure no painel da hospedagem todas as variáveis do `.env.example`, com valores próprios, e faça **backup diário do banco**. Guarde a `RECORDS_ENCRYPTION_KEY` fora do servidor também, porque sem ela o backup do prontuário não pode ser lido.


## Licença

Código publicado **apenas para portfólio e avaliação**. Todos os direitos reservados: não é permitido usar, copiar, modificar ou distribuir este projeto sem autorização por escrito do autor. Veja o arquivo [LICENSE](LICENSE).
