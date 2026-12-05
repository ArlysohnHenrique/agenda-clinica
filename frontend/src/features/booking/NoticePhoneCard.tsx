import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ME_KEY } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';

/**
 * Configurações > Agendamento online (profissional): WhatsApp em que recebe o aviso de cada agendamento feito pelo site.
 * O administrador edita o de todos no editor de valores, na mesma aba.
 */
export function NoticePhoneCard({ current }: { current: string | null }) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(current ?? '');
  useEffect(() => setPhone(current ?? ''), [current]);
  const invalid = phone.trim() !== '' && !/^\d{10,13}$/.test(phone.replace(/\D/g, ''));
  const dirty = phone.trim() !== (current ?? '');

  const save = useMutation({
    mutationFn: () => api.patch('/users/me/notice-phone', { whatsappPhone: phone.trim() || null }),
    onSuccess: () => {
      toast.success('WhatsApp dos avisos salvo');
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookingOptions });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <MessageCircle className="size-4 text-brand-600" /> WhatsApp para os avisos
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Recebe pelo WhatsApp do sistema o aviso de cada agendamento feito pelo site. Também aparece para o paciente como contato nas mensagens.
      </p>
      <form
        className="mt-4 flex max-w-md flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid && dirty) save.mutate();
        }}
      >
        <Input
          label="Celular com DDD"
          type="tel"
          inputMode="tel"
          placeholder="(11) 99999-0000"
          maxLength={20}
          containerClassName="min-w-56 flex-1"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={invalid ? 'Informe o celular com DDD' : undefined}
        />
        <Button type="submit" loading={save.isPending} disabled={invalid || !dirty}>
          Salvar
        </Button>
      </form>
    </Card>
  );
}
