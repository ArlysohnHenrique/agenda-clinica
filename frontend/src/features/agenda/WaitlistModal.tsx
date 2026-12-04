import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ListPlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { formatPhone } from '@/lib/format';
import { queryKeys, useTeam, useWaitlist } from '@/lib/queries';
import type { WaitlistEntry } from '@/types';
import { PatientPicker, type PickedPatient } from './PatientPicker';

/**
 * Lista de espera por profissional. Quando uma sessão dele é cancelada, todos da lista recebem o horário
 * pelo WhatsApp, com o link pessoal; quem marcar primeiro fica com ele (e sai da lista).
 */
export function WaitlistModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { user, hasRole } = useAuth();
  const isProfessional = hasRole('PROFESSIONAL');
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && (m.role === 'PROFESSIONAL' || m.role === 'ADMIN'));
  const { data: entries = [], isLoading } = useWaitlist(open);

  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [professionalId, setProfessionalId] = useState(isProfessional ? (user?.id ?? '') : professionals.length === 1 ? professionals[0].id : '');
  const [notes, setNotes] = useState('');

  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.waitlist });
  const add = useMutation({
    mutationFn: () => api.post<WaitlistEntry>('/waitlist', { patientId: patient!.id, professionalId, notes: notes.trim() || undefined }),
    onSuccess: () => {
      toast.success('Paciente na lista de espera');
      setPatient(null);
      setNotes('');
      refresh();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível adicionar'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/waitlist/${id}`),
    onSuccess: refresh,
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível tirar da lista'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lista de espera"
      description="Quando uma sessão é cancelada, todos da lista do profissional recebem o horário pelo WhatsApp. Quem marcar primeiro pelo link fica com ele."
    >
      <form
        className="space-y-3 rounded-xl bg-slate-50 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (patient && professionalId) add.mutate();
        }}
      >
        <PatientPicker value={patient} onChange={setPatient} />
        {!isProfessional && (
          <Select label="Profissional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)}>
            <option value="">Selecione</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
        <Input label="Preferências (opcional)" placeholder="Ex.: manhãs, só online" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <Button type="submit" loading={add.isPending} disabled={!patient || !professionalId}>
          <ListPlus className="size-4" /> Adicionar à lista
        </Button>
      </form>

      <div className="mt-5">
        <h3 className="mb-2 text-sm font-semibold text-slate-800">Na lista ({entries.length})</h3>
        {isLoading ? (
          <Spinner className="mx-auto size-5 text-brand-600" />
        ) : entries.length === 0 ? (
          <p className="text-sm text-slate-500">Ninguém na lista de espera.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {entries.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-2 p-3">
                <div className="min-w-0 text-sm">
                  <Link to={`/pacientes/${e.patient.id}`} onClick={onClose} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {e.patient.name}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {!isProfessional && `${e.professional.name} · `}
                    desde {format(new Date(e.createdAt), 'dd/MM')}
                    {e.lastOfferAt && ` · último aviso ${format(new Date(e.lastOfferAt), "dd/MM 'às' HH:mm")}`}
                  </p>
                  {e.notes && <p className="text-xs text-slate-600">{e.notes}</p>}
                  {(!e.patient.whatsappOptIn || !e.patient.phone) && (
                    <p className="text-xs text-amber-700">Sem WhatsApp autorizado: não recebe o aviso automático {e.patient.phone ? `(ligue: ${formatPhone(e.patient.phone)})` : ''}</p>
                  )}
                </div>
                <Button size="sm" variant="ghost" aria-label="Tirar da lista" loading={remove.isPending && remove.variables === e.id} onClick={() => remove.mutate(e.id)}>
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
