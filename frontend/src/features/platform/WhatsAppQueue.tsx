import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { formatDateTime, platformKeys } from './types';

export const KIND_LABEL: Record<string, string> = {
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

type WaStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

const STATUS: Record<WaStatus, { label: string; tone: string }> = {
  PENDING: { label: 'Na fila', tone: 'bg-amber-100 text-amber-800' },
  SENT: { label: 'Enviada', tone: 'bg-emerald-100 text-emerald-800' },
  FAILED: { label: 'Falhou', tone: 'bg-rose-100 text-rose-800' },
  SKIPPED: { label: 'Ignorada', tone: 'bg-slate-100 text-slate-600' },
};

interface WaQueueItem {
  id: string;
  kind: string;
  status: WaStatus;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  appointmentStartsAt: string | null;
  clinic: { id: string; name: string };
}

interface WaQueuePage {
  items: WaQueueItem[];
  nextCursor: string | null;
  clinics: { id: string; name: string }[];
}

/** Fila de mensagens do WhatsApp de todas as clínicas (sem nome nem telefone do paciente). */
export function WhatsAppQueue() {
  const [status, setStatus] = useState<WaStatus | ''>('');
  const [clinicId, setClinicId] = useState('');
  const query = useInfiniteQuery({
    queryKey: platformKeys.whatsappMessages(status, clinicId),
    queryFn: ({ pageParam }) =>
      api.get<WaQueuePage>(
        `/platform/whatsapp/messages?${new URLSearchParams({ ...(status && { status }), ...(clinicId && { clinicId }), ...(pageParam && { cursor: pageParam }) })}`,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const queryClient = useQueryClient();
  const [confirmClean, setConfirmClean] = useState(false);
  const cleanup = useMutation({
    mutationFn: () => api.post<{ deleted: number }>('/platform/whatsapp/messages/cleanup'),
    onSuccess: ({ deleted }) => {
      setConfirmClean(false);
      toast.success(deleted ? `${deleted} ${deleted === 1 ? 'registro apagado' : 'registros apagados'}` : 'Nada para apagar: não há registros com mais de 7 dias');
      queryClient.invalidateQueries({ queryKey: ['platform', 'whatsapp', 'messages'] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao falar com o servidor'),
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const clinics = query.data?.pages[0]?.clinics ?? [];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-slate-900">Fila de mensagens</h3>
          <p className="text-sm text-slate-500">Da mais nova para a mais antiga. Sem nome nem telefone do paciente.</p>
        </div>
        <Select label="Situação" containerClassName="w-40" value={status} onChange={(e) => setStatus(e.target.value as WaStatus | '')}>
          <option value="">Todas</option>
          {(Object.keys(STATUS) as WaStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS[s].label}
            </option>
          ))}
        </Select>
        <Select label="Clínica" containerClassName="w-56" value={clinicId} onChange={(e) => setClinicId(e.target.value)}>
          <option value="">Todas</option>
          {clinics.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Button variant="secondary" aria-label="Atualizar a fila" loading={query.isRefetching} onClick={() => query.refetch()}>
          <RefreshCw className="size-4" />
        </Button>
        <Button variant="secondary" onClick={() => setConfirmClean(true)}>
          <Trash2 className="size-4" /> Limpar
        </Button>
      </div>

      {query.isLoading ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="mt-6 rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Nenhuma mensagem.</p>
      ) : (
        // Mostra 5 mensagens por vez; as outras aparecem rolando.
        <div className="mt-5 max-h-[17rem] overflow-auto rounded-xl border border-slate-100">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-white text-xs text-slate-500 shadow-[0_1px_0_var(--color-slate-100)]">
              <tr className="border-b border-slate-100">
                <th className="py-2 pl-3 pr-3 font-medium">Criada</th>
                <th className="py-2 pr-3 font-medium">Clínica</th>
                <th className="py-2 pr-3 font-medium">Tipo</th>
                <th className="py-2 pr-3 font-medium">Atendimento</th>
                <th className="py-2 pr-3 font-medium">Situação</th>
                <th className="py-2 pr-3 font-medium">Enviada / erro</th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.id} className="h-12 border-b border-slate-50 align-top last:border-0">
                  <td className="whitespace-nowrap py-2 pl-3 pr-3 text-slate-600">{formatDateTime(m.createdAt)}</td>
                  <td className="py-2 pr-3 text-slate-800">{m.clinic.name}</td>
                  <td className="py-2 pr-3 text-slate-700">{KIND_LABEL[m.kind] ?? m.kind}</td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{formatDateTime(m.appointmentStartsAt)}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[m.status].tone}`}>{STATUS[m.status].label}</span>
                  </td>
                  <td className="py-2 pr-3 text-slate-600">
                    {m.error ? <span className="text-xs text-rose-700">{m.error}</span> : formatDateTime(m.sentAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {query.hasNextPage && (
        <div className="mt-4 text-center">
          <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
            Carregar mais
          </Button>
        </div>
      )}

      <Modal open={confirmClean} onClose={() => setConfirmClean(false)} title="Limpar a fila do WhatsApp?">
        <p className="text-sm text-slate-600">
          Apaga de vez os registros de todas as clínicas com mais de 7 dias (enviadas, com falha e ignoradas). As mensagens que ainda vão sair e as dos
          últimos 7 dias ficam: elas ligam as respostas dos pacientes e evitam mandar o mesmo aviso duas vezes.
        </p>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" onClick={() => setConfirmClean(false)}>
            Cancelar
          </Button>
          <Button variant="danger" loading={cleanup.isPending} onClick={() => cleanup.mutate()}>
            Apagar registros
          </Button>
        </div>
      </Modal>
    </Card>
  );
}
