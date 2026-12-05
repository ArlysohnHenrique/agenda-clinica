import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { AvailabilityEditor } from '@/features/availability/AvailabilityEditor';
import { BookingApprovalCard } from '@/features/booking/BookingApprovalCard';
import { BookingOptionsEditor } from '@/features/booking/BookingOptionsEditor';
import { NoticePhoneCard } from '@/features/booking/NoticePhoneCard';
import { WhatsAppMessagesSettings } from '@/features/whatsapp/WhatsAppMessagesSettings';
import { api, ApiError } from '@/lib/api';
import { queryKeys, useClinic, useTeam } from '@/lib/queries';
import type { ClinicSettings } from '@/types';

type ClinicPatch = Partial<
  Pick<ClinicSettings, 'name' | 'slug' | 'onlineBookingEnabled' | 'remindersEnabled' | 'waBooked' | 'waReminder24h' | 'waReminder2h' | 'waCanceled' | 'waBirthday'>
>;

/** Salva as configurações da clínica (só o administrador). */
function useSaveClinic() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: ClinicPatch) => api.patch<ClinicSettings>('/clinic', patch),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.clinic, data);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      toast.success('Configurações salvas');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });
}

export function Section({ title, badge, active, children }: { title: string; badge?: string; active?: boolean; children: ReactNode }) {
  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {badge && <Badge className={active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}>{badge}</Badge>}
      </div>
      {children}
    </Card>
  );
}

/** Aba "Clínica": dados da clínica. */
export function ClinicDataTab() {
  const { data: clinic } = useClinic();
  const save = useSaveClinic();
  const [name, setName] = useState('');
  useEffect(() => {
    if (clinic) setName(clinic.name);
  }, [clinic]);
  if (!clinic) return null;
  return (
    <div className="max-w-xl">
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
    </div>
  );
}

/**
 * Aba "Agendamento online". Administrador: endereço da página, ligar/desligar, valores, WhatsApp dos avisos e
 * aprovação de cada profissional. Profissional: a própria aprovação dos pedidos e o próprio WhatsApp dos avisos.
 */
export function BookingTab() {
  const { user, hasRole } = useAuth();
  if (!hasRole('ADMIN')) {
    return (
      <div className="max-w-xl space-y-6">
        <BookingApprovalCard />
        <NoticePhoneCard current={user?.whatsappPhone ?? null} />
      </div>
    );
  }
  return <AdminBooking />;
}

function AdminBooking() {
  const { data: clinic } = useClinic();
  const save = useSaveClinic();
  const [slug, setSlug] = useState('');
  useEffect(() => {
    if (clinic) setSlug(clinic.slug ?? '');
  }, [clinic]);
  if (!clinic) return null;
  const publicUrl = clinic.slug ? `${window.location.origin}/agendar/${clinic.slug}` : null;

  return (
    <div className="max-w-3xl">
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
    </div>
  );
}

/** Aba "WhatsApp": quais mensagens automáticas a clínica manda. */
export function WhatsAppSettingsTab() {
  const { data: clinic } = useClinic();
  const save = useSaveClinic();
  if (!clinic) return null;
  return (
    <div className="max-w-3xl">
      <Section title="Mensagens pelo WhatsApp" badge={clinic.remindersEnabled ? 'Ativo' : 'Desativado'} active={clinic.remindersEnabled}>
        {clinic.whatsappMode === 'baileys' ? (
          <WhatsAppMessagesSettings clinic={clinic} onChange={(patch) => save.mutate(patch)} />
        ) : clinic.whatsappConfigured ? (
          <>
            <p className="mb-4 text-sm text-slate-500">
              O sistema envia um lembrete automático antes de cada atendimento, apenas para pacientes que autorizaram receber mensagens.
            </p>
            <Checkbox label="Enviar lembretes automáticos" checked={clinic.remindersEnabled} onChange={(e) => save.mutate({ remindersEnabled: e.target.checked })} />
          </>
        ) : (
          <p className="text-sm text-slate-500">
            O WhatsApp do sistema ainda não foi ligado pela administração. Enquanto isso, lembretes, cobranças e links da sala não são enviados pelo WhatsApp; os
            links podem ser copiados no próprio agendamento.
          </p>
        )}
      </Section>
    </div>
  );
}

/** Aba "Horários": o administrador escolhe o profissional; o profissional edita os seus. */
export function HoursTab() {
  const { user, hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const { data: team = [] } = useTeam();
  const professionals = team.filter((m) => m.active && m.role !== 'RECEPTIONIST');
  const [professionalId, setProfessionalId] = useState(isAdmin ? '' : (user?.id ?? ''));
  useEffect(() => {
    if (isAdmin && !professionalId && professionals[0]) setProfessionalId(user && professionals.some((p) => p.id === user.id) ? user.id : professionals[0].id);
  }, [isAdmin, professionals, professionalId, user]);

  return (
    <Section title="Horários de atendimento">
      <p className="mb-4 text-sm text-slate-500">Definem os horários oferecidos no agendamento online.</p>
      {isAdmin && professionals.length > 1 && (
        <Select label="Profissional" value={professionalId} onChange={(e) => setProfessionalId(e.target.value)} containerClassName="mb-4 max-w-sm">
          {professionals.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      )}
      {professionalId ? (
        <AvailabilityEditor key={professionalId} userId={professionalId} />
      ) : (
        <p className="text-sm text-slate-500">Cadastre profissionais na tela Equipe.</p>
      )}
    </Section>
  );
}
