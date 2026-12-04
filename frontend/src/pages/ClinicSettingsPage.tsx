import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { Badge, Card, PageHeader } from '@/components/ui/misc';
import { AvailabilityEditor } from '@/features/availability/AvailabilityEditor';
import { BookingOptionsEditor } from '@/features/booking/BookingOptionsEditor';
import { PaymentSettingsCard } from '@/features/payments/PaymentSettingsCard';
import { WhatsAppMessagesSettings } from '@/features/whatsapp/WhatsAppMessagesSettings';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useClinic, useTeam } from '@/lib/queries';
import type { ClinicSettings } from '@/types';

export function ClinicSettingsPage() {
  const queryClient = useQueryClient();
  const { data: clinic } = useClinic();
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && m.role !== 'RECEPTIONIST');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [professionalId, setProfessionalId] = useState('');

  useEffect(() => {
    if (clinic) {
      setName(clinic.name);
      setSlug(clinic.slug ?? '');
    }
  }, [clinic]);
  useEffect(() => {
    if (!professionalId && professionals[0]) setProfessionalId(professionals[0].id);
  }, [professionals, professionalId]);

  const save = useMutation({
    mutationFn: (
      patch: Partial<
        Pick<ClinicSettings, 'name' | 'slug' | 'onlineBookingEnabled' | 'remindersEnabled' | 'waBooked' | 'waReminder24h' | 'waReminder2h' | 'waCanceled' | 'waBirthday'>
      >,
    ) =>
      api.patch<ClinicSettings>('/clinic', patch),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.clinic, data);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      toast.success('Configurações salvas');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  if (!clinic) return null;
  const publicUrl = clinic.slug ? `${window.location.origin}/agendar/${clinic.slug}` : null;

  return (
    <>
      <PageHeader title="Configurações da clínica" description="Dados, agendamento online, lembretes, pagamentos e horários de atendimento." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Coluna da esquerda: dois cartões curtos, um embaixo do outro, com a altura do cartão do agendamento online. */}
        <div className="flex flex-col gap-6">
          <Section title="Dados da clínica">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate({ name });
              }}
            >
              <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" loading={save.isPending}>
                Salvar
              </Button>
            </form>
          </Section>

          <Section title="Lembretes por WhatsApp" badge={clinic.remindersEnabled ? 'Ativo' : 'Desativado'} active={clinic.remindersEnabled}>
            {clinic.whatsappMode === 'baileys' ? (
              <WhatsAppMessagesSettings clinic={clinic} onChange={(patch) => save.mutate(patch)} />
            ) : clinic.whatsappConfigured ? (
              <>
                <p className="mb-4 text-sm text-slate-500">
                  O sistema envia um lembrete automático antes de cada atendimento, apenas para pacientes que autorizaram receber mensagens.
                </p>
                <Checkbox
                  label="Enviar lembretes automáticos"
                  checked={clinic.remindersEnabled}
                  onChange={(e) => save.mutate({ remindersEnabled: e.target.checked })}
                />
              </>
            ) : (
              <p className="text-sm text-slate-500">
                O envio automático ainda não foi ligado pela administração do sistema. Enquanto isso, use o
                botão <strong>Enviar lembrete no WhatsApp</strong> em cada agendamento: ele abre o WhatsApp com a mensagem pronta, sem custo.
              </p>
            )}
          </Section>
        </div>

        <Section title="Agendamento online" badge={clinic.onlineBookingEnabled ? 'Ativo' : 'Desativado'} active={clinic.onlineBookingEnabled}>
          <p className="mb-4 text-sm text-slate-500">Uma página onde o paciente escolhe o profissional e um horário livre, sem precisar ligar.</p>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({ slug });
            }}
          >
            <Input
              label="Endereço da página"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              placeholder="minha-clinica"
              hint={`${window.location.origin}/agendar/${slug || 'minha-clinica'}`}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" loading={save.isPending}>
                Salvar endereço
              </Button>
              <Button
                variant={clinic.onlineBookingEnabled ? 'secondary' : 'primary'}
                disabled={!clinic.slug}
                onClick={() => save.mutate({ onlineBookingEnabled: !clinic.onlineBookingEnabled })}
              >
                {clinic.onlineBookingEnabled ? 'Desativar' : 'Ativar agendamento online'}
              </Button>
            </div>
          </form>
          {publicUrl && clinic.onlineBookingEnabled && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm">
              <code className="min-w-0 flex-1 truncate text-slate-700">{publicUrl}</code>
              <Button variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(publicUrl).then(() => toast.success('Link copiado'))}>
                <Copy className="size-4" /> Copiar
              </Button>
              <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 font-medium text-brand-700 hover:bg-white">
                <ExternalLink className="size-4" /> Abrir
              </a>
            </div>
          )}
          <BookingOptionsEditor />
        </Section>

        <PaymentSettingsCard />

        <Section title="Horários de atendimento" className="lg:col-span-2">
          <p className="mb-4 text-sm text-slate-500">Definem os horários oferecidos no agendamento online.</p>
          {professionals.length > 0 ? (
            <>
              <Select label="Profissional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)} containerClassName="mb-4 max-w-sm">
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              {professionalId && <AvailabilityEditor key={professionalId} userId={professionalId} />}
            </>
          ) : (
            <p className="text-sm text-slate-500">Cadastre profissionais na tela Equipe.</p>
          )}
        </Section>
      </div>
    </>
  );
}

function Section({ title, badge, active, className, children }: { title: string; badge?: string; active?: boolean; className?: string; children: ReactNode }) {
  return (
    <Card className={`p-6 ${className ?? ''}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {badge && <Badge className={active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}>{badge}</Badge>}
      </div>
      {children}
    </Card>
  );
}
