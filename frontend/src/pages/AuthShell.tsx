import { CalendarCheck, ShieldCheck, Stethoscope, UsersRound } from 'lucide-react';
import type { ReactNode } from 'react';

const HIGHLIGHTS = [
  { icon: CalendarCheck, text: 'Agenda por profissional, sem conflitos de horário' },
  { icon: UsersRound, text: 'Cadastro de pacientes organizado e rápido de consultar' },
  { icon: ShieldCheck, text: 'Acesso por perfil e registro de quem acessou cada dado' },
];

/** Moldura das telas de login e cadastro. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-600/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-teal-400/20 blur-3xl" />

        <div className="relative flex items-center gap-2.5">
          <div className="grid size-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <Stethoscope className="size-5" />
          </div>
          <span className="text-lg font-semibold">Clínica</span>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">Seu consultório organizado, do agendamento ao atendimento.</h2>
          <ul className="mt-10 space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-brand-100">
                <span className="grid size-9 place-items-center rounded-lg bg-white/10">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-sm text-brand-200">Dados protegidos conforme boas práticas da LGPD.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </div>
  );
}
