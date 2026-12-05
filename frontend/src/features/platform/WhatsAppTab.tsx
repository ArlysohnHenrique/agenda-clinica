import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, MessageCircle, QrCode, Unplug } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { formatDateTime, platformKeys } from './types';
import { WhatsAppTemplatesEditor } from './WhatsAppTemplatesEditor';

interface WhatsAppStatus {
  provider: 'none' | 'meta' | 'baileys';
  state: 'off' | 'connecting' | 'qr' | 'open';
  qr: string | null;
  phone: string | null;
  connectedAt: string | null;
  lastError: string | null;
  sentToday: number;
  failedToday: number;
  pending: number;
  recentFailures: { kind: string; error: string | null; createdAt: string }[];
}

const KIND_LABEL: Record<string, string> = {
  BOOKED: 'Agendamento',
  REMINDER_24H: 'Lembrete 24h',
  REMINDER_2H: 'Lembrete 2h',
  CANCELED: 'Cancelamento',
  RESCHEDULED: 'Mudança de horário',
  BIRTHDAY: 'Aniversário',
  PAYMENT: 'Cobrança',
  MEETING_LINK: 'Link da sala',
  REMINDER_MANUAL: 'Lembrete (botão)',
  MONTHLY_CHARGE: 'Mensalidade',
  PACKAGE_CHARGE: 'Pacote',
  FORM_LINK: 'Formulário',
  BOOKING_PENDING: 'Pedido recebido',
  BOOKING_APPROVED: 'Pedido aprovado',
  BOOKING_DECLINED: 'Pedido recusado',
  WAITLIST_OFFER: 'Lista de espera',
  PORTAL_LINK: 'Link do paciente',
  PRO_NEW_BOOKING: 'Aviso ao profissional',
  BOOKING_LINK: 'Link do autoagendamento',
};

const formatPhone = (digits: string) => {
  const d = digits.replace(/^55/, '');
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : digits;
};

/** WhatsApp da plataforma (conexão própria pelo QR Code): manda as mensagens automáticas de todas as clínicas. */
export function WhatsAppTab() {
  const queryClient = useQueryClient();
  const [confirmOff, setConfirmOff] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: platformKeys.whatsapp,
    queryFn: () => api.get<WhatsAppStatus>('/platform/whatsapp'),
    // Enquanto conecta ou espera a leitura do QR Code, atualiza a cada 2 segundos.
    refetchInterval: (q) => (q.state.data && (q.state.data.state === 'qr' || q.state.data.state === 'connecting') ? 2_000 : 15_000),
  });
  const onDone = (next: WhatsAppStatus) => queryClient.setQueryData(platformKeys.whatsapp, next);
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Erro ao falar com o servidor');
  const connect = useMutation({ mutationFn: () => api.post<WhatsAppStatus>('/platform/whatsapp/connect'), onSuccess: onDone, onError });
  const disconnect = useMutation({
    mutationFn: () => api.post<WhatsAppStatus>('/platform/whatsapp/disconnect'),
    onSuccess: (next) => {
      onDone(next);
      setConfirmOff(false);
      toast.success('WhatsApp desconectado');
    },
    onError,
  });

  if (isLoading || !data) return <Loading />;
  const open = data.state === 'open';

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${open ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
              <MessageCircle className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-slate-900">WhatsApp do sistema</h2>
              <p className="text-sm text-slate-500">
                Envia a confirmação do agendamento, os lembretes de 24h e 2h, os avisos de cancelamento, as cobranças e os parabéns de todas as clínicas, e lê
                as respostas 1, 2 e 3 dos pacientes.
              </p>
            </div>
          </div>

          <div className="mt-6">
            {open && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 p-4">
                <CheckCircle2 className="size-5 text-emerald-600" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-emerald-900">Conectado{data.phone ? ` ao número ${formatPhone(data.phone)}` : ''}</p>
                  <p className="text-xs text-emerald-800/80">Desde {formatDateTime(data.connectedAt)}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setConfirmOff(true)}>
                  <Unplug className="size-4" /> Desconectar
                </Button>
              </div>
            )}

            {data.state === 'connecting' && (
              <p className="flex items-center gap-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
                <Loader2 className="size-4 animate-spin" /> Conectando ao WhatsApp…
              </p>
            )}

            {data.state === 'qr' && data.qr && (
              <div className="flex flex-col items-center gap-4 rounded-xl border border-slate-200 p-5 sm:flex-row sm:items-start">
                <img src={data.qr} alt="QR Code para conectar o WhatsApp" className="size-56 rounded-lg border border-slate-100" />
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
                  <li>No celular com o chip do sistema, abra o WhatsApp.</li>
                  <li>
                    Toque em <strong>Mais opções</strong> (⋮) ou <strong>Configurações</strong> e depois em <strong>Aparelhos conectados</strong>.
                  </li>
                  <li>
                    Toque em <strong>Conectar um aparelho</strong> e aponte a câmera para este código.
                  </li>
                  <li className="text-slate-500">O código muda a cada poucos segundos; esta tela acompanha sozinha.</li>
                </ol>
              </div>
            )}

            {data.state === 'off' && (
              <div className="space-y-3">
                {data.lastError && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{data.lastError}</p>}
                <Button loading={connect.isPending} onClick={() => connect.mutate()}>
                  <QrCode className="size-4" /> Conectar WhatsApp
                </Button>
                {data.provider !== 'baileys' && (
                  <p className="text-xs text-slate-500">
                    Ao conectar, as mensagens automáticas passam a sair por este número (no lugar da configuração atual).
                  </p>
                )}
              </div>
            )}
            {open && data.lastError && <p className="mt-3 text-sm text-amber-700">{data.lastError}</p>}
          </div>

          <div className="mt-6 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
            <p className="font-medium text-slate-800">Para o número não ser bloqueado pelo WhatsApp</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Use um chip só para o sistema, nunca o WhatsApp pessoal de alguém.</li>
              <li>Antes de ligar, use o número normalmente por alguns dias (conversas comuns).</li>
              <li>O sistema já manda só para quem autorizou, com intervalo entre as mensagens e textos variados.</li>
              <li>Deixe um segundo chip de reserva: se o número for bloqueado, é só conectar o outro aqui.</li>
            </ul>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="font-semibold text-slate-900">Últimas 24 horas</h3>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <Stat label="Enviadas" value={data.sentToday} />
              <Stat label="Com falha" value={data.failedToday} tone={data.failedToday ? 'text-rose-600' : undefined} />
              <Stat label="Na fila" value={data.pending} />
            </dl>
          </Card>
          {data.recentFailures.length > 0 && (
            <Card className="p-5">
              <h3 className="font-semibold text-slate-900">Últimas falhas</h3>
              <ul className="mt-3 space-y-2 text-sm">
                {data.recentFailures.map((f, i) => (
                  <li key={i}>
                    <p className="text-slate-700">
                      {KIND_LABEL[f.kind] ?? f.kind} · <span className="text-slate-500">{formatDateTime(f.createdAt)}</span>
                    </p>
                    <p className="text-xs text-rose-700">{f.error}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Modal open={confirmOff} onClose={() => setConfirmOff(false)} title="Desconectar o WhatsApp?">
          <p className="text-sm text-slate-600">
            As mensagens automáticas param até alguém conectar um número de novo pelo QR Code. Nada que já foi enviado é apagado.
          </p>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={() => setConfirmOff(false)}>
              Cancelar
            </Button>
            <Button variant="danger" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
              Desconectar
            </Button>
          </div>
        </Modal>
      </div>
      <WhatsAppTemplatesEditor />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-2">
      <dd className={`text-xl font-semibold ${tone ?? 'text-slate-900'}`}>{value}</dd>
      <dt className="text-xs text-slate-500">{label}</dt>
    </div>
  );
}
