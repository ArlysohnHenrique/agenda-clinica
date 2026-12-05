import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Copy, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { formatPhone } from '@/lib/format';
import { useClinic, useTeam } from '@/lib/queries';
import { useDebounce } from '@/lib/useDebounce';
import type { Paginated, Patient } from '@/types';

const PAGE_SIZE = 50;
/** Igual ao limite do servidor por envio. */
const MAX_SELECTED = 100;

interface SendResult {
  queued: number;
  skipped: { name: string; reason: string }[];
}

/** Por que o paciente não pode receber pelo WhatsApp do sistema (ou null se pode). */
function blockedReason(p: Patient): string | null {
  if (!p.phone) return 'sem celular';
  if (!p.whatsappOptIn) return 'não autorizou WhatsApp';
  return null;
}

/**
 * Link do autoagendamento: a equipe escolhe os pacientes e o sistema manda a página de agendamento
 * pelo WhatsApp do sistema (as mensagens saem aos poucos pela fila).
 */
export function BookingLinkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, hasRole } = useAuth();
  const isProfessional = hasRole('PROFESSIONAL');
  const { data: clinic, isLoading: loadingClinic } = useClinic();
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));

  const [professionalId, setProfessionalId] = useState(isProfessional ? (user?.id ?? '') : '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<string, string>>(() => new Map());
  const q = useDebounce(search.trim());

  const patientsQuery = useQuery({
    queryKey: ['patients', 'booking-link', q, page],
    queryFn: () => api.get<Paginated<Patient>>('/patients', { q, page, pageSize: PAGE_SIZE, archived: false }),
    placeholderData: keepPreviousData,
    enabled: open,
  });
  const patients = patientsQuery.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((patientsQuery.data?.total ?? 0) / PAGE_SIZE));

  const url = useMemo(() => {
    if (!clinic?.slug) return null;
    const base = `${window.location.origin}/agendar/${clinic.slug}`;
    return professionalId ? `${base}?profissional=${professionalId}` : base;
  }, [clinic?.slug, professionalId]);

  const toggle = (p: Patient) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(p.id)) next.delete(p.id);
      else if (next.size < MAX_SELECTED) next.set(p.id, p.name);
      else toast.warning(`Escolha no máximo ${MAX_SELECTED} pacientes por vez`);
      return next;
    });
  const selectable = patients.filter((p) => !blockedReason(p));
  const allOnPage = selectable.length > 0 && selectable.every((p) => selected.has(p.id));
  const togglePage = () =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (allOnPage) selectable.forEach((p) => next.delete(p.id));
      else selectable.forEach((p) => next.size < MAX_SELECTED && next.set(p.id, p.name));
      return next;
    });

  const send = useMutation({
    mutationFn: () => api.post<SendResult>('/booking-link/send', { patientIds: [...selected.keys()], professionalId: professionalId || null }),
    onSuccess: (result) => {
      if (result.queued) {
        toast.success(`Link a caminho de ${result.queued} ${result.queued === 1 ? 'paciente' : 'pacientes'}`, {
          description: 'As mensagens saem aos poucos pelo WhatsApp do sistema, em alguns minutos.',
        });
      }
      if (result.skipped.length) {
        toast.warning(`${result.skipped.length} não ${result.skipped.length === 1 ? 'recebe' : 'recebem'} o link`, {
          description: result.skipped.map((s) => `${s.name}: ${s.reason}`).join(' · '),
          duration: 15_000,
        });
      }
      setSelected(new Map());
      if (result.queued) onClose();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível enviar'),
  });

  const copy = () => url && void navigator.clipboard.writeText(url).then(() => toast.success('Link copiado'));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Link do autoagendamento"
      description="Escolha os pacientes: cada um recebe pelo WhatsApp do sistema o link para marcar a sessão sozinho."
    >
      {loadingClinic ? (
        <Spinner className="mx-auto size-5 text-brand-600" />
      ) : !clinic?.onlineBookingEnabled || !url ? (
        <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          O agendamento online está desligado.{' '}
          {hasRole('ADMIN') ? (
            <Link to="/configuracoes?aba=agendamento" onClick={onClose} className="font-medium underline">
              Ligue em Configurações &gt; Agendamento online
            </Link>
          ) : (
            'Peça ao administrador para ligar em Configurações > Agendamento online'
          )}{' '}
          para ter o link.
        </div>
      ) : (
        <div className="space-y-4">
          {!isProfessional && professionals.length > 1 && (
            <Select label="O link abre com" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
              <option value="">Todos os profissionais (o paciente escolhe)</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
            <code className="min-w-0 flex-1 truncate text-xs text-slate-700">{url}</code>
            <Button size="sm" variant="ghost" aria-label="Copiar link" onClick={copy}>
              <Copy className="size-4" />
            </Button>
          </div>

          <Input
            label="Pacientes"
            type="search"
            placeholder="Buscar por nome, CPF ou celular"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />

          <div className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-sm">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input type="checkbox" className="size-4 accent-brand-600" checked={allOnPage} disabled={!selectable.length} onChange={togglePage} />
                Marcar todos {pages > 1 ? 'desta página' : ''}
              </label>
              <span className="text-slate-500">{selected.size} escolhido(s)</span>
            </div>
            {patientsQuery.isLoading ? (
              <Spinner className="mx-auto my-6 size-5 text-brand-600" />
            ) : patients.length === 0 ? (
              <p className="p-4 text-center text-sm text-slate-500">{q ? 'Nenhum paciente encontrado.' : 'Nenhum paciente cadastrado.'}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {patients.map((p) => {
                  const blocked = blockedReason(p);
                  return (
                    <li key={p.id}>
                      <label className={clsx('flex items-center gap-3 px-3 py-2.5 text-sm', blocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-slate-50')}>
                        <input
                          type="checkbox"
                          className="size-4 accent-brand-600"
                          checked={selected.has(p.id)}
                          disabled={!!blocked}
                          onChange={() => toggle(p)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-slate-900">{p.name}</span>
                          <span className="block text-xs text-slate-500">{blocked ? `Não recebe: ${blocked}` : formatPhone(p.phone)}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-sm">
                <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                  Anterior
                </Button>
                <span className="text-slate-500">
                  Página {page} de {pages}
                </span>
                <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((n) => n + 1)}>
                  Próxima
                </Button>
              </div>
            )}
          </div>

          <Button className="w-full" loading={send.isPending} disabled={!selected.size} onClick={() => send.mutate()}>
            <Send className="size-4" /> {selected.size ? `Enviar pelo WhatsApp para ${selected.size}` : 'Escolha os pacientes'}
          </Button>
        </div>
      )}
    </Modal>
  );
}
