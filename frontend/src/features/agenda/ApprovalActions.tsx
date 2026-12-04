import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { showSendResult } from '@/features/whatsapp/sendResult';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import type { Appointment, DecisionResult } from '@/types';

/** Aprovar ou recusar um pedido feito pelo site. O paciente recebe a resposta pelo WhatsApp do sistema. */
export function ApprovalActions({ appointment, onDone, size = 'sm' }: { appointment: Pick<Appointment, 'id'>; onDone?: () => void; size?: 'sm' | 'md' }) {
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (approve: boolean) => api.post<DecisionResult>(`/appointments/${appointment.id}/${approve ? 'approve' : 'decline'}`),
    onSuccess: (result, approve) => {
      showSendResult(result.whatsapp, {
        success: approve ? 'Aprovado: o paciente recebeu a confirmação pelo WhatsApp' : 'Recusado: o paciente foi avisado pelo WhatsApp',
        failure: approve ? 'Aprovado, mas o aviso não saiu pelo WhatsApp' : 'Recusado, mas o aviso não saiu pelo WhatsApp',
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      onDone?.();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível responder o pedido'),
  });
  return (
    <div className="flex flex-wrap gap-2">
      <Button size={size} loading={decide.isPending && decide.variables === true} disabled={decide.isPending} onClick={() => decide.mutate(true)}>
        <Check className="size-4" /> Aprovar
      </Button>
      <Button
        size={size}
        variant="secondary"
        loading={decide.isPending && decide.variables === false}
        disabled={decide.isPending}
        onClick={() => window.confirm('Recusar este pedido? O horário volta a ficar livre e o paciente é avisado.') && decide.mutate(false)}
      >
        <X className="size-4" /> Recusar
      </Button>
    </div>
  );
}
