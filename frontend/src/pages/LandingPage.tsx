import {
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  FileText,
  History,
  KeyRound,
  Lock,
  MessageCircle,
  Stethoscope,
  UserCheck,
  UsersRound,
  Video,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';

/** Conta pública de demonstração (também divulgada no README). */
export const DEMO_LOGIN = { email: 'demo@agenda-clinica.demo', password: 'demonstracao2026' };

const FEATURES = [
  {
    icon: CalendarCheck,
    title: 'Agenda sem conflitos',
    text: 'Agenda por profissional, sessões de 30 min ou 1 h, horários de atendimento e bloqueio de horários já ocupados.',
  },
  {
    icon: CalendarClock,
    title: 'Agendamento online',
    text: 'Link próprio para o paciente marcar a sessão, pagar na hora ou depois; você recebe o aviso no seu WhatsApp.',
  },
  {
    icon: ClipboardList,
    title: 'Prontuário psicológico',
    text: 'Anamnese com roteiro, evolução de cada sessão, encaminhamentos e encerramento, tudo em ordem cronológica.',
  },
  {
    icon: FileText,
    title: 'Documentos no padrão CFP',
    text: 'Declaração, atestado, relatório, laudo e parecer com as seções da Resolução CFP nº 06/2019, prontos para imprimir.',
  },
  {
    icon: Wallet,
    title: 'Financeiro e recibos',
    text: 'Sessões a receber, pagamentos por PIX ou cartão com baixa automática e recibo com o seu cabeçalho.',
  },
  {
    icon: Video,
    title: 'Atendimento online',
    text: 'Uma sala do Google Meet criada para cada sessão, sem link fixo compartilhado entre pacientes.',
  },
];

const SAFETY = [
  {
    icon: Lock,
    title: 'Prontuário criptografado',
    text: 'O texto dos registros é guardado cifrado no banco de dados.',
  },
  {
    icon: UserCheck,
    title: 'Sigilo entre profissionais',
    text: 'Cada psicólogo vê só os próprios registros. Recepção e administração não leem o prontuário.',
  },
  {
    icon: History,
    title: 'Registro que não se apaga',
    text: 'Registros não são editados nem excluídos: uma correção vira um novo registro, como pede o CFP.',
  },
  {
    icon: KeyRound,
    title: 'Trilha de acesso',
    text: 'Fica registrado quem acessou ou alterou cada dado do paciente.',
  },
  {
    icon: UsersRound,
    title: 'Direitos do titular (LGPD)',
    text: 'Consentimento registrado, exportação dos dados do paciente e anonimização quando ele pedir.',
  },
  {
    icon: MessageCircle,
    title: 'Agendamento discreto',
    text: 'No link público o paciente se identifica pelo CPF sem que o sistema mostre dados do cadastro a ninguém.',
  },
];

/** Página de apresentação: o que o visitante vê ao abrir o site sem estar logado. */
export function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Brand />
          <nav className="flex items-center gap-2 text-sm">
            <Link to="/login" className="rounded-lg px-3 py-2 font-medium text-slate-600 hover:bg-slate-100">
              Entrar
            </Link>
            <Link to="/cadastro" className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">
              Criar conta
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden bg-brand-900 text-white">
          <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-600/40 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-teal-400/20 blur-3xl" />
          <div className="relative mx-auto max-w-6xl px-6 py-20 sm:py-28">
            <p className="text-sm font-medium uppercase tracking-wider text-brand-200">Para psicólogos e clínicas de psicologia</p>
            <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              Agenda, prontuário e documentos do seu consultório, com o sigilo que a psicologia exige.
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-brand-100">
              Organize as sessões, receba agendamentos e pagamentos online e emita documentos no padrão da Resolução CFP nº
              06/2019, num sistema pensado para a LGPD desde o início.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link to="/cadastro" className="rounded-xl bg-white px-5 py-3 font-semibold text-brand-900 hover:bg-brand-50">
                Criar conta grátis
              </Link>
              <Link
                to="/login"
                state={{ demo: true }}
                className="rounded-xl px-5 py-3 font-semibold text-white ring-1 ring-white/40 hover:bg-white/10"
              >
                Ver demonstração
              </Link>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-20">
          <SectionTitle
            eyebrow="O dia a dia do consultório"
            title="Tudo o que a rotina clínica pede, num lugar só"
            text="Do primeiro contato do paciente ao recibo da sessão, sem planilhas nem papéis soltos."
          />
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Card key={f.title} {...f} />
            ))}
          </div>
        </section>

        <section className="bg-slate-50">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <SectionTitle
              eyebrow="Ética e LGPD"
              title="Sigilo profissional levado a sério"
              text="Dados de saúde mental são dados sensíveis. O sistema foi construído para proteger o que o paciente confia a você."
            />
            <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {SAFETY.map((f) => (
                <Card key={f.title} {...f} />
              ))}
            </div>
            <p className="mt-8 text-center text-xs text-slate-500">
              O sistema ajuda a cumprir a LGPD e as resoluções do CFP, mas a responsabilidade técnica pelos registros e documentos
              continua sendo do profissional.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-6 py-20 text-center">
          <h2 className="text-3xl font-semibold tracking-tight">Experimente agora</h2>
          <p className="mx-auto mt-4 max-w-2xl text-slate-600">
            Entre na clínica de demonstração, com agenda, pacientes e prontuário fictícios, ou crie a conta do seu consultório.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/cadastro" className="rounded-xl bg-brand-600 px-5 py-3 font-semibold text-white hover:bg-brand-700">
              Criar conta grátis
            </Link>
            <Link
              to="/login"
              state={{ demo: true }}
              className="rounded-xl px-5 py-3 font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50"
            >
              Ver demonstração
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-100">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500">
          <Brand small />
          <p>Gestão de consultórios de psicologia</p>
        </div>
      </footer>
    </div>
  );
}

function Brand({ small }: { small?: boolean }) {
  return (
    <Link to="/conheca" className="flex items-center gap-2.5">
      <span className={`grid place-items-center rounded-xl bg-brand-600 text-white ${small ? 'size-7' : 'size-9'}`}>
        <Stethoscope className={small ? 'size-4' : 'size-5'} />
      </span>
      <span className="font-semibold text-slate-900">Clínica</span>
    </Link>
  );
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-4 text-slate-600">{text}</p>
    </div>
  );
}

function Card({ icon: Icon, title, text }: { icon: typeof Lock; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-700">
        <Icon className="size-5" />
      </span>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
    </div>
  );
}
