import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ME_KEY } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import { centsToInput, parseMoney } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import type { BookingOptions } from '@/types';

/** Configurações → Agendamento online: valor de 30 min, de 1 hora e WhatsApp de cada profissional. */
export function BookingOptionsEditor() {
  const { data: professionals } = useQuery({ queryKey: queryKeys.bookingOptions, queryFn: () => api.get<BookingOptions[]>('/clinic/booking-options') });
  if (!professionals?.length) return null;
  return (
    <div className="mt-6 border-t border-slate-100 pt-5">
      <h3 className="text-sm font-semibold text-slate-900">Duração, valores e aviso</h3>
      <p className="mb-4 mt-1 text-sm text-slate-500">
        O paciente escolhe entre 30 minutos e 1 hora (só aparecem as durações com valor) e pode pagar na hora. O profissional recebe o aviso do novo
        agendamento no WhatsApp abaixo, enviado pelo WhatsApp do sistema.
      </p>
      <div className="space-y-4">
        {professionals.map((p) => (
          <ProfessionalRow key={p.id} options={p} showName={professionals.length > 1} />
        ))}
      </div>
    </div>
  );
}

function ProfessionalRow({ options, showName }: { options: BookingOptions; showName: boolean }) {
  const queryClient = useQueryClient();
  const [price30, setPrice30] = useState('');
  const [price60, setPrice60] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [needsApproval, setNeedsApproval] = useState(false);

  useEffect(() => {
    setNeedsApproval(options.needsApproval);
    setPrice30(centsToInput(options.price30Cents));
    setPrice60(centsToInput(options.price60Cents));
    setWhatsapp(options.whatsappPhone ?? '');
  }, [options]);

  const cents30 = parseMoney(price30);
  const cents60 = parseMoney(price60);
  const invalid = (c: number | null) => c !== null && (Number.isNaN(c) || c <= 0 || c > 10_000_000);
  const phoneInvalid = whatsapp.trim() !== '' && !/^\d{10,13}$/.test(whatsapp.replace(/\D/g, ''));
  const dirty =
    cents30 !== options.price30Cents ||
    cents60 !== options.price60Cents ||
    whatsapp.trim() !== (options.whatsappPhone ?? '') ||
    needsApproval !== options.needsApproval;

  const save = useMutation({
    mutationFn: () =>
      api.put<BookingOptions>(`/clinic/booking-options/${options.id}`, {
        price30Cents: cents30,
        price60Cents: cents60,
        whatsappPhone: whatsapp.trim() || null,
        needsApproval,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData<BookingOptions[]>(queryKeys.bookingOptions, (list) => list?.map((p) => (p.id === updated.id ? updated : p)));
      // O administrador pode ter mudado o próprio WhatsApp dos avisos (aparece em Minha conta).
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      toast.success('Valores do agendamento online salvos');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  return (
    <form
      noValidate
      className="space-y-3 rounded-xl border border-slate-200 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {showName && <p className="font-medium text-slate-900">{options.name}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="30 minutos (R$)" inputMode="decimal" placeholder="Ex.: 40,00" value={price30} onChange={(e) => setPrice30(e.target.value)} error={invalid(cents30) ? 'Valor inválido' : undefined} />
        <Input label="1 hora (R$)" inputMode="decimal" placeholder="Ex.: 80,00" value={price60} onChange={(e) => setPrice60(e.target.value)} error={invalid(cents60) ? 'Valor inválido' : undefined} />
      </div>
      <Input
        label="WhatsApp para os avisos"
        hint="Recebe o aviso de cada agendamento pelo site. Também aparece para o paciente como contato."
        type="tel"
        inputMode="tel"
        placeholder="(11) 99999-0000"
        maxLength={20}
        value={whatsapp}
        onChange={(e) => setWhatsapp(e.target.value)}
        error={phoneInvalid ? 'Informe o celular com DDD' : undefined}
      />
      <Checkbox
        label="Aprovar os pedidos antes de confirmar"
        hint="O horário fica reservado como “Aguardando aprovação” até o profissional aprovar ou recusar."
        checked={needsApproval}
        onChange={(e) => setNeedsApproval(e.target.checked)}
      />
      <p className="text-xs text-slate-500">Sem valores, o paciente não escolhe a duração e o horário segue a duração da agenda, sem valor.</p>
      <Button type="submit" size="sm" variant="secondary" loading={save.isPending} disabled={!dirty || invalid(cents30) || invalid(cents60) || phoneInvalid}>
        Salvar
      </Button>
    </form>
  );
}
