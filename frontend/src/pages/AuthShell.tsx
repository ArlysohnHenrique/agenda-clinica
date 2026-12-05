import { ArrowLeft, CalendarCheck, FileText, KeyRound, Lock, MessageCircle, ShieldCheck, Stethoscope, UsersRound, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePublicPricing } from '@/lib/queries';
import { usePublicTheme } from '@/lib/usePublicTheme';

const LOGIN_HIGHLIGHTS = [
  { icon: CalendarCheck, text: 'Agenda por profissional, sem conflitos de horário' },
  { icon: UsersRound, text: 'Cadastro de pacientes organizado e rápido de consultar' },
  { icon: KeyRound, text: 'Acesso por perfil e registro de quem acessou cada dado' },
];

const REGISTER_HIGHLIGHTS = [
  { icon: Lock, text: 'Prontuário criptografado, visível só para você' },
  { icon: FileText, text: 'Documentos no padrão da Resolução CFP nº 06/2019' },
  { icon: MessageCircle, text: 'Lembretes e confirmação pelo WhatsApp' },
  { icon: Wallet, text: 'Pagamento online por PIX ou cartão' },
];

/** Moldura das telas de entrar, criar conta e confirmar e-mail (visual Sálvia, como a página de apresentação). */
export function AuthShell({
  title,
  subtitle,
  variant = 'login',
  children,
}: {
  title: string;
  subtitle: string;
  variant?: 'login' | 'register';
  children: ReactNode;
}) {
  usePublicTheme();
  const trialDays = usePublicPricing().data?.trialDays ?? 0;
  const register = variant === 'register';
  const highlights = register ? REGISTER_HIGHLIGHTS : LOGIN_HIGHLIGHTS;

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-2">
      <aside className="relative hidden flex-col overflow-hidden bg-[#1f3229] px-14 py-11 text-[#e9efe9] lg:flex">
        <div className="pointer-events-none absolute -right-[260px] -top-[200px] size-[640px] rounded-full bg-[radial-gradient(circle,rgba(95,143,117,0.4),transparent_62%)]" />
        <div className="pointer-events-none absolute -bottom-[220px] -left-[200px] size-[480px] rounded-full bg-[radial-gradient(circle,rgba(201,139,107,0.22),transparent_62%)]" />

        <Link to="/conheca" className="relative flex items-center gap-2.5 text-[17px] font-extrabold text-white">
          <span className="grid size-[38px] place-items-center rounded-xl" style={{ background: 'var(--accent-grad)' }}>
            <Stethoscope className="size-5" />
          </span>
          Clínica
        </Link>

        <div className="relative mt-auto max-w-[480px]">
          <h2 className="text-[40px] leading-[1.12] text-white">
            {register && trialDays > 0 ? (
              <>
                Comece hoje, com <em className="text-[#a9d3b6]">{trialDays === 1 ? '1 dia' : `${trialDays} dias`}</em> do plano Profissional grátis.
              </>
            ) : register ? (
              <>
                Comece hoje a organizar o seu <em className="text-[#a9d3b6]">consultório</em>.
              </>
            ) : (
              <>
                Seu consultório organizado, do agendamento ao <em className="text-[#a9d3b6]">atendimento</em>.
              </>
            )}
          </h2>
          <ul className="mt-7 space-y-3.5 text-[15px] text-[#c9d6cd]">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-[#a9c7b3]/15 text-[#bfe0c9]">
                  <Icon className="size-[17px]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
          {!register && (
            <div className="mt-8 max-w-[440px] space-y-1 rounded-[18px] bg-white/[0.06] p-4 text-[13px] ring-1 ring-white/[0.08]" aria-hidden>
              <AgendaLine time="09:00" line="#9fd3b0" name="Rafael Lima · online" tag="Confirmado" tagClass="bg-[#9fd3b0]/15 text-[#9fd3b0]" />
              <AgendaLine time="10:30" line="#e5b77a" name="Juliana Pereira" tag="Lembrete" tagClass="bg-[#e5b77a]/15 text-[#e5b77a]" />
            </div>
          )}
        </div>

        <p className="relative mt-auto flex items-center gap-2 pt-10 text-[13px] text-[#8fa196]">
          <ShieldCheck className="size-4" />
          {register ? 'Sem cartão de crédito. Sem fidelidade.' : 'Dados protegidos conforme boas práticas da LGPD.'}
        </p>
      </aside>

      <main className="relative flex justify-center px-6 pt-24 pb-12 lg:items-center lg:py-12">
        <Link
          to="/conheca"
          className="absolute left-4 top-6 inline-flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:left-7"
        >
          <ArrowLeft className="size-4" /> Conheça o sistema
        </Link>
        <div className="w-full max-w-[420px]">
          <h1 className="text-[30px] leading-tight sm:text-[34px]">{title}</h1>
          <p className="mt-1.5 mb-7 text-slate-600">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

function AgendaLine(props: { time: string; line: string; name: string; tag: string; tagClass: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] p-2">
      <b className="w-11 text-white">{props.time}</b>
      <span className="h-[26px] w-[3px] rounded-sm" style={{ background: props.line }} />
      <span className="flex-1 text-[#dfe8e1]">{props.name}</span>
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${props.tagClass}`}>{props.tag}</span>
    </div>
  );
}
