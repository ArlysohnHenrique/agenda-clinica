import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useClinic } from '@/lib/queries';
import type { Patient, WaPrefKey, WaPrefs } from '@/types';
import { clinicSends, WA_MESSAGES } from './messages';

type Choice = 'default' | 'on' | 'off';

/** Mensagens automáticas para este paciente: seguem a clínica, ou viram exceção (sempre / nunca). */
export function PatientMessagesPanel({ patient }: { patient: Patient }) {
  const queryClient = useQueryClient();
  const { data: clinic } = useClinic();
  const prefs = patient.waPrefs ?? {};

  const save = useMutation({
    mutationFn: (waPrefs: WaPrefs | null) => api.patch<Patient>(`/patients/${patient.id}`, { waPrefs }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.patient(patient.id), data);
      toast.success('Preferências salvas');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  if (!clinic) return null;
  if (clinic.whatsappMode !== 'baileys') {
    return <p className="text-sm text-slate-500">As mensagens automáticas do WhatsApp ainda não estão ligadas no sistema.</p>;
  }

  const set = (key: WaPrefKey, choice: Choice) => {
    const next: WaPrefs = { ...prefs };
    if (choice === 'default') delete next[key];
    else next[key] = choice === 'on';
    save.mutate(Object.keys(next).length ? next : null);
  };

  return (
    <div className="space-y-4">
      {!patient.whatsappOptIn && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Este paciente não autorizou receber mensagens no WhatsApp, então nenhuma é enviada. Para mudar, edite o cadastro.
        </p>
      )}
      {!clinic.remindersEnabled && (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">As mensagens automáticas estão desligadas em Configurações &gt; WhatsApp.</p>
      )}
      {!patient.phone && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Cadastre o celular do paciente para ele receber as mensagens.</p>}

      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {WA_MESSAGES.map((m) => {
          const own = prefs[m.key];
          const value: Choice = own === undefined ? 'default' : own ? 'on' : 'off';
          const clinicDefault = clinicSends(clinic, m.key) ? 'envia' : 'não envia';
          return (
            <li key={m.key} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800">{m.label}</p>
                <p className="text-xs text-slate-500">{m.hint}</p>
              </div>
              <select
                aria-label={m.label}
                value={value}
                disabled={save.isPending}
                onChange={(e) => set(m.key, e.target.value as Choice)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
              >
                <option value="default">Padrão da clínica ({clinicDefault})</option>
                <option value="on">Enviar</option>
                <option value="off">Não enviar</option>
              </select>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
