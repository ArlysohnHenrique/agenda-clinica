import type { ClinicSettings, WaPrefKey } from '@/types';

type ClinicFlag = 'waBooked' | 'waReminder24h' | 'waReminder2h' | 'waCanceled' | 'waBirthday';

/** Mensagens automáticas do WhatsApp, na ordem em que aparecem nas telas. */
export const WA_MESSAGES: { key: WaPrefKey; clinicField: ClinicFlag; label: string; hint: string; example: string }[] = [
  {
    key: 'booked',
    clinicField: 'waBooked',
    label: 'Confirmação do agendamento',
    hint: 'Logo depois de marcar, pela equipe ou pelo site.',
    example: 'Olá, Ana! Sua sessão com Dra. Paula está marcada para *quinta-feira, 05/12 às 14:30*.',
  },
  {
    key: 'reminder24h',
    clinicField: 'waReminder24h',
    label: 'Lembrete 24 horas antes',
    hint: 'O paciente responde 1 (confirmar), 2 (cancelar) ou 3 (remarcar) e a agenda muda sozinha.',
    example:
      'Olá, Ana! Passando para lembrar da sua sessão com Dra. Paula *amanhã (quinta-feira, 05/12) às 14:30*.\n\nResponda com o número:\n*1* - Confirmar presença\n*2* - Cancelar\n*3* - Remarcar',
  },
  {
    key: 'reminder2h',
    clinicField: 'waReminder2h',
    label: 'Lembrete 2 horas antes',
    hint: 'Na sessão online, vai com o link da sala do Meet.',
    example: 'Olá, Ana! Sua sessão com Dra. Paula começa *hoje às 14:30*.\n\nSessão online. Link da sala:\nhttps://meet.google.com/abc-defg-hij',
  },
  {
    key: 'canceled',
    clinicField: 'waCanceled',
    label: 'Aviso de cancelamento ou mudança de horário',
    hint: 'Quando a clínica cancela ou remarca a sessão.',
    example: 'Olá, Ana! Sua sessão com Dra. Paula mudou de horário. Novo horário: *sexta-feira, 06/12 às 10:00*.',
  },
  {
    key: 'birthday',
    clinicField: 'waBirthday',
    label: 'Parabéns no aniversário',
    hint: 'A partir das 9h, para quem tem a data de nascimento no cadastro.',
    example: 'Feliz aniversário, Ana! 🎉 Toda a equipe da Clínica Bem Viver deseja um novo ano com muita saúde, leveza e boas conquistas.',
  },
];

export const clinicSends = (clinic: ClinicSettings, key: WaPrefKey) => clinic[WA_MESSAGES.find((m) => m.key === key)!.clinicField];
