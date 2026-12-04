import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, MessageCircle, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { showSendResult, type SendNowResult } from '@/features/whatsapp/sendResult';
import { api, ApiError } from '@/lib/api';

const linkKey = (patientId: string) => ['patients', patientId, 'portal-link'] as const;

const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success('Link copiado'));

/**
 * Link pessoal do paciente: ele vê as próximas sessões, remarca ou cancela até 24 h antes, paga,
 * responde formulários e pega horários da lista de espera. Sem senha; gerar outro desativa o anterior.
 */
export function PortalLinkButton({ patientId }: { patientId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <KeyRound className="size-4" /> Link do paciente
      </Button>
      <PortalLinkModal patientId={patientId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function PortalLinkModal({ patientId, open, onClose }: { patientId: string; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: linkKey(patientId),
    queryFn: () => api.get<{ url: string }>(`/patients/${patientId}/portal-link`),
    enabled: open,
  });
  const send = useMutation({
    mutationFn: () => api.post<SendNowResult & { url: string }>(`/patients/${patientId}/portal-link/send`),
    onSuccess: (result) =>
      showSendResult(result, {
        success: 'Link enviado pelo WhatsApp',
        failure: 'O link não saiu pelo WhatsApp',
        copy: { label: 'Copiar link', text: result.url },
      }),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível enviar'),
  });
  const reset = useMutation({
    mutationFn: () => api.post<{ url: string }>(`/patients/${patientId}/portal-link/reset`),
    onSuccess: (result) => {
      queryClient.setQueryData(linkKey(patientId), result);
      toast.success('Novo link gerado', { description: 'O link anterior parou de funcionar.' });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível gerar outro link'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Link do paciente"
      description="Pelo link, o paciente vê as próximas sessões, remarca ou cancela até 24 h antes, paga, responde formulários e pega horários da lista de espera. Não precisa de senha."
    >
      {isLoading || !data ? (
        <Spinner className="mx-auto size-5 text-brand-600" />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
            <code className="min-w-0 flex-1 truncate text-xs text-slate-700">{data.url}</code>
            <Button size="sm" variant="ghost" aria-label="Copiar link" onClick={() => copy(data.url)}>
              <Copy className="size-4" />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button loading={send.isPending} onClick={() => send.mutate()}>
              <MessageCircle className="size-4" /> Enviar pelo WhatsApp
            </Button>
            <Button variant="secondary" onClick={() => copy(data.url)}>
              <Copy className="size-4" /> Copiar link
            </Button>
          </div>
          <div className="border-t border-slate-100 pt-4">
            <Button
              size="sm"
              variant="ghost"
              loading={reset.isPending}
              onClick={() => window.confirm('Gerar um novo link? O link atual para de funcionar na hora.') && reset.mutate()}
            >
              <RefreshCw className="size-4" /> Gerar novo link
            </Button>
            <p className="mt-1 text-xs text-slate-500">Use se o link foi parar com outra pessoa.</p>
          </div>
        </div>
      )}
    </Modal>
  );
}
