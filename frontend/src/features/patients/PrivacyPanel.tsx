import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Download, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import type { Patient } from '@/types';

/** Direitos do titular (LGPD): ver consentimentos, exportar dados e anonimizar. Só administrador. */
export function PrivacyPanel({ patient }: { patient: Patient }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');

  const exportMutation = useMutation({
    mutationFn: () => api.get<unknown>(`/patients/${patient.id}/export`),
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dados-paciente-${format(new Date(), 'yyyy-MM-dd')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Arquivo gerado. Entregue ao paciente por um canal seguro.');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao exportar'),
  });

  const anonymizeMutation = useMutation({
    mutationFn: () => api.post(`/patients/${patient.id}/anonymize`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patientsAll });
      toast.success('Dados do paciente anonimizados');
      navigate('/pacientes', { replace: true });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao anonimizar'),
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="space-y-3">
        <h3 className="font-semibold text-slate-900">Consentimentos</h3>
        <ConsentRow
          ok={!!patient.consentAt}
          label="Uso dos dados pessoais"
          detail={patient.consentAt ? `Autorizado em ${format(new Date(patient.consentAt), 'dd/MM/yyyy HH:mm')}` : 'Não registrado. Edite o cadastro para registrar.'}
        />
        <ConsentRow ok={patient.whatsappOptIn} label="Lembretes por WhatsApp" detail={patient.whatsappOptIn ? 'Autorizado' : 'Não autorizado'} />
      </section>

      <section className="space-y-4">
        <div className="rounded-2xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-900">Exportar dados</h3>
          <p className="mt-1 text-sm text-slate-500">Gera um arquivo com cadastro, atendimentos e pagamentos, para atender a um pedido de acesso do paciente.</p>
          <Button variant="secondary" className="mt-3" loading={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
            <Download className="size-4" /> Baixar dados (JSON)
          </Button>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4">
          <h3 className="font-semibold text-rose-900">Eliminar dados pessoais</h3>
          <p className="mt-1 text-sm text-rose-800/80">
            Apaga nome, CPF, contatos e observações e cancela atendimentos futuros. Não pode ser desfeito. Se o paciente tiver prontuário, a
            eliminação é bloqueada: a lei exige guardar o prontuário por no mínimo 20 anos.
          </p>
          <Button variant="danger" className="mt-3" onClick={() => setConfirming(true)}>
            Anonimizar paciente
          </Button>
        </div>
      </section>

      <Modal open={confirming} onClose={() => setConfirming(false)} title="Anonimizar paciente?" description="Esta ação não pode ser desfeita.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            anonymizeMutation.mutate();
          }}
        >
          <label className="block text-sm text-slate-700" htmlFor="confirm-name">
            Para confirmar, digite <strong>{patient.name}</strong>
          </label>
          <input
            id="confirm-name"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="h-11 w-full rounded-xl border border-slate-200 px-3.5 text-sm focus:border-rose-400 focus:outline-none focus:ring-4 focus:ring-rose-100"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" disabled={typed.trim() !== patient.name} loading={anonymizeMutation.isPending}>
              Anonimizar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function ConsentRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  const Icon = ok ? ShieldCheck : ShieldAlert;
  return (
    <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3.5">
      <Icon className={ok ? 'size-5 text-emerald-600' : 'size-5 text-amber-600'} />
      <div>
        <p className="text-sm font-medium text-slate-800">{label}</p>
        <p className="text-xs text-slate-500">{detail}</p>
      </div>
    </div>
  );
}
