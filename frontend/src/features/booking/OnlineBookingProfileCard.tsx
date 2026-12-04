import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { centsToInput, parseMoney } from '@/lib/format';
import { queryKeys, useProfessionalProfile } from '@/lib/queries';
import type { ProfessionalProfile } from '@/types';

/** Minha conta → valor da consulta e WhatsApp usados quando o paciente agenda pela página pública. */
export function OnlineBookingProfileCard({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { data: profile } = useProfessionalProfile(userId);
  const [price, setPrice] = useState('');
  const [whatsapp, setWhatsapp] = useState('');

  useEffect(() => {
    if (!profile) return;
    setPrice(centsToInput(profile.bookingPriceCents));
    setWhatsapp(profile.whatsappPhone ?? '');
  }, [profile]);

  const priceCents = parseMoney(price);
  const priceInvalid = priceCents !== null && (Number.isNaN(priceCents) || priceCents > 10_000_000);
  const phoneInvalid = whatsapp.trim() !== '' && !/^\d{10,13}$/.test(whatsapp.replace(/\D/g, ''));

  const save = useMutation({
    mutationFn: () => api.patch<ProfessionalProfile>('/users/me/profile', { bookingPriceCents: priceCents, whatsappPhone: whatsapp.trim() }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.profile(userId), updated);
      toast.success('Agendamento online salvo');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  if (!profile) return null;
  const dirty = priceCents !== profile.bookingPriceCents || whatsapp.trim() !== (profile.whatsappPhone ?? '');

  return (
    <Card className="p-6">
      <h2 className="font-semibold text-slate-900">Agendamento online</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500">
        Quem marca pela página da clínica vê o valor, pode pagar na hora (PIX ou cartão) e é levado ao seu WhatsApp para avisar que agendou.
      </p>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Valor da consulta (R$)"
            inputMode="decimal"
            placeholder="Ex.: 150,00"
            hint="Em branco: sem valor e sem pagamento na hora"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            error={priceInvalid ? 'Valor inválido' : undefined}
          />
          <Input
            label="WhatsApp para os avisos"
            type="tel"
            inputMode="tel"
            placeholder="(11) 99999-0000"
            maxLength={20}
            hint="Em branco: o paciente não é levado ao WhatsApp"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            error={phoneInvalid ? 'Informe o celular com DDD' : undefined}
          />
        </div>
        <Button type="submit" loading={save.isPending} disabled={!dirty || priceInvalid || phoneInvalid}>
          Salvar
        </Button>
      </form>
    </Card>
  );
}
