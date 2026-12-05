import { clsx } from 'clsx';
import { FileText, Lock, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';

/*
 * Desenhos das telas do sistema para a página de apresentação. Os nomes e valores são exemplos fictícios.
 */

const longDate = (d: Date) => new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
const greeting = (d: Date) => (d.getHours() < 12 ? 'Bom dia' : d.getHours() < 18 ? 'Boa tarde' : 'Boa noite');

/** O Painel do sistema numa janela de navegador (início da página). */
export function DashboardPreview() {
  const now = new Date();
  const today = longDate(now);
  return (
    <div className="tilt overflow-hidden rounded-[18px] bg-white shadow-[0_30px_60px_-25px_rgba(43,70,59,0.35),0_12px_24px_-12px_rgba(43,70,59,0.18)] ring-1 ring-slate-200">
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-[#f8f5ee] px-3.5 py-2.5">
        <i className="size-2.5 rounded-full bg-[#e0d8ca]" />
        <i className="size-2.5 rounded-full bg-[#e0d8ca]" />
        <i className="size-2.5 rounded-full bg-[#e0d8ca]" />
        <div className="ml-3 flex h-6 flex-1 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[11px] text-slate-400 ring-1 ring-slate-200">
          <Lock className="size-3" /> seu consultório · Painel
        </div>
      </div>
      <div className="grid text-[11px] sm:h-[390px] sm:grid-cols-[150px_1fr]">
        <div className="hidden border-r border-[#e2e5da] bg-[#eef0e8] px-2.5 py-3.5 sm:block">
          <div className="mb-3.5 flex items-center gap-2 font-bold">
            <span className="size-[22px] rounded-[7px] bg-gradient-to-br from-[#5f8f75] to-[#3f6651]" />
            Clínica Bem-Estar
          </div>
          <div className="mb-3 h-[22px] rounded-[7px] bg-[#e4e8dc]" />
          {['Painel', 'Agenda', 'Pacientes', 'Financeiro', 'Equipe', 'Configurações'].map((item, i) => (
            <div
              key={item}
              className={clsx(
                'flex h-6 items-center gap-2 rounded-[7px] px-2 font-medium',
                i === 0 ? 'bg-white font-bold text-brand-900 shadow-sm' : 'text-slate-600',
              )}
            >
              <i className="size-2.5 rounded-[3px] bg-current opacity-50" />
              {item}
            </div>
          ))}
        </div>
        <div className="overflow-hidden p-3.5">
          <div className="flex items-center justify-between rounded-xl bg-gradient-to-br from-[#dfe8dc] via-[#eef0e2] to-[#f4eadb] px-3.5 py-3">
            <div>
              <small className="text-[10px] text-slate-600 first-letter:uppercase">{today}</small>
              <b className="mt-0.5 block font-[family-name:var(--font-title)] text-base">{greeting(now)}, Dra. Ana</b>
            </div>
            <div className="flex gap-1.5">
              <MiniChip value="6" label="hoje" />
              <MiniChip value="09:00" label="próximo" />
            </div>
          </div>
          <div className="my-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Kpi color="#dbe7dd" value="6" label="Atendimentos" />
            <Kpi color="#e3eef3" value="4" label="Confirmados" />
            <Kpi color="#f6ead9" value="1" label="Remarcado" />
            <Kpi color="#efe7f5" value="2" label="Pedidos do site" />
          </div>
          <div className="grid gap-2 sm:grid-cols-[1.6fr_1fr]">
            <div className="rounded-[10px] border border-slate-200 bg-white p-2.5">
              <h6 className="mb-1.5 font-[family-name:var(--font-title)] text-[11.5px] font-semibold">Agenda de hoje</h6>
              <AgendaRow time="08:00" name="Mariana C." avatar="#94a3b8" tag="Atendido" tagClass="bg-slate-100 text-slate-600" />
              <AgendaRow time="09:00" name="Rafael L." avatar="#0ea5e9" tag="Online" highlight />
              <AgendaRow time="10:30" name="Juliana P." avatar="#10b981" tag="Confirmado" />
              <AgendaRow time="14:00" name="Carlos A." avatar="#f59e0b" tag="Lembrete" tagClass="bg-[#fbf3e4] text-[#9a6517]" line="#c58a2e" />
            </div>
            <div className="rounded-[10px] border border-slate-200 bg-white p-2.5">
              <h6 className="mb-1.5 font-[family-name:var(--font-title)] text-[11.5px] font-semibold">Recebido no mês</h6>
              <b className="text-[15px]">R$ 8.460</b>
              <div className="mt-2 flex h-[70px] items-end gap-1.5">
                {[45, 60, 52, 72, 80, 66].map((h, i) => (
                  <i
                    key={i}
                    className={clsx('flex-1 rounded-t', i === 5 ? 'bg-gradient-to-b from-[#5f8f75] to-[#3f6651]' : 'bg-brand-100')}
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniChip({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-lg bg-white/75 px-2 py-1 text-xs font-bold">
      {value}
      <small className="block text-[8.5px] font-medium text-slate-600">{label}</small>
    </div>
  );
}

function Kpi({ color, value, label }: { color: string; value: string; label: string }) {
  return (
    <div className="rounded-[10px] border border-slate-200 bg-white p-2">
      <i className="mb-1.5 block size-4 rounded-[5px]" style={{ background: color }} />
      <b className="block text-[15px] leading-none">{value}</b>
      <small className="text-[9px] text-slate-600">{label}</small>
    </div>
  );
}

function AgendaRow(props: { time: string; name: string; avatar: string; tag: string; tagClass?: string; line?: string; highlight?: boolean }) {
  return (
    <div className={clsx('flex items-center gap-2 rounded-md px-1 py-1.5', props.highlight && 'bg-brand-50')}>
      <b className="w-[30px] text-[10px]">{props.time}</b>
      <span className="h-[18px] w-[3px] rounded-sm" style={{ background: props.line ?? '#4f7a63' }} />
      <span className="size-[18px] rounded-full" style={{ background: props.avatar }} />
      <span className="flex-1 text-[10px] font-semibold">{props.name}</span>
      <span className={clsx('rounded-full px-1.5 py-0.5 text-[8.5px] font-bold', props.tagClass ?? 'bg-[#e7f3ea] text-[#3f6651]')}>{props.tag}</span>
    </div>
  );
}

/** Moldura branca de cada prévia das abas de recursos. */
function Mock({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <div className="relative z-[1] w-full max-w-[560px] rounded-[18px] bg-white p-4 shadow-[0_30px_60px_-25px_rgba(43,70,59,0.35),0_12px_24px_-12px_rgba(43,70,59,0.18)] ring-1 ring-slate-200 sm:p-5">
      {title && (
        <h5 className="mb-3.5 flex items-start justify-between gap-3 font-[family-name:var(--font-title)] text-[17px] font-semibold">
          {title}
          {note && <small className="mt-1 shrink-0 font-sans text-xs font-semibold text-slate-400">{note}</small>}
        </h5>
      )}
      {children}
    </div>
  );
}

const EVENT = {
  ok: 'bg-[#e3ede5] text-[#2f4d40] shadow-[inset_3px_0_#4f7a63]',
  warn: 'bg-[#f6ead9] text-[#7a5317] shadow-[inset_3px_0_#c58a2e]',
  ask: 'bg-[#efe7f5] text-[#5d4478] shadow-[inset_3px_0_#7a5c99] outline-[1.5px] outline-dashed outline-[#b9a3d1] -outline-offset-[1.5px]',
};
type Slot = null | [keyof typeof EVENT, string, string];
const WEEK: { hour: string; slots: Slot[] }[] = [
  { hour: '08:00', slots: [['ok', 'Mariana', 'Presencial'], null, ['ok', 'Rafael', 'Online'], null, ['ok', 'Juliana', 'Presencial']] },
  { hour: '09:00', slots: [null, ['warn', 'Carlos', 'Lembrete'], null, ['ok', 'Beatriz', 'Online'], null] },
  { hour: '10:00', slots: [['ask', 'Pedido', 'Aprovar'], null, ['ok', 'Lucas', 'Presencial'], null, ['warn', 'Patrícia', 'Remarcar']] },
  { hour: '11:00', slots: [null, ['ok', 'Diego', 'Online'], null, ['ok', 'Ana', 'Presencial'], null] },
];

function AgendaPanel() {
  const days = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'];
  // No celular cabem só três dias.
  const narrow = (i: number) => (i > 2 ? 'hidden sm:block' : '');
  return (
    <Mock title="Semana" note="Agenda da Dra. Ana">
      <div className="grid grid-cols-[36px_repeat(3,1fr)] gap-1.5 text-[11.5px] sm:grid-cols-[44px_repeat(5,1fr)]">
        <span />
        {days.map((d, i) => (
          <span key={d} className={clsx('pb-1 text-center font-bold', i === 2 ? 'text-brand-700' : 'text-slate-600', narrow(i))}>
            {d}
          </span>
        ))}
        {WEEK.map((row) => (
          <Row key={row.hour} row={row} narrow={narrow} />
        ))}
      </div>
    </Mock>
  );
}

function Row({ row, narrow }: { row: (typeof WEEK)[number]; narrow: (i: number) => string }) {
  return (
    <>
      <span className="pt-1 text-[10.5px] text-slate-400">{row.hour}</span>
      {row.slots.map((slot, i) =>
        slot ? (
          <span key={i} className={clsx('h-11 rounded-lg px-1.5 py-1 text-[10.5px] font-bold leading-tight', EVENT[slot[0]], narrow(i))}>
            {slot[1]}
            <small className="block font-medium opacity-80">{slot[2]}</small>
          </span>
        ) : (
          <span key={i} className={clsx('h-11 rounded-lg bg-[#f8f5ee]', narrow(i))} />
        ),
      )}
    </>
  );
}

function BookingPanel() {
  const weeks = [
    [null, 1, 2, 3, 4, 5, null],
    [null, 8, 9, 10, 11, 12, null],
    [null, 15, 16, 17, 18, 19, null],
  ];
  return (
    <Mock title="Agendar sessão" note="Página do paciente">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid grid-cols-7 gap-1 text-center text-[11.5px]">
          {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
            <b key={i} className="pb-0.5 text-[10.5px] text-slate-400">
              {d}
            </b>
          ))}
          {weeks.flat().map((day, i) => (
            <span
              key={i}
              className={clsx(
                'rounded-lg py-1.5',
                day === null ? 'text-transparent' : day === 3 ? 'bg-gradient-to-br from-[#5f8f75] to-[#3f6651] font-bold text-white' : 'bg-brand-50 font-bold text-brand-700',
              )}
            >
              {day ?? '·'}
            </span>
          ))}
        </div>
        <div>
          <p className="mb-2 text-[13px] font-bold">Horários livres</p>
          <div className="grid grid-cols-2 gap-1.5">
            {['08:00', '09:00', '10:30', '14:00', '15:30', '17:00'].map((t) => (
              <span
                key={t}
                className={clsx(
                  'rounded-[10px] py-2 text-center text-[12.5px] font-bold ring-1 ring-slate-200',
                  t === '09:00' && 'bg-brand-50 text-brand-700 ring-2 ring-brand-600',
                )}
              >
                {t}
              </span>
            ))}
          </div>
          <span className="btn-primary mt-3 flex h-10 items-center justify-center rounded-xl text-sm font-bold text-white">Confirmar horário</span>
        </div>
      </div>
    </Mock>
  );
}

function RecordPanel() {
  const items = [
    { title: 'Evolução', when: 'sessão 8', text: 'Relata melhora do sono; retomamos as metas combinadas...' },
    { title: 'Questionário PHQ-9', when: 'respondido pelo link', text: 'Pontuação 7 de 27 · leve' },
    { title: 'Anamnese', when: 'primeira sessão', text: 'Queixa principal, histórico, rede de apoio...' },
  ];
  return (
    <Mock title="Prontuário · Juliana P." note="Só você vê">
      <div className="ml-2 flex flex-col gap-3 border-l-2 border-brand-100 pl-[18px]">
        {items.map((r) => (
          <div key={r.title} className="relative rounded-xl bg-[#fbf9f4] px-3 py-2.5 text-[13px]">
            <span className="absolute -left-[25px] top-[15px] size-3 rounded-full bg-white shadow-[0_0_0_3px_#4f7a63]" />
            <b>{r.title}</b>
            <small className="ml-1.5 text-[11.5px] text-slate-400">{r.when}</small>
            <p className="mt-0.5 text-[12.5px] text-slate-600">{r.text}</p>
          </div>
        ))}
      </div>
      <div className="mt-3.5 flex items-center gap-2 rounded-[10px] bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700">
        <Lock className="size-[15px] shrink-0" />
        Texto guardado criptografado. Correções viram um novo registro.
      </div>
    </Mock>
  );
}

function DocumentPanel() {
  const today = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  return (
    <Mock>
      <div className="mb-3.5 flex flex-wrap gap-1.5">
        {['Declaração', 'Atestado', 'Relatório', 'Laudo', 'Parecer'].map((d) => (
          <span
            key={d}
            className={clsx(
              'rounded-full px-2.5 py-1 text-[11.5px] font-bold',
              d === 'Atestado' ? 'bg-gradient-to-br from-[#5f8f75] to-[#3f6651] text-white' : 'bg-slate-100 text-slate-600',
            )}
          >
            {d}
          </span>
        ))}
      </div>
      <div className="rounded-[10px] bg-[#fff] px-6 py-5 text-[11.5px] text-slate-600 ring-1 ring-slate-200">
        <div className="mb-3.5 flex justify-between gap-3 border-b border-slate-200 pb-2.5">
          <div>
            <b className="block text-[12.5px] text-slate-900">Dra. Ana Souza</b>Psicóloga · CRP 00/000000
          </div>
          <div className="text-right">{today}</div>
        </div>
        <h6 className="mb-3 text-center font-[family-name:var(--font-title)] text-[15px] tracking-[0.08em] text-slate-900">ATESTADO PSICOLÓGICO</h6>
        {[100, 92, 96, 70].map((w, i) => (
          <div key={i} className="my-[7px] h-[7px] rounded bg-slate-100" style={{ width: `${w}%` }} />
        ))}
        <div className="mx-auto mt-5 w-[180px] border-t border-slate-400 pt-1.5 text-center text-[10.5px]">Dra. Ana Souza · CRP 00/000000</div>
      </div>
    </Mock>
  );
}

function FinancePanel() {
  return (
    <Mock title="Financeiro" note="Este mês">
      <div className="mb-3.5 grid grid-cols-3 gap-2.5">
        {[
          ['R$ 8.460', 'Recebido', ''],
          ['R$ 2.180', 'A receber', 'text-[#9a6517]'],
          ['91%', 'Comparecimento', ''],
        ].map(([v, l, c]) => (
          <div key={l} className="rounded-xl bg-[#fbf9f4] p-3">
            <b className={clsx('block text-base tracking-tight sm:text-lg', c)}>{v}</b>
            <small className="text-[11.5px] text-slate-600">{l}</small>
          </div>
        ))}
      </div>
      <PayRow icon={<Wallet className="size-4" />} iconClass="bg-[#e7f3ea] text-[#3f6651]" title="Rafael Lima" text="PIX · pago pelo link · baixa automática" right={<b className="text-[#3f6651]">R$ 220</b>} />
      <PayRow icon={<Wallet className="size-4" />} iconClass="bg-[#fbf3e4] text-[#9a6517]" title="Carlos Almeida" text="Mensalidade · 4 sessões" right={<b>R$ 720</b>} />
      <PayRow
        icon={<FileText className="size-4" />}
        iconClass="bg-slate-100 text-slate-600"
        title="Recibo nº 0042"
        text="Com valor por extenso e o seu cabeçalho"
        right={<span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-bold text-slate-600">Imprimir</span>}
      />
    </Mock>
  );
}

function PayRow(props: { icon: ReactNode; iconClass: string; title: string; text: string; right: ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-t border-slate-200 px-1.5 py-2.5 text-[13px]">
      <span className={clsx('grid size-8 shrink-0 place-items-center rounded-[10px]', props.iconClass)}>{props.icon}</span>
      <div className="min-w-0 flex-1">
        <b>{props.title}</b>
        <small className="block text-[11.5px] text-slate-600">{props.text}</small>
      </div>
      {props.right}
    </div>
  );
}

function OnlinePanel() {
  return (
    <Mock title="Sessão online" note="Sala exclusiva no Google Meet">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div className="relative grid aspect-[4/3] place-items-center rounded-[14px] bg-gradient-to-br from-[#2b463b] to-[#1f3229] text-[#dbe7dd]">
          <span className="grid size-14 place-items-center rounded-full bg-white/10 text-lg font-extrabold">RL</span>
          <small className="absolute bottom-2 left-2.5 text-[11px] opacity-80">Rafael · 09:00</small>
        </div>
        <div className="flex flex-col gap-2 rounded-[14px] bg-[#efeae2] p-3 text-[12.5px]">
          <Bubble time="08:00">Olá, Rafael! Sua sessão é hoje às 09:00. O link da sala é exclusivo deste atendimento.</Bubble>
          <Bubble time="08:00">Responda 1 para confirmar, 2 para cancelar ou 3 para remarcar.</Bubble>
          <Bubble time="08:02" me>
            1
          </Bubble>
          <Bubble time="08:02">Presença confirmada. Até já!</Bubble>
        </div>
      </div>
    </Mock>
  );
}

function Bubble({ time, me, children }: { time: string; me?: boolean; children: ReactNode }) {
  return (
    <div
      className={clsx(
        'max-w-[90%] px-2.5 py-2 text-[#1f2b25] shadow-[0_1px_1px_rgba(0,0,0,0.06)]',
        me ? 'self-end rounded-[10px_10px_2px_10px] bg-[#dcf3d1]' : 'rounded-[10px_10px_10px_2px] bg-[#fff]',
      )}
    >
      {children}
      <small className="block text-right text-[10px] text-[#8a948e]">{time}</small>
    </div>
  );
}

/** Uma prévia para cada aba de recursos, na mesma ordem das abas. */
export const FEATURE_PREVIEWS = [AgendaPanel, BookingPanel, RecordPanel, DocumentPanel, FinancePanel, OnlinePanel];
