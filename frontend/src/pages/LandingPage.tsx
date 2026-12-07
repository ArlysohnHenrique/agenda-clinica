import { clsx } from 'clsx';
import {
  ArrowRight,
  CalendarCheck,
  CalendarClock,
  Check,
  ClipboardList,
  FileText,
  History,
  KeyRound,
  Lock,
  Menu,
  MessageCircle,
  PlayCircle,
  Plus,
  ShieldCheck,
  UserCheck,
  UsersRound,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BrandIcon, BrandName } from '@/components/brand/Brand';
import { PricingSection } from '@/features/landing/PricingSection';
import { DashboardPreview, FEATURE_PREVIEWS } from '@/features/landing/previews';
import { Reveal } from '@/features/landing/Reveal';
import { usePublicPricing } from '@/lib/queries';
import { usePublicTheme } from '@/lib/usePublicTheme';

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
  { icon: Lock, title: 'Prontuário criptografado', text: 'O texto dos registros é guardado cifrado no banco de dados.' },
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
  { icon: KeyRound, title: 'Trilha de acesso', text: 'Fica registrado quem acessou ou alterou cada dado do paciente.' },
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

const FACTS = [
  { icon: FileText, title: 'Resolução CFP 06/2019', text: 'Documentos com as seções exigidas' },
  { icon: ShieldCheck, title: 'LGPD desde o início', text: 'Consentimento e direitos do titular' },
  { icon: MessageCircle, title: 'WhatsApp automático', text: 'Lembretes e confirmação 1, 2 ou 3' },
  { icon: Wallet, title: 'PIX e cartão', text: 'Pagamento online pelo Mercado Pago' },
];

const MENU = [
  { id: 'recursos', label: 'Recursos' },
  { id: 'sigilo', label: 'Sigilo e LGPD' },
  { id: 'como', label: 'Como funciona' },
  { id: 'planos', label: 'Planos' },
  { id: 'duvidas', label: 'Dúvidas' },
];

const dias = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
const GRADIENT = { background: 'var(--accent-grad)' };

/** Leva até a seção da página sem mexer no endereço (o menu fica fixo no topo). */
function goTo(e: MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Página de apresentação: o que o visitante vê ao abrir o site sem estar logado. */
export function LandingPage() {
  usePublicTheme();
  // Dias de teste grátis do Profissional (configurável no Painel da plataforma; 0 = sem teste).
  const trialDays = usePublicPricing().data?.trialDays ?? 0;

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 text-[15px] text-slate-900">
      <Header />
      <main>
        <Hero trialDays={trialDays} />
        <Facts />
        <Features />
        <Safety />
        <HowItWorks trialDays={trialDays} />
        <PricingSection />
        <Faq trialDays={trialDays} />
        <FinalCta />
      </main>
      <footer className="py-12">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-5 px-6 text-sm text-slate-600">
          <Brand small />
          <nav className="flex flex-wrap gap-[18px]" aria-label="Rodapé">
            {MENU.filter((m) => ['recursos', 'planos', 'duvidas'].includes(m.id)).map((m) => (
              <a key={m.id} href={`#${m.id}`} onClick={(e) => goTo(e, m.id)} className="hover:text-slate-900">
                {m.label}
              </a>
            ))}
            <Link to="/privacidade" className="hover:text-slate-900">
              Privacidade
            </Link>
            <Link to="/termos" className="hover:text-slate-900">
              Termos
            </Link>
            <Link to="/login" className="hover:text-slate-900">
              Entrar
            </Link>
          </nav>
          <span>Gestão de consultórios de psicologia</span>
        </div>
      </footer>
    </div>
  );
}

function Brand({ small }: { small?: boolean }) {
  return (
    <Link to="/conheca" className={clsx('flex items-center gap-2.5', small ? 'text-[17px]' : 'text-[19px]')}>
      <BrandIcon className={clsx('shadow-[0_8px_18px_-8px_rgba(18,77,85,0.7)]', small ? 'size-8' : 'size-[38px]')} />
      <BrandName />
    </Link>
  );
}

function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={clsx(
        'sticky top-0 z-30 transition-[background,box-shadow] duration-300',
        (scrolled || open) && 'bg-slate-50/90 shadow-[0_1px_0_var(--color-slate-200)] backdrop-blur-md',
      )}
    >
      <div className="mx-auto flex h-[72px] max-w-[1180px] items-center gap-7 px-6">
        <Brand />
        <nav className="ml-3 hidden gap-1 lg:flex" aria-label="Seções">
          {MENU.map((m) => (
            <a
              key={m.id}
              href={`#${m.id}`}
              onClick={(e) => goTo(e, m.id)}
              className="whitespace-nowrap rounded-[10px] px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              {m.label}
            </a>
          ))}
        </nav>
        <div className="flex-1" />
        <div className="hidden items-center gap-2 lg:flex">
          <Link to="/login" className="rounded-[10px] px-3.5 py-2 text-sm font-bold hover:bg-slate-100">
            Entrar
          </Link>
          <Link to="/cadastro" className="btn-primary flex h-10 items-center rounded-xl px-4 text-sm font-bold text-white transition-transform hover:-translate-y-0.5">
            Criar conta grátis
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="grid size-[42px] place-items-center rounded-xl bg-white ring-1 ring-slate-200 lg:hidden"
          aria-label={open ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={open}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {open && (
        <div className="fixed inset-x-3 top-[72px] z-40 flex flex-col gap-1 rounded-[20px] bg-white p-3 shadow-[0_30px_60px_-25px_rgba(43,70,59,0.35)] ring-1 ring-slate-200 lg:hidden">
          {MENU.map((m) => (
            <a
              key={m.id}
              href={`#${m.id}`}
              onClick={(e) => {
                setOpen(false);
                goTo(e, m.id);
              }}
              className="rounded-xl px-3.5 py-3 font-semibold hover:bg-slate-100"
            >
              {m.label}
            </a>
          ))}
          <Link to="/login" className="mt-1.5 flex h-12 items-center justify-center rounded-[14px] bg-white font-bold ring-1 ring-slate-200">
            Entrar
          </Link>
          <Link to="/cadastro" className="btn-primary flex h-12 items-center justify-center rounded-[14px] font-bold text-white">
            Criar conta grátis
          </Link>
        </div>
      )}
    </header>
  );
}

function Hero({ trialDays }: { trialDays: number }) {
  const notes = [...(trialDays > 0 ? [`${dias(trialDays)} do plano Profissional grátis`, 'Sem cartão de crédito'] : []), 'Funciona no computador e no celular'];
  return (
    <section className="relative pt-7 pb-10 sm:pt-14">
      <div className="pointer-events-none absolute -right-[220px] -top-[260px] size-[720px] rounded-full bg-[radial-gradient(circle,rgba(95,143,117,0.22),transparent_62%)]" />
      <div className="pointer-events-none absolute -bottom-[200px] -left-[260px] size-[560px] rounded-full bg-[radial-gradient(circle,rgba(201,139,107,0.16),transparent_62%)]" />
      <div className="relative z-[1] mx-auto grid max-w-[1180px] items-center gap-12 px-6 lg:grid-cols-[1fr_1.08fr] lg:gap-14">
        <div>
          <Reveal>
            <span className="inline-flex rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-brand-700 ring-1 ring-slate-200">
              Para psicólogos e clínicas de psicologia
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="my-5 text-[38px] leading-[1.06] sm:text-[46px] xl:text-[54px]">
              Agenda, prontuário e documentos, com o <em className="text-brand-600">sigilo</em> que a psicologia exige.
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="max-w-[520px] text-lg text-slate-600">
              Organize as sessões, receba agendamentos e pagamentos online e emita documentos no padrão da Resolução CFP nº 06/2019, num sistema pensado para a
              LGPD desde o início.
            </p>
          </Reveal>
          <Reveal delay={240} className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/cadastro"
              className="btn-primary inline-flex h-12 items-center gap-2 rounded-[14px] px-[22px] text-[15px] font-bold text-white transition-transform hover:-translate-y-0.5"
            >
              Criar conta grátis <ArrowRight className="size-[18px]" />
            </Link>
            <Link
              to="/login"
              state={{ demo: true }}
              className="inline-flex h-12 items-center gap-2 rounded-[14px] bg-white px-[22px] text-[15px] font-bold ring-1 ring-slate-200 transition-transform hover:-translate-y-0.5 hover:ring-brand-200"
            >
              <PlayCircle className="size-[18px]" /> Ver demonstração
            </Link>
          </Reveal>
          <Reveal delay={320} className="mt-[22px] flex flex-wrap gap-x-[18px] gap-y-2 text-[13.5px] text-slate-600">
            {notes.map((n) => (
              <span key={n} className="inline-flex items-center gap-1.5">
                <Check className="size-4 text-brand-600" /> {n}
              </span>
            ))}
          </Reveal>
        </div>

        <Reveal delay={160}>
          <div className="group relative">
            <FloatCard className="-right-[18px] top-10 [animation-delay:-3s]" icon={<FileText className="size-[17px]" />} iconClass="bg-[#f3eef8] text-[#6b4d8a]">
              <b>Questionário respondido</b>
              <small>PHQ-9 · entrou no prontuário</small>
            </FloatCard>
            <DashboardPreview />
            <FloatCard className="-left-[34px] bottom-[54px]" icon={<Wallet className="size-[17px]" />} iconClass="bg-[#e7f3ea] text-[#3f6651]">
              <b>Pagamento aprovado</b>
              <small>PIX · baixa automática no financeiro</small>
            </FloatCard>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function FloatCard({ className, icon, iconClass, children }: { className: string; icon: ReactNode; iconClass: string; children: ReactNode }) {
  return (
    <div
      className={clsx(
        'float-bob absolute z-[2] hidden items-center gap-2.5 rounded-[14px] bg-white px-3.5 py-2.5 text-[13px] shadow-[0_30px_60px_-25px_rgba(43,70,59,0.35)] ring-1 ring-slate-200 lg:flex [&_b]:block [&_small]:text-xs [&_small]:text-slate-600',
        className,
      )}
      aria-hidden
    >
      <span className={clsx('grid size-[34px] place-items-center rounded-[10px]', iconClass)}>{icon}</span>
      <div>{children}</div>
    </div>
  );
}

function Facts() {
  return (
    <div className="pt-6">
      <div className="mx-auto grid max-w-[1180px] gap-3.5 px-6 sm:grid-cols-2 lg:grid-cols-4">
        {FACTS.map(({ icon: Icon, title, text }, i) => (
          <Reveal key={title} delay={i * 80}>
            <div className="flex h-full items-center gap-3 rounded-[14px] bg-white px-[18px] py-4 text-sm font-semibold ring-1 ring-slate-200">
              <span className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-brand-50 text-brand-700">
                <Icon className="size-5" />
              </span>
              <div>
                {title}
                <small className="block text-[12.5px] font-medium text-slate-600">{text}</small>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ eyebrow, title, text, dark }: { eyebrow: string; title: string; text?: string; dark?: boolean }) {
  return (
    <Reveal className="mx-auto mb-12 max-w-[680px] text-center">
      <span className={clsx('text-[12.5px] font-extrabold uppercase tracking-[0.12em]', dark ? 'text-[#a9c7b3]' : 'text-brand-600')}>{eyebrow}</span>
      <h2 className={clsx('mt-3 mb-3.5 text-[32px] leading-tight sm:text-[40px]', dark && 'text-white')}>{title}</h2>
      {text && <p className={clsx('text-[17px]', dark ? 'text-[#b7c4bb]' : 'text-slate-600')}>{text}</p>}
    </Reveal>
  );
}

/** Recursos em abas: a prévia ao lado muda com a aba. Trocam sozinhas a cada 7 s até a pessoa escolher uma. */
function Features() {
  const [current, setCurrent] = useState(0);
  const [auto, setAuto] = useState(true);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!auto || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setTimeout(() => setCurrent((c) => (c + 1) % FEATURES.length), 7000);
    return () => window.clearTimeout(timer);
  }, [auto, current]);

  // No celular as abas viram uma faixa que rola de lado: mantém a aba escolhida à vista.
  useEffect(() => {
    const bar = tabsRef.current;
    const tab = bar?.children[current] as HTMLElement | undefined;
    if (bar && tab && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: tab.offsetLeft - bar.offsetLeft - 4, behavior: 'smooth' });
  }, [current]);

  const Preview = FEATURE_PREVIEWS[current];
  return (
    <section id="recursos" className="scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-[1180px] px-6">
        <SectionTitle
          eyebrow="O dia a dia do consultório"
          title="Tudo o que a rotina clínica pede, num lugar só"
          text="Do primeiro contato do paciente ao recibo da sessão, sem planilhas nem papéis soltos."
        />
        <Reveal delay={80} className="grid gap-7 lg:grid-cols-[360px_1fr]">
          <div
            ref={tabsRef}
            role="tablist"
            aria-label="Recursos"
            className="no-scrollbar relative flex snap-x snap-mandatory items-start gap-2 overflow-x-auto pb-1 lg:flex-col lg:items-stretch lg:overflow-visible"
          >
            {FEATURES.map(({ icon: Icon, title, text }, i) => {
              const on = i === current;
              return (
                <button
                  key={title}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setAuto(false);
                    setCurrent(i);
                  }}
                  className={clsx(
                    'relative flex min-w-[250px] snap-start gap-3.5 rounded-[14px] p-4 text-left transition-[background,box-shadow] duration-200 lg:min-w-0',
                    on ? 'bg-white shadow-sm ring-1 ring-slate-200' : 'hover:bg-white',
                  )}
                >
                  <span
                    className={clsx('grid size-[42px] shrink-0 place-items-center rounded-xl transition-colors', on ? 'text-white' : 'bg-slate-100 text-slate-600')}
                    style={on ? GRADIENT : undefined}
                  >
                    <Icon className="size-5" />
                  </span>
                  <div>
                    <b className="block text-[15.5px]">{title}</b>
                    <span
                      className={clsx(
                        'block overflow-hidden text-[13.5px] text-slate-600 transition-[max-height,opacity] duration-300',
                        on ? 'mt-0.5 max-h-[110px] opacity-100' : 'max-h-0 opacity-0',
                      )}
                    >
                      {text}
                    </span>
                  </div>
                  {on && auto && (
                    <span className="absolute inset-x-4 bottom-1.5 h-0.5 overflow-hidden rounded-sm bg-slate-100">
                      <i key={current} className="tab-progress block h-full bg-brand-600" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div
            role="tabpanel"
            aria-label={FEATURES[current].title}
            className="relative grid place-items-center overflow-hidden rounded-[26px] bg-gradient-to-br from-[#e3ebdf] via-[#f2efe4] to-[#f4eadb] p-4 sm:p-[34px] lg:min-h-[470px]"
          >
            <div className="pointer-events-none absolute -right-20 -bottom-[120px] size-80 rounded-full bg-[radial-gradient(circle,rgba(79,122,99,0.2),transparent_65%)]" />
            <div key={current} className="grid w-full animate-[fade-up_0.45s_ease] place-items-center">
              <Preview />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Safety() {
  return (
    <section
      id="sigilo"
      className="relative mx-2 scroll-mt-20 overflow-hidden rounded-[28px] bg-[#1f3229] py-16 text-[#e9efe9] sm:mx-4 sm:rounded-[36px] sm:py-24"
    >
      <div className="pointer-events-none absolute -right-[200px] -top-[240px] size-[600px] rounded-full bg-[radial-gradient(circle,rgba(95,143,117,0.35),transparent_62%)]" />
      <div className="relative mx-auto max-w-[1180px] px-6">
        <SectionTitle
          dark
          eyebrow="Ética e LGPD"
          title="Sigilo profissional levado a sério"
          text="Dados de saúde mental são dados sensíveis. O sistema foi construído para proteger o que o paciente confia a você."
        />
        <div className="mx-auto grid max-w-[520px] gap-4 md:max-w-none md:grid-cols-2 lg:grid-cols-3">
          {SAFETY.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delay={(i % 3) * 80}>
              <div className="h-full rounded-[20px] bg-white/[0.04] p-6 ring-1 ring-white/[0.08] transition-[background,transform] duration-300 hover:-translate-y-1 hover:bg-white/[0.07]">
                <span className="mb-4 grid size-11 place-items-center rounded-[13px] bg-[#a9c7b3]/15 text-[#bfe0c9]">
                  <Icon className="size-5" />
                </span>
                <b className="mb-1.5 block text-base text-white">{title}</b>
                <p className="text-sm text-[#b7c4bb]">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="relative mt-[30px] text-center text-[12.5px] text-[#8fa196]">
          O sistema ajuda a cumprir a LGPD e as resoluções do CFP, mas a responsabilidade técnica pelos registros e documentos continua sendo do profissional.
        </p>
      </div>
    </section>
  );
}

function HowItWorks({ trialDays }: { trialDays: number }) {
  const steps = [
    {
      title: 'Crie a conta',
      text:
        trialDays > 0
          ? `Cadastre a clínica com seu e-mail e ganhe ${dias(trialDays)} do plano Profissional para experimentar tudo.`
          : 'Cadastre a clínica com seu e-mail e comece no plano Gratuito.',
    },
    { title: 'Equipe e horários', text: 'Convide os profissionais e a recepção e defina os horários de atendimento de cada um.' },
    { title: 'Divulgue o link', text: 'Ligue o agendamento online e envie o link aos pacientes pelo WhatsApp, Instagram ou Google.' },
  ];
  return (
    <section id="como" className="scroll-mt-20 pt-16 sm:pt-24">
      <div className="mx-auto max-w-[1180px] px-6">
        <SectionTitle eyebrow="Como funciona" title="Pronto para atender em poucos minutos" text="Sem instalar nada: funciona no navegador do computador e do celular." />
        <div className="relative grid gap-9 md:grid-cols-3 md:gap-5">
          <div className="pointer-events-none absolute inset-x-[16%] top-[34px] hidden h-0.5 bg-[repeating-linear-gradient(90deg,var(--color-brand-200)_0_8px,transparent_8px_16px)] md:block" />
          {steps.map((s, i) => (
            <Reveal key={s.title} delay={i * 80} className="group relative px-3 text-center">
              <div className="relative mx-auto mb-5 grid size-[68px] place-items-center rounded-[22px] bg-white font-[family-name:var(--font-title)] text-[26px] font-semibold text-brand-700 shadow-sm ring-1 ring-slate-200 transition-transform duration-300 group-hover:-translate-y-1 group-hover:-rotate-[4deg]">
                {i + 1}
              </div>
              <h3 className="mb-2 text-lg">{s.title}</h3>
              <p className="mx-auto max-w-[300px] text-[14.5px] text-slate-600">{s.text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq({ trialDays }: { trialDays: number }) {
  const items = [
    {
      q: 'Quem consegue ler o prontuário dos meus pacientes?',
      a: 'Só você. O texto é guardado criptografado e cada psicólogo vê apenas os registros que escreveu. A recepção e a administração da clínica não leem o prontuário.',
    },
    {
      q: 'Como funcionam os lembretes pelo WhatsApp?',
      a: 'O WhatsApp do sistema envia a confirmação do agendamento e lembretes 24 horas e 2 horas antes, só para pacientes que autorizaram. O paciente responde 1 para confirmar, 2 para cancelar ou 3 para remarcar, e a agenda se atualiza sozinha. Está nos planos Profissional e Clínica.',
    },
    {
      q: 'O paciente consegue pagar online?',
      a: 'Sim, por PIX ou cartão pelo Mercado Pago. O dinheiro cai direto na conta do Mercado Pago da clínica e o pagamento entra sozinho no financeiro, já como pago.',
    },
    {
      q: 'Os documentos seguem as regras do CFP?',
      a: 'Declaração, atestado, relatório, laudo e parecer saem com as seções que a Resolução CFP nº 06/2019 pede, com o seu cabeçalho e a sua assinatura, prontos para imprimir ou salvar em PDF.',
    },
    ...(trialDays > 0
      ? [
          {
            q: 'Como é o teste grátis?',
            a: `Ao criar a conta, você usa o plano Profissional por ${dias(trialDays)}, sem cartão. Se não assinar, a conta continua no plano Gratuito, com todos os dados preservados.`,
          },
        ]
      : []),
    { q: 'Preciso instalar alguma coisa?', a: 'Não. O sistema funciona no navegador, no computador e no celular.' },
  ];
  const [open, setOpen] = useState(0);

  return (
    <section id="duvidas" className="scroll-mt-20 pb-16 sm:pb-24">
      <div className="mx-auto max-w-[1180px] px-6">
        <SectionTitle eyebrow="Dúvidas" title="Perguntas frequentes" />
        <div className="mx-auto flex max-w-[780px] flex-col gap-2.5">
          {items.map((item, i) => {
            const on = open === i;
            return (
              <Reveal key={item.q} delay={Math.min(i, 5) * 60}>
                <div className={clsx('overflow-hidden rounded-[18px] bg-white ring-1 transition-shadow', on ? 'shadow-sm ring-brand-200' : 'ring-slate-200')}>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => setOpen(on ? -1 : i)}
                    className="flex w-full items-center gap-3.5 px-[22px] py-5 text-left text-base font-bold"
                  >
                    {item.q}
                    <span
                      className={clsx(
                        'ml-auto grid size-[30px] shrink-0 place-items-center rounded-[10px] transition-[transform,background] duration-300',
                        on ? 'rotate-45 bg-brand-50 text-brand-700' : 'bg-slate-100',
                      )}
                    >
                      <Plus className="size-4" />
                    </span>
                  </button>
                  <div className={clsx('faq-answer', on && 'open')}>
                    <div className="overflow-hidden">
                      <p className="px-[22px] pb-5 text-[15px] text-slate-600">{item.a}</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <Reveal className="mx-2 sm:mx-4">
      <section className="relative overflow-hidden rounded-[28px] px-6 py-[72px] text-center text-white sm:rounded-[36px]" style={GRADIENT}>
        <div className="pointer-events-none absolute -left-40 -top-[260px] size-[520px] rounded-full border border-white/15" />
        <div className="pointer-events-none absolute -right-[120px] -bottom-[240px] size-[420px] rounded-full border border-white/15" />
        <h2 className="relative text-[32px] text-white sm:text-[42px]">Experimente agora</h2>
        <p className="relative mx-auto mt-3.5 mb-[30px] max-w-[560px] text-[17px] text-[#e3ede5]">
          Entre na clínica de demonstração, com agenda, pacientes e prontuário fictícios, ou crie a conta do seu consultório.
        </p>
        <div className="relative flex flex-wrap justify-center gap-3">
          <Link to="/cadastro" className="inline-flex h-12 items-center rounded-[14px] bg-[#fffdf9] px-[22px] font-bold text-brand-900 transition-transform hover:-translate-y-0.5">
            Criar conta grátis
          </Link>
          <Link
            to="/login"
            state={{ demo: true }}
            className="inline-flex h-12 items-center gap-2 rounded-[14px] px-[22px] font-bold text-white ring-1 ring-white/35 transition-colors hover:bg-white/10"
          >
            <PlayCircle className="size-[18px]" /> Ver demonstração
          </Link>
        </div>
      </section>
    </Reveal>
  );
}
