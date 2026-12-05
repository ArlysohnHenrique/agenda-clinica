import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ME_KEY, useAuth } from '@/auth/AuthContext';
import { Checkbox } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';

/** Configurações > Agendamento online: o profissional escolhe se aprova os agendamentos feitos pelo site antes de confirmar. */
export function BookingApprovalCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.patch('/users/me/booking-approval', { enabled }),
    onSuccess: (_, enabled) => {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookingOptions });
      toast.success(enabled ? 'Os pedidos do site vão esperar a sua aprovação' : 'Os pedidos do site entram direto na agenda');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });
  return (
    <Card className="p-6">
      <h2 className="font-semibold text-slate-900">Agendamento online</h2>
      <Checkbox
        className="mt-3"
        label="Aprovar os agendamentos feitos pelo site antes de confirmar"
        hint="O horário fica reservado como “Aguardando aprovação” e o paciente recebe a resposta pelo WhatsApp. Sem resposta até 2 horas antes, o pedido é cancelado sozinho. O pagamento pelo link só fica disponível depois de aprovado."
        checked={!!user?.bookingNeedsApproval}
        disabled={toggle.isPending}
        onChange={(e) => toggle.mutate(e.target.checked)}
      />
    </Card>
  );
}
