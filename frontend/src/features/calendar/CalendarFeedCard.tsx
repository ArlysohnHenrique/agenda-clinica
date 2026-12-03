import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';

const KEY = ['calendar-feed'] as const;

/**
 * Link de calendário para assinar no Google Agenda (ou Outlook/Apple).
 * O endereço é secreto e só aparece uma vez, quando é gerado.
 */
export function CalendarFeedCard() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => api.get<{ active: boolean }>('/users/me/calendar-feed') });
  const [url, setUrl] = useState<string | null>(null);

  const rotate = useMutation({
    mutationFn: () => api.post<{ url: string }>('/users/me/calendar-feed'),
    onSuccess: (result) => {
      setUrl(result.url);
      queryClient.setQueryData(KEY, { active: true });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao gerar o link'),
  });
  const revoke = useMutation({
    mutationFn: () => api.delete('/users/me/calendar-feed'),
    onSuccess: () => {
      setUrl(null);
      queryClient.setQueryData(KEY, { active: false });
      toast.success('Link desativado');
    },
  });

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <CalendarDays className="size-5 text-brand-600" /> Google Agenda
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Veja seus atendimentos no Google Agenda, Outlook ou iPhone. Os eventos mostram só as iniciais do paciente. O Google atualiza a assinatura
        periodicamente, então mudanças podem levar algumas horas para aparecer.
      </p>

      {url ? (
        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
            <code className="min-w-0 flex-1 break-all text-xs text-slate-700">{url}</code>
            <Button variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success('Link copiado'))}>
              <Copy className="size-4" />
            </Button>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Copie o link acima. Ele não será mostrado de novo.</li>
            <li>No Google Agenda (computador), clique em “+” ao lado de “Outras agendas” e escolha “Do URL”.</li>
            <li>Cole o link e confirme.</li>
          </ol>
          <p className="text-xs text-amber-700">Quem tiver este link vê seus horários. Não compartilhe; se vazar, gere um novo.</p>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button loading={rotate.isPending} onClick={() => rotate.mutate()}>
            {data?.active ? 'Gerar novo link' : 'Gerar link do calendário'}
          </Button>
          {data?.active && (
            <Button variant="secondary" loading={revoke.isPending} onClick={() => revoke.mutate()}>
              Desativar link
            </Button>
          )}
        </div>
      )}
      {data?.active && !url && <p className="mt-3 text-xs text-slate-500">Há um link ativo. Gerar um novo desativa o anterior.</p>}
    </Card>
  );
}
