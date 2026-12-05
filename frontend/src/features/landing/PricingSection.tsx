import { clsx } from 'clsx';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMoney } from '@/lib/format';
import { usePublicPricing } from '@/lib/queries';
import type { PublicPricing } from '@/types';
import { Reveal } from './Reveal';

type Cycle = 'monthly' | 'annual';
interface Item {
  text: string;
  no?: boolean;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const percent = (bps: number) => `${(bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** Planos e preços: valores e limites vêm do que está cadastrado no Painel da plataforma. */
export function PricingSection() {
  const { data } = usePublicPricing();
  const [cycle, setCycle] = useState<Cycle>('monthly');

  return (
    <section id="planos" className="scroll-mt-20 py-16 sm:py-24">
      <div className="mx-auto max-w-[1180px] px-6">
        <Reveal className="mx-auto mb-12 max-w-[680px] text-center">
          <span className="text-[12.5px] font-extrabold uppercase tracking-[0.12em] text-brand-600">Planos</span>
          <h2 className="mt-3 mb-3.5 text-[32px] leading-tight sm:text-[40px]">Comece grátis, cresça quando precisar</h2>
          <p className="text-[17px] text-slate-600">Todos os planos incluem prontuário criptografado, documentos no padrão CFP e agendamento online.</p>
          <div className="mt-6 inline-flex rounded-[14px] bg-white p-1.5 ring-1 ring-slate-200" role="radiogroup" aria-label="Forma de pagamento">
            {(
              [
                ['monthly', 'Mensal'],
                ['annual', 'Anual'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={cycle === id}
                onClick={() => setCycle(id)}
                className={clsx(
                  'rounded-[10px] px-[18px] py-2 text-sm font-bold transition-colors',
                  cycle === id ? 'btn-primary text-white' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </Reveal>

        {data ? <Plans pricing={data} cycle={cycle} /> : <PlansSkeleton />}

        {data && (
          <Reveal className="mt-6 text-center text-[13px] text-slate-600">
            {data.fees
              ? `Pagamento da assinatura por PIX ou cartão, sem fidelidade. A taxa do PIX (${percent(data.fees.pixFeeBps)}) ou do cartão (${percent(data.fees.cardFeeBps)}) é somada ao valor.`
              : 'Pagamento da assinatura por PIX ou cartão, sem fidelidade.'}
          </Reveal>
        )}
      </div>
    </section>
  );
}

function Plans({ pricing, cycle }: { pricing: PublicPricing; cycle: Cycle }) {
  const { free, professional: pro, clinic, trialDays } = pricing;
  const price = (p: { monthlyCents: number; annualCents: number }) => ({
    value: formatMoney(cycle === 'monthly' ? p.monthlyCents : p.annualCents),
    per: cycle === 'monthly' ? 'por mês' : 'por ano',
    other: cycle === 'monthly' ? `ou ${formatMoney(p.annualCents)} por ano` : `equivale a ${formatMoney(Math.round(p.annualCents / 12))} por mês`,
  });

  return (
    <div className="mx-auto grid max-w-[520px] gap-[18px] lg:max-w-none lg:grid-cols-3">
      <Reveal>
        <PlanCard
          name="Gratuito"
          who="Para começar a organizar o consultório"
          price={{ value: formatMoney(0), per: 'para sempre', other: '' }}
          items={[
            { text: '1 profissional' },
            { text: `Até ${plural(free.maxPatients, 'paciente ativo', 'pacientes ativos')}` },
            { text: `${plural(free.dailyPaymentLinks, 'cobrança', 'cobranças')} por link e ${plural(free.dailyMeetings, 'sala', 'salas')} do Meet por dia` },
            { text: 'Sem recepção', no: true },
            { text: 'Sem lembretes pelo WhatsApp', no: true },
          ]}
          cta="Criar conta grátis"
        />
      </Reveal>
      <Reveal delay={80}>
        <PlanCard
          highlight
          tag={trialDays > 0 ? `${plural(trialDays, 'dia', 'dias')} grátis` : undefined}
          name="Profissional"
          who="Para o psicólogo que atende sozinho"
          price={price(pro)}
          items={[
            {
              text:
                pro.maxReceptionists > 0
                  ? `${plural(pro.maxProfessionals, 'profissional', 'profissionais')} e ${plural(pro.maxReceptionists, 'recepção', 'recepções')}`
                  : plural(pro.maxProfessionals, 'profissional', 'profissionais'),
            },
            { text: 'Pacientes ilimitados' },
            { text: 'Lembretes e confirmação pelo WhatsApp' },
            { text: 'Cobranças e salas do Meet sem limite' },
            { text: 'Mensalidades e pacotes de sessões' },
          ]}
          cta={trialDays > 0 ? `Experimentar ${plural(trialDays, 'dia', 'dias')} grátis` : 'Criar conta'}
        />
      </Reveal>
      <Reveal delay={160}>
        <PlanCard
          name="Clínica"
          who="Para clínicas com equipe"
          price={price(clinic)}
          items={[
            { text: `Até ${plural(clinic.maxProfessionals, 'profissional', 'profissionais')}` },
            { text: 'Recepção sem limite' },
            { text: 'Pacientes ilimitados' },
            { text: 'Lembretes e confirmação pelo WhatsApp' },
            { text: 'Sigilo do prontuário entre profissionais' },
          ]}
          cta="Criar conta da clínica"
          primary
        />
      </Reveal>
    </div>
  );
}

function PlanCard(props: {
  name: string;
  who: string;
  price: { value: string; per: string; other: string };
  items: Item[];
  cta: string;
  tag?: string;
  highlight?: boolean;
  primary?: boolean;
}) {
  const dark = props.highlight;
  return (
    <div
      className={clsx(
        'relative flex h-full flex-col rounded-3xl px-7 py-[30px] transition-[transform,box-shadow] duration-300 hover:-translate-y-1.5',
        dark
          ? 'bg-[#1f3229] text-[#e9efe9] shadow-[0_30px_60px_-25px_rgba(43,70,59,0.45)]'
          : 'bg-white shadow-sm ring-1 ring-slate-200 hover:shadow-[0_30px_60px_-25px_rgba(43,70,59,0.3)]',
      )}
    >
      {props.tag && <span className="absolute right-[18px] top-[18px] rounded-full bg-[#a9c7b3]/20 px-2.5 py-1 text-[11.5px] font-extrabold text-[#bfe0c9]">{props.tag}</span>}
      <h3 className={clsx('text-[22px]', dark && 'text-white')}>{props.name}</h3>
      <p className={clsx('mt-1 text-sm', dark ? 'text-[#b7c4bb]' : 'text-slate-600')}>{props.who}</p>
      <div className="mt-[22px] mb-1.5 flex flex-wrap items-baseline gap-1.5">
        <b className="text-[40px] leading-none tracking-tight">{props.price.value}</b>
        <small className={clsx('text-sm', dark ? 'text-[#b7c4bb]' : 'text-slate-600')}>{props.price.per}</small>
      </div>
      <p className={clsx('min-h-[18px] text-[12.5px]', dark ? 'text-[#8fa196]' : 'text-slate-400')}>{props.price.other}</p>
      <ul className="my-[22px] flex flex-1 flex-col gap-[11px] text-sm">
        {props.items.map((item) => (
          <li key={item.text} className={clsx('flex items-start gap-2.5', item.no && (dark ? 'text-[#8fa196]' : 'text-slate-400'))}>
            {item.no ? (
              <X className="mt-px size-[18px] shrink-0 text-slate-300" />
            ) : (
              <Check className={clsx('mt-px size-[18px] shrink-0', dark ? 'text-[#9fd3b0]' : 'text-brand-600')} />
            )}
            {item.text}
          </li>
        ))}
      </ul>
      <Link
        to="/cadastro"
        className={clsx(
          'flex h-12 items-center justify-center rounded-[14px] text-[15px] font-bold transition-transform hover:-translate-y-0.5',
          dark ? 'bg-[#fffdf9] text-brand-900' : props.primary ? 'btn-primary text-white' : 'bg-white text-slate-900 ring-1 ring-slate-200 hover:ring-brand-200',
        )}
      >
        {props.cta}
      </Link>
    </div>
  );
}

function PlansSkeleton() {
  return (
    <div className="mx-auto grid max-w-[520px] gap-[18px] lg:max-w-none lg:grid-cols-3" aria-busy="true" aria-label="Carregando os planos">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[470px] animate-pulse rounded-3xl bg-white ring-1 ring-slate-200" />
      ))}
    </div>
  );
}
