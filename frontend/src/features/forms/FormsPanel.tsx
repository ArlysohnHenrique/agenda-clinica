import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { AlertTriangle, ClipboardList, Copy, Lock, MessageCircle, Send, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Badge, Card, EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { showSendResult } from '@/features/whatsapp/sendResult';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useForms } from '@/lib/queries';
import type { FormKind, FormRequest } from '@/types';

const KINDS: { id: FormKind; label: string; hint: string }[] = [
  { id: 'ANAMNESIS', label: 'Ficha de anamnese', hint: 'Perguntas abertas: motivo da procura, histórico, saúde, rotina e expectativas.' },
  { id: 'PHQ9', label: 'PHQ-9', hint: 'Rastreio de sintomas depressivos (9 itens, 0 a 27 pontos).' },
  { id: 'GAD7', label: 'GAD-7', hint: 'Rastreio de sintomas de ansiedade (7 itens, 0 a 21 pontos).' },
];

const STATUS: Record<FormRequest['status'], { label: string; className: string }> = {
  PENDING: { label: 'Aguardando resposta', className: 'bg-amber-100 text-amber-800' },
  ANSWERED: { label: 'Respondido', className: 'bg-emerald-100 text-emerald-700' },
  CANCELED: { label: 'Cancelado', className: 'bg-slate-100 text-slate-600' },
  EXPIRED: { label: 'Link vencido', className: 'bg-slate-100 text-slate-600' },
};

const copyLink = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success('Link copiado'));

/**
 * Formulários que o paciente responde pelo link (anamnese, PHQ-9, GAD-7).
 * Como o prontuário: cada profissional vê só os que enviou. A resposta vira um registro no prontuário.
 */
export function FormsPanel({ patientId }: { patientId: string }) {
  const queryClient = useQueryClient();
  const { data: forms = [], isLoading } = useForms(patientId);
  const [kind, setKind] = useState<FormKind>('ANAMNESIS');
  const [viaWhatsApp, setViaWhatsApp] = useState(true);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.forms(patientId) });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível concluir');
  const report = (form: FormRequest) => {
    if (!form.whatsapp) {
      if (form.url) copyLink(form.url);
      return;
    }
    showSendResult(form.whatsapp, {
      success: 'Formulário enviado pelo WhatsApp',
      description: form.title,
      failure: 'O formulário foi criado, mas não saiu pelo WhatsApp',
      copy: form.url ? { label: 'Copiar link', text: form.url } : undefined,
    });
  };

  const create = useMutation({
    mutationFn: () => api.post<FormRequest>(`/patients/${patientId}/forms`, { kind, sendWhatsApp: viaWhatsApp }),
    onSuccess: (form) => {
      report(form);
      refresh();
    },
    onError,
  });
  const resend = useMutation({
    mutationFn: (id: string) => api.post<FormRequest>(`/forms/${id}/resend`),
    onSuccess: report,
    onError,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/forms/${id}/cancel`),
    onSuccess: () => {
      toast.success('Formulário cancelado: o link não vale mais');
      refresh();
    },
    onError,
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <form
        className="space-y-4 lg:col-span-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>O paciente responde pelo link (vale 14 dias). As respostas entram no seu prontuário, criptografadas: só você vê.</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Formulário</legend>
          {KINDS.map((k) => (
            <label
              key={k.id}
              className={`flex cursor-pointer gap-3 rounded-xl p-3 ring-1 ${kind === k.id ? 'bg-brand-50 ring-brand-500' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}
            >
              <input type="radio" name="form-kind" className="mt-1 accent-brand-600" checked={kind === k.id} onChange={() => setKind(k.id)} />
              <span>
                <span className="block text-sm font-medium text-slate-900">{k.label}</span>
                <span className="block text-xs text-slate-500">{k.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="accent-brand-600" checked={viaWhatsApp} onChange={(e) => setViaWhatsApp(e.target.checked)} />
          Enviar o link pelo WhatsApp do sistema
        </label>
        <Button type="submit" loading={create.isPending}>
          {viaWhatsApp ? <Send className="size-4" /> : <Copy className="size-4" />}
          {viaWhatsApp ? 'Enviar formulário' : 'Criar e copiar link'}
        </Button>
        <p className="text-xs text-slate-500">PHQ-9 e GAD-7 são instrumentos de rastreio: a pontuação ajuda, mas não substitui a avaliação clínica.</p>
      </form>

      <div className="lg:col-span-3">
        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : forms.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="Nenhum formulário enviado"
            description="Envie a ficha de anamnese antes da primeira sessão, ou uma escala para acompanhar a evolução do paciente."
          />
        ) : (
          <ul className="space-y-3">
            {forms.map((f) => (
              <li key={f.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-slate-900">{f.title}</p>
                    <Badge className={STATUS[f.status].className}>{STATUS[f.status].label}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Enviado em {format(new Date(f.createdAt), 'dd/MM/yyyy HH:mm')}
                    {f.answeredAt && ` · respondido em ${format(new Date(f.answeredAt), 'dd/MM/yyyy HH:mm')}`}
                    {f.status === 'PENDING' && ` · link vale até ${format(new Date(f.expiresAt), 'dd/MM')}`}
                  </p>
                  {f.result?.score != null && (
                    <p className="mt-3 text-sm text-slate-800">
                      Pontuação: <strong className="text-lg tabular-nums">{f.result.score}</strong> de {f.result.maxScore} ·{' '}
                      <strong>{f.result.severity}</strong>
                    </p>
                  )}
                  {f.result?.risk && (
                    <p className="mt-2 flex items-start gap-2 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      O paciente marcou pensamentos de se ferir ou de que seria melhor estar morto(a) (item 9). Avalie o risco o quanto antes.
                    </p>
                  )}
                  {f.status === 'ANSWERED' && <p className="mt-2 text-xs text-slate-500">As respostas completas estão na aba Prontuário.</p>}
                  {f.status === 'PENDING' && f.url && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => copyLink(f.url!)}>
                        <Copy className="size-4" /> Copiar link
                      </Button>
                      <Button size="sm" variant="secondary" loading={resend.isPending && resend.variables === f.id} onClick={() => resend.mutate(f.id)}>
                        <MessageCircle className="size-4" /> Reenviar pelo WhatsApp
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={cancel.isPending && cancel.variables === f.id}
                        onClick={() => window.confirm('Cancelar este formulário? O link deixa de funcionar.') && cancel.mutate(f.id)}
                      >
                        <X className="size-4" /> Cancelar
                      </Button>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
