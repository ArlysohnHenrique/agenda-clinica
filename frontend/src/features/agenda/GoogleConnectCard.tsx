import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Video } from 'lucide-react';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useGoogleStatus } from '@/lib/queries';

/** Mensagens do retorno do login Google (?google=... na volta para esta tela). */
const RESULT_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  conectado: { ok: true, text: 'Conta Google conectada. Agora você pode criar a sala do Meet de cada atendimento.' },
  cancelado: { ok: false, text: 'Conexão com o Google cancelada.' },
  'sem-permissao': { ok: false, text: 'Para criar as salas, marque a permissão do Google Agenda ao conectar.' },
  erro: { ok: false, text: 'Não foi possível conectar a conta Google. Tente de novo.' },
};

/** Conexão da conta Google do profissional (sala do Meet exclusiva para cada atendimento por videochamada). */
export function GoogleConnectCard() {
  const queryClient = useQueryClient();
  const { data: status, isLoading } = useGoogleStatus();
  const [params, setParams] = useSearchParams();

  // Volta do login Google: mostra o resultado e limpa o endereço.
  const result = params.get('google');
  useEffect(() => {
    if (!result) return;
    const message = RESULT_MESSAGES[result] ?? RESULT_MESSAGES.erro;
    if (message.ok) toast.success(message.text);
    else toast.error(message.text);
    void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
    params.delete('google');
    setParams(params, { replace: true });
  }, [result, params, setParams, queryClient]);

  const connect = useMutation({
    mutationFn: () => api.post<{ url: string }>('/google/connect'),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível iniciar a conexão'),
  });

  const disconnect = useMutation({
    mutationFn: () => api.delete<void>('/google'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
      toast.success('Conta Google desconectada');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível desconectar'),
  });

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <Video className="size-4 text-brand-600" /> Videochamada pelo Google Meet
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Cada atendimento por videochamada ganha uma sala exclusiva do Meet, criada no seu Google Agenda, e o link vai para o paciente
        pelo WhatsApp.
      </p>

      <div className="mt-5">
        {isLoading || !status ? (
          <Spinner className="size-5 text-brand-600" />
        ) : !status.configured ? (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            A integração com o Google ainda não foi configurada no servidor da clínica.
          </p>
        ) : status.connected ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              Conectado como <span className="font-medium">{status.email ?? 'conta Google'}</span>.
            </p>
            <Button variant="secondary" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
              Desconectar
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button loading={connect.isPending} onClick={() => connect.mutate()}>
              Conectar conta Google
            </Button>
            <p className="text-xs text-slate-500">
              O sistema só cria e atualiza os eventos dos atendimentos. Os pacientes não são convidados pelo Google: eles pedem para entrar
              na sala e você admite.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
