/**
 * Modelos das mensagens automáticas do WhatsApp (editáveis no painel da plataforma).
 * Os campos entre chaves, como {nome} e {hora}, são trocados pelos dados de cada envio.
 * Campos "bloco" (ex.: {link_sala}) viram um parágrafo inteiro, ou nada quando não se aplicam.
 */

export const TEMPLATE_KEYS = [
  'BOOKED',
  'REMINDER_24H',
  'REMINDER_2H',
  'CANCELED',
  'CANCELED_SERIES',
  'RESCHEDULED',
  'BIRTHDAY',
  'PAYMENT',
  'MEETING_LINK',
  'MONTHLY_CHARGE',
  'PACKAGE_CHARGE',
  'FORM_LINK',
  'BOOKING_PENDING',
  'BOOKING_APPROVED',
  'BOOKING_DECLINED',
  'WAITLIST_OFFER',
  'PORTAL_LINK',
  'PRO_NEW_BOOKING',
  'BOOKING_LINK',
  'REPLY_CONFIRMED',
  'REPLY_CANCELED',
  'REPLY_RESCHEDULE',
  'AUTOMATED_NOTICE',
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const MAX_VARIANTS = 3;
export const MAX_TEMPLATE_LENGTH = 1000;

export interface PlaceholderDef {
  label: string;
  /** Exemplo usado na prévia do painel. */
  example: string;
}

/** Todos os campos possíveis. Cada mensagem usa só os que fazem sentido para ela. */
export const PLACEHOLDERS = {
  nome: { label: 'Primeiro nome do paciente', example: 'Ana' },
  clinica: { label: 'Nome da clínica', example: 'Clínica Bem Viver' },
  profissional: { label: 'Nome do profissional', example: 'Dra. Paula Lima' },
  dia: { label: 'Dia da sessão ("hoje", "amanhã (quinta-feira, 05/12)" ou "quinta-feira, 05/12")', example: 'amanhã (quinta-feira, 05/12)' },
  data: { label: 'Data da sessão (dd/mm)', example: '05/12' },
  hora: { label: 'Horário da sessão', example: '14:30' },
  link_sala: { label: 'Bloco com o link da sala do Meet (só na sessão online)', example: 'Sessão online. Link da sala:\nhttps://meet.google.com/abc-defg-hij' },
  opcoes: {
    label: 'Bloco com as opções de resposta (só se o paciente ainda não confirmou)',
    example: 'Responda com o número:\n*1* - Confirmar presença\n*2* - Cancelar\n*3* - Remarcar',
  },
  proximas_sessoes: { label: 'Bloco com as próximas sessões marcadas na repetição', example: 'Também ficaram marcadas as próximas 3 sessões, no mesmo horário.' },
  contato: { label: 'Bloco com o WhatsApp da clínica (se o profissional cadastrou)', example: 'Para falar com a clínica: (32) 99958-2048' },
  telefone_clinica: { label: 'Só o WhatsApp da clínica (vazio se não houver)', example: '(32) 99958-2048' },
  link_meet: { label: 'Só o link da sala do Google Meet', example: 'https://meet.google.com/abc-defg-hij' },
  link_pagamento: { label: 'Link da página de pagamento', example: 'https://exemplo.com/pagar/abc123' },
  valores: { label: 'Bloco com os valores do PIX e do cartão', example: 'PIX: R$ 200,00\nCartão: R$ 210,49' },
  mes: { label: 'Mês da mensalidade', example: 'dezembro' },
  sessoes: { label: 'Bloco com as sessões cobradas (quantas e os dias)', example: '4 sessões: 03/12, 10/12, 17/12 e 24/12' },
  quantidade: { label: 'Quantas sessões tem o pacote', example: '4' },
  formulario: { label: 'Nome do formulário', example: 'Ficha de anamnese' },
  link_formulario: { label: 'Link para responder o formulário', example: 'https://exemplo.com/formulario/abc123' },
  link_paciente: { label: 'Link pessoal do paciente (ver, remarcar, cancelar e pagar as sessões)', example: 'https://exemplo.com/paciente/abc123' },
  link_agendamento: { label: 'Link da página de autoagendamento', example: 'https://exemplo.com/agendar/minha-clinica' },
  paciente: { label: 'Nome completo do paciente', example: 'Ana Beatriz Souza' },
  celular_paciente: { label: 'Celular do paciente', example: '(32) 99958-2048' },
  situacao: {
    label: 'Bloco com a situação: aguardando aprovação (com o link do sistema) ou como fica o pagamento',
    example: 'Pagamento: já pago pelo link. ✅',
  },
} satisfies Record<string, PlaceholderDef>;
export type Placeholder = keyof typeof PLACEHOLDERS;

const SESSION: Placeholder[] = ['nome', 'clinica', 'profissional', 'dia', 'data', 'hora', 'contato', 'telefone_clinica'];

export interface TemplateDef {
  label: string;
  description: string;
  placeholders: Placeholder[];
  defaults: string[];
  /** Campo que precisa estar no texto para a mensagem funcionar (ex.: as opções 1/2/3). */
  required?: Placeholder[];
}

const FOOTER = '_Mensagem automática · {clinica}_\n{contato}';

export const TEMPLATE_DEFS: Record<TemplateKey, TemplateDef> = {
  BOOKED: {
    label: 'Confirmação do agendamento',
    description: 'Sai logo depois de marcar a sessão (pela equipe ou pelo site).',
    placeholders: [...SESSION, 'link_sala', 'proximas_sessoes'],
    defaults: [
      `Olá, {nome}! Sua sessão com {profissional} está marcada para *{dia} às {hora}*.\n{proximas_sessoes}\n\n{link_sala}\n\n${FOOTER}`,
      `Oi, {nome}! Sua sessão com {profissional} ficou marcada para *{dia} às {hora}*.\n{proximas_sessoes}\n\n{link_sala}\n\n${FOOTER}`,
    ],
  },
  REMINDER_24H: {
    label: 'Lembrete 24 horas antes',
    description: 'Pede a confirmação. O paciente responde 1, 2 ou 3 e a agenda muda sozinha. Também é o texto do botão "Enviar lembrete" do agendamento.',
    placeholders: [...SESSION, 'link_sala', 'opcoes'],
    required: ['opcoes'],
    defaults: [
      `Olá, {nome}! Passando para lembrar da sua sessão com {profissional} *{dia} às {hora}*.\n\n{link_sala}\n\n{opcoes}\n\n${FOOTER}`,
      `Oi, {nome}! Lembrete da sua sessão com {profissional} *{dia} às {hora}*.\n\n{link_sala}\n\n{opcoes}\n\n${FOOTER}`,
      `Olá, {nome}! Só para lembrar: você tem sessão com {profissional} *{dia} às {hora}*.\n\n{link_sala}\n\n{opcoes}\n\n${FOOTER}`,
    ],
  },
  REMINDER_2H: {
    label: 'Lembrete 2 horas antes',
    description: 'Na sessão online, leva o link da sala.',
    placeholders: [...SESSION, 'link_sala', 'opcoes'],
    defaults: [
      `Olá, {nome}! Sua sessão com {profissional} começa *{dia} às {hora}*.\n\n{link_sala}\n\n{opcoes}\n\n${FOOTER}`,
      `Oi, {nome}! Daqui a pouco tem sessão com {profissional}: *{dia} às {hora}*.\n\n{link_sala}\n\n{opcoes}\n\n${FOOTER}`,
    ],
  },
  CANCELED: {
    label: 'Sessão cancelada pela clínica',
    description: 'Quando a clínica cancela uma sessão.',
    placeholders: SESSION,
    defaults: [`Olá, {nome}! A sessão de {dia} às {hora} com {profissional} foi cancelada.\nPara marcar outro horário, fale com a clínica.\n\n${FOOTER}`],
  },
  CANCELED_SERIES: {
    label: 'Repetição cancelada pela clínica',
    description: 'Quando a clínica cancela uma sessão e as seguintes da mesma repetição.',
    placeholders: SESSION,
    defaults: [
      `Olá, {nome}! A sessão de {dia} às {hora} e as seguintes desta repetição com {profissional} foram canceladas.\nPara marcar outro horário, fale com a clínica.\n\n${FOOTER}`,
    ],
  },
  RESCHEDULED: {
    label: 'Mudança de horário',
    description: 'Quando a clínica muda o horário da sessão.',
    placeholders: [...SESSION, 'link_sala'],
    defaults: [`Olá, {nome}! Sua sessão com {profissional} mudou de horário. Novo horário: *{dia} às {hora}*.\n\n{link_sala}\n\n${FOOTER}`],
  },
  BIRTHDAY: {
    label: 'Parabéns no aniversário',
    description: 'A partir das 9h, para quem tem a data de nascimento no cadastro.',
    placeholders: ['nome', 'clinica'],
    defaults: [
      'Feliz aniversário, {nome}! 🎉 Toda a equipe da {clinica} deseja um novo ano com muita saúde, leveza e boas conquistas.\n\n_Mensagem automática · {clinica}_',
      'Parabéns pelo seu dia, {nome}! 🎂 A equipe da {clinica} deseja um ano cheio de coisas boas para você.\n\n_Mensagem automática · {clinica}_',
      '{nome}, hoje o dia é seu! 🎉 Parabéns! Desejamos muita saúde e alegria neste novo ciclo. Um abraço da equipe da {clinica}.\n\n_Mensagem automática · {clinica}_',
    ],
  },
  PAYMENT: {
    label: 'Cobrança da sessão',
    description: 'Sai quando a equipe envia a cobrança (ao marcar a sessão ou pelo botão Cobrar).',
    placeholders: [...SESSION, 'link_pagamento', 'valores'],
    required: ['link_pagamento'],
    defaults: [
      `Olá, {nome}! Segue o link para pagar sua sessão de {dia} às {hora} com {profissional}:\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
      `Oi, {nome}! Aqui está o link para o pagamento da sua sessão de {dia} às {hora} com {profissional}:\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
    ],
  },
  MEETING_LINK: {
    label: 'Link da sala do Meet',
    description: 'Sai quando a equipe clica em "Enviar link da sala" numa sessão online.',
    placeholders: [...SESSION, 'link_meet'],
    required: ['link_meet'],
    defaults: [
      `Olá, {nome}! Sua sessão online com {profissional} é *{dia} às {hora}*.\n\nPara entrar, acesse:\n{link_meet}\n\nAo abrir, clique em "Pedir para participar" e aguarde: você será admitido(a) na sala.\n\n${FOOTER}`,
      `Oi, {nome}! Aqui está o link da sua sessão online com {profissional}, *{dia} às {hora}*:\n{link_meet}\n\nAo entrar, clique em "Pedir para participar" e aguarde ser admitido(a).\n\n${FOOTER}`,
    ],
  },
  MONTHLY_CHARGE: {
    label: 'Cobrança da mensalidade',
    description: 'Sai sozinha no dia da mensalidade do paciente (ou pelo botão "Cobrar mensalidade agora"), com as sessões do mês.',
    placeholders: ['nome', 'clinica', 'profissional', 'contato', 'telefone_clinica', 'mes', 'sessoes', 'link_pagamento', 'valores'],
    required: ['link_pagamento'],
    defaults: [
      `Olá, {nome}! Segue o link para pagar suas sessões de {mes} com {profissional}.\n{sessoes}\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
      `Oi, {nome}! Aqui está o link da mensalidade de {mes} das suas sessões com {profissional}.\n{sessoes}\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
    ],
  },
  PACKAGE_CHARGE: {
    label: 'Cobrança do pacote de sessões',
    description: 'Sai quando a equipe cria um pacote e, sozinha, na última sessão do pacote (renovação).',
    placeholders: ['nome', 'clinica', 'profissional', 'contato', 'telefone_clinica', 'quantidade', 'link_pagamento', 'valores'],
    required: ['link_pagamento'],
    defaults: [
      `Olá, {nome}! Segue o link para pagar o seu pacote de {quantidade} sessões com {profissional}:\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
      `Oi, {nome}! Aqui está o link do seu novo pacote de {quantidade} sessões com {profissional}:\n\n{link_pagamento}\n\n{valores}\n\n${FOOTER}`,
    ],
  },
  FORM_LINK: {
    label: 'Formulário para o paciente',
    description: 'Sai quando o profissional envia um formulário (anamnese, PHQ-9, GAD-7) na ficha do paciente. O link vale 14 dias.',
    placeholders: ['nome', 'clinica', 'profissional', 'contato', 'telefone_clinica', 'formulario', 'link_formulario'],
    required: ['link_formulario'],
    defaults: [
      `Olá, {nome}! {profissional} pediu para você responder: *{formulario}*. Leva poucos minutos e as respostas vão direto para o(a) profissional, com sigilo.\n\n{link_formulario}\n\n${FOOTER}`,
      `Oi, {nome}! Antes da próxima sessão, {profissional} pediu que você responda: *{formulario}*. As respostas são sigilosas e vão só para o(a) profissional.\n\n{link_formulario}\n\n${FOOTER}`,
    ],
  },
  BOOKING_PENDING: {
    label: 'Pedido de agendamento recebido (com aprovação)',
    description: 'Sai quando o paciente marca pelo site com um profissional que aprova antes. O horário fica reservado até a resposta.',
    placeholders: SESSION,
    defaults: [
      `Olá, {nome}! Recebemos o seu pedido de sessão com {profissional} para *{dia} às {hora}*. O horário fica reservado e você recebe a confirmação por aqui assim que for aprovado.\n\n${FOOTER}`,
      `Oi, {nome}! Seu pedido de horário com {profissional} (*{dia} às {hora}*) chegou. Assim que for aprovado, avisamos por aqui.\n\n${FOOTER}`,
    ],
  },
  BOOKING_APPROVED: {
    label: 'Agendamento aprovado',
    description: 'Sai quando o profissional aprova o pedido feito pelo site. Leva o link pessoal do paciente.',
    placeholders: [...SESSION, 'link_sala', 'link_paciente'],
    required: ['link_paciente'],
    defaults: [
      `Olá, {nome}! Sua sessão com {profissional} está confirmada para *{dia} às {hora}*.\n\n{link_sala}\n\nPara ver, remarcar ou pagar as suas sessões:\n{link_paciente}\n\n${FOOTER}`,
      `Oi, {nome}! Pedido aprovado: sessão com {profissional} *{dia} às {hora}*.\n\n{link_sala}\n\nSuas sessões, remarcação e pagamento:\n{link_paciente}\n\n${FOOTER}`,
    ],
  },
  BOOKING_DECLINED: {
    label: 'Pedido de agendamento não aprovado',
    description: 'Sai quando o profissional recusa o pedido ou quando ninguém responde até 2 horas antes do horário.',
    placeholders: SESSION,
    defaults: [
      `Olá, {nome}! Infelizmente não foi possível confirmar a sessão com {profissional} de {dia} às {hora}. Para marcar outro horário, fale com a clínica.\n\n${FOOTER}`,
    ],
  },
  WAITLIST_OFFER: {
    label: 'Lista de espera: horário livre',
    description: 'Sai para todos da lista de espera do profissional quando uma sessão é cancelada. Quem marcar primeiro pelo link fica com o horário.',
    placeholders: [...SESSION, 'link_paciente'],
    required: ['link_paciente'],
    defaults: [
      `Olá, {nome}! Abriu um horário com {profissional}: *{dia} às {hora}*. Se quiser, é só marcar pelo link (quem marcar primeiro fica com o horário):\n{link_paciente}\n\n${FOOTER}`,
      `Oi, {nome}! Você está na lista de espera de {profissional} e vagou um horário: *{dia} às {hora}*. Para ficar com ele, marque pelo link antes que outra pessoa marque:\n{link_paciente}\n\n${FOOTER}`,
    ],
  },
  PORTAL_LINK: {
    label: 'Link pessoal do paciente',
    description: 'Sai quando a equipe envia o link pessoal na ficha do paciente.',
    placeholders: ['nome', 'clinica', 'contato', 'telefone_clinica', 'link_paciente'],
    required: ['link_paciente'],
    defaults: [
      `Olá, {nome}! Este é o seu link pessoal da {clinica}: por ele você vê as suas sessões, remarca, cancela e paga.\n{link_paciente}\n\nNão compartilhe este link.\n\n${FOOTER}`,
    ],
  },
  PRO_NEW_BOOKING: {
    label: 'Aviso ao profissional: agendamento pelo site',
    description:
      'Vai para o WhatsApp de avisos do profissional (Configurações > Agendamento online) alguns minutos depois que o paciente marca ou pede um horário pelo site, já com a situação do pagamento.',
    placeholders: ['paciente', 'celular_paciente', 'clinica', 'profissional', 'dia', 'data', 'hora', 'situacao'],
    defaults: [
      '📅 *Novo agendamento pelo site*\n\n*{paciente}*\n{dia} às {hora}\nCelular: {celular_paciente}\n\n{situacao}\n\n_Mensagem automática · {clinica}_',
    ],
  },
  BOOKING_LINK: {
    label: 'Link do autoagendamento',
    description: 'Sai quando a equipe escolhe pacientes no botão "Link do autoagendamento" da agenda. {profissional} fica vazio quando o link é da clínica toda.',
    placeholders: ['nome', 'clinica', 'profissional', 'contato', 'telefone_clinica', 'link_agendamento'],
    required: ['link_agendamento'],
    defaults: [
      `Olá, {nome}! Você pode marcar a sua sessão na {clinica} por este link, escolhendo o dia e o horário que forem melhores para você:\n{link_agendamento}\n\n${FOOTER}`,
      `Oi, {nome}! Para agendar o seu horário na {clinica}, é só escolher pelo link:\n{link_agendamento}\n\n${FOOTER}`,
    ],
  },
  REPLY_CONFIRMED: {
    label: 'Resposta quando o paciente confirma (1)',
    description: 'Enviada depois que o paciente responde 1.',
    placeholders: SESSION,
    defaults: ['Presença confirmada! ✅ Até {dia} às {hora}.'],
  },
  REPLY_CANCELED: {
    label: 'Resposta quando o paciente cancela (2)',
    description: 'Enviada depois que o paciente responde 2.',
    placeholders: SESSION,
    defaults: ['Tudo bem, a sessão de {dia} às {hora} foi cancelada. Para marcar outro horário, fale com a clínica.\n{contato}'],
  },
  REPLY_RESCHEDULE: {
    label: 'Resposta quando o paciente quer remarcar (3)',
    description: 'Enviada depois que o paciente responde 3. A sessão continua marcada até a clínica combinar o novo horário.',
    placeholders: SESSION,
    defaults: [
      'Certo! Avisamos a clínica que você quer remarcar a sessão de {dia} às {hora}. Ela continua marcada até a clínica combinar o novo horário com você.\n{contato}',
    ],
  },
  AUTOMATED_NOTICE: {
    label: 'Aviso de conversa automática',
    description: 'Para quem escreve outra coisa (no máximo uma vez por dia).',
    placeholders: ['clinica', 'contato', 'telefone_clinica'],
    defaults: ['Esta conversa é automática e serve só para confirmar sessões (responda 1, 2 ou 3 ao lembrete).\n{contato}'],
  },
};

const FIELD = /\{([a-z_]+)\}/g;

/** Campos usados no texto que esta mensagem não conhece (erro de digitação, por exemplo). */
export function unknownPlaceholders(key: TemplateKey, text: string): string[] {
  const allowed = new Set<string>(TEMPLATE_DEFS[key].placeholders);
  return [...new Set([...text.matchAll(FIELD)].map((m) => m[1]).filter((name) => !allowed.has(name)))];
}

/** Troca os campos pelos valores e arruma as linhas que ficaram vazias (blocos que não se aplicam). */
export function renderTemplate(text: string, values: Partial<Record<Placeholder, string>>): string {
  return text
    .replace(FIELD, (match, name: string) => (name in values ? (values[name as Placeholder] ?? '') : match))
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Valores de exemplo (prévia do painel). */
export function exampleValues(): Record<Placeholder, string> {
  return Object.fromEntries(Object.entries(PLACEHOLDERS).map(([k, v]) => [k, v.example])) as Record<Placeholder, string>;
}
