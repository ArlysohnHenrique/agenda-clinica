import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Lock, NotebookPen } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/auth/AuthContext';
import { api, ApiError } from '@/lib/api';
import { queryKeys, usePatientAppointments, useRecords } from '@/lib/queries';
import type { ClinicalRecord } from '@/types';

const MAX_LENGTH = 20_000;

/**
 * Prontuário do paciente: só os registros do profissional logado.
 * Registros não são editados nem apagados; uma correção é um novo registro.
 */
export function RecordsPanel({ patientId }: { patientId: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: records = [], isLoading } = useRecords(patientId);
  const { data: appointments = [] } = usePatientAppointments(patientId);
  const [content, setContent] = useState('');
  const [appointmentId, setAppointmentId] = useState('');

  const myAppointments = appointments.filter((a) => a.professional.id === user?.id && a.status !== 'CANCELED');

  const mutation = useMutation({
    mutationFn: () => api.post<ClinicalRecord>(`/patients/${patientId}/records`, { content, appointmentId: appointmentId || undefined }),
    onSuccess: () => {
      setContent('');
      setAppointmentId('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.records(patientId) });
      toast.success('Registro salvo no prontuário');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar o registro'),
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <form
        className="space-y-4 lg:col-span-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (content.trim()) mutation.mutate();
        }}
      >
        <div className="flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>Só você vê os seus registros. O texto é criptografado e, depois de salvo, não pode ser alterado nem apagado.</p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="record-content" className="block text-sm font-medium text-slate-700">
            Novo registro
          </label>
          <textarea
            id="record-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={MAX_LENGTH}
            rows={9}
            placeholder="Queixa, evolução, conduta…"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
          />
          <p className="text-right text-xs text-slate-400">
            {content.length.toLocaleString('pt-BR')} / {MAX_LENGTH.toLocaleString('pt-BR')}
          </p>
        </div>
        {myAppointments.length > 0 && (
          <Select label="Atendimento (opcional)" value={appointmentId} onChange={(e) => setAppointmentId(e.target.value)}>
            <option value="">Sem vínculo</option>
            {myAppointments.map((a) => (
              <option key={a.id} value={a.id}>
                {format(new Date(a.startsAt), "dd/MM/yyyy 'às' HH:mm")}
              </option>
            ))}
          </Select>
        )}
        <Button type="submit" loading={mutation.isPending} disabled={!content.trim()}>
          Salvar registro
        </Button>
      </form>

      <div className="lg:col-span-3">
        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : records.length === 0 ? (
          <EmptyState icon={NotebookPen} title="Nenhum registro seu ainda" description="Os registros aparecem aqui, do mais recente para o mais antigo." />
        ) : (
          <ol className="relative space-y-5 border-l border-slate-200 pl-6">
            {records.map((record) => (
              <li key={record.id} className="relative">
                <span className="absolute -left-[31px] top-1.5 size-3 rounded-full border-2 border-white bg-brand-600" />
                <p className="text-xs font-medium text-slate-500">
                  {format(new Date(record.createdAt), "d 'de' MMMM 'de' yyyy, HH:mm", { locale: ptBR })}
                  {record.appointment && ` · atendimento de ${format(new Date(record.appointment.startsAt), 'dd/MM HH:mm')}`}
                </p>
                <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-800">{record.content}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
