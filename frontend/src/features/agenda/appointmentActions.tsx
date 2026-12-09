import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, CheckCircle2, Copy, CreditCard, FileText, MessageCircle, UserX, Video, Wallet, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import type { Appointment, AppointmentStatus } from '@/types';
import { paymentState, sendPaymentLink } from '@/features/payments/PaymentActions';
import { showSendResult, type SendNowResult } from '@/features/whatsapp/sendResult';
import { EntryFormModal } from '@/features/finance/EntryFormModal';

export interface AppointmentAction {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  loading?: boolean;
  /** Visível, mas sem poder clicar (ex.: enviar o link antes de criar a sala). */
  disabled?: boolean;
  /** Explica por que está desativado. */
  hint?: string;
}

export interface AppointmentActionGroup {
  key: 'patient' | 'payment' | 'video' | 'status';
  title: string;
  actions: AppointmentAction[];
}

interface Options {
  /** Abre o lançamento de recebimento (o modal fica com quem chamou). */
  onRegister: () => void;
  /** Ao sair da tela (ficha do paciente), fecha o que estiver aberto. */
  onNavigate?: () => void;
  /** Mostra os atalhos de situação (confirmar, atendido, faltou). */
  withStatus?: boolean;
}

const ACTIVE: AppointmentStatus[] = ['SCHEDULED', 'CONFIRMED'];

/**
 * Ações rápidas de um agendamento, as mesmas no menu "⋯" da agenda e na janela do agendamento:
 * ficha, lembrete, cobrança, recebimento, sala do Meet e, no menu, a situação.
 */
export function useAppointmentActions(appointment: Appointment, { onRegister, onNavigate, withStatus = false }: Options): AppointmentActionGroup[] {
  const { hasRole, user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Guarda a sala criada aqui mesmo, para enviar/entrar na hora (a janela do agendamento não recarrega).
  const [meetingUrl, setMeetingUrl] = useState(appointment.meetingUrl);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
  const fail = (fallback: string) => (error: unknown) => toast.error(error instanceof ApiError ? error.message : fallback);
  const firstName = appointment.patient.name.split(' ')[0];

  const remind = useMutation({
    mutationFn: () => api.post<SendNowResult>(`/appointments/${appointment.id}/whatsapp/reminder`),
    onSuccess: (result) => {
      showSendResult(result, {
        success: 'Lembrete enviado pelo WhatsApp',
        description: appointment.status === 'SCHEDULED' ? 'O paciente pode responder 1, 2 ou 3 para confirmar, cancelar ou remarcar.' : undefined,
        failure: 'O lembrete não foi enviado',
      });
      if (result.sent) refresh();
    },
    onError: fail('Não foi possível enviar o lembrete'),
  });

  const charge = useMutation({
    mutationFn: () => sendPaymentLink(appointment),
    onSuccess: refresh,
    onError: fail('Não foi possível gerar a cobrança'),
  });

  const createRoom = useMutation({
    mutationFn: async () => {
      // Sala só existe para atendimento por videochamada: marca antes, se ainda não estiver.
      if (!appointment.videoCall) await api.patch(`/appointments/${appointment.id}`, { videoCall: true });
      return api.post<{ meetingUrl: string }>(`/appointments/${appointment.id}/meeting`);
    },
    onSuccess: ({ meetingUrl: url }) => {
      setMeetingUrl(url);
      refresh();
      toast.success('Sala do Meet criada para este atendimento');
    },
    onError: (error) => {
      fail('Não foi possível criar a sala')(error);
      refresh();
      // A conexão com o Google pode ter expirado: atualiza o estado mostrado em Configurações > Google.
      void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
    },
  });

  const sendLink = useMutation({
    mutationFn: () => api.post<SendNowResult>(`/appointments/${appointment.id}/whatsapp/meeting-link`),
    onSuccess: (result) =>
      showSendResult(result, {
        success: 'Link da sala enviado pelo WhatsApp',
        description: `${firstName} recebeu o link da sessão online.`,
        failure: 'O link da sala não foi enviado',
        copy: meetingUrl ? { label: 'Copiar link', text: meetingUrl } : undefined,
      }),
    onError: fail('Não foi possível enviar o link'),
  });

  const setStatus = useMutation({
    mutationFn: (status: AppointmentStatus) => api.patch(`/appointments/${appointment.id}`, { status }),
    onSuccess: (_, status) => {
      refresh();
      toast.success(status === 'CONFIRMED' ? 'Marcado como confirmado' : status === 'COMPLETED' ? 'Marcado como atendido' : 'Falta registrada');
    },
    onError: fail('Não foi possível mudar a situação'),
  });

  const active = ACTIVE.includes(appointment.status);
  // Lembrete fica disponível até o fim da sessão (não só até o início).
  const upcoming = active && new Date(appointment.endsAt) > new Date();
  const payment = paymentState(appointment);
  const closed = appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW';
  const noRoom = 'Crie a sala do Meet primeiro';

  const groups: AppointmentActionGroup[] = [
    {
      key: 'patient',
      title: 'Paciente',
      actions: [
        {
          key: 'patient',
          label: 'Ficha do paciente',
          icon: FileText,
          onClick: () => {
            onNavigate?.();
            navigate(`/pacientes/${appointment.patient.id}`);
          },
        },
        ...(upcoming
          ? [
              {
                key: 'remind',
                label: 'Lembrete pelo WhatsApp',
                icon: MessageCircle,
                onClick: () => remind.mutate(),
                loading: remind.isPending,
              },
            ]
          : []),
      ],
    },
    {
      key: 'payment',
      title: 'Pagamento',
      actions:
        payment === 'UNPAID'
          ? [
              {
                key: 'charge',
                label: 'Cobrar pelo WhatsApp',
                icon: CreditCard,
                onClick: () => charge.mutate(),
                loading: charge.isPending,
              },
              ...(hasRole('ADMIN', 'RECEPTIONIST')
                ? [
                    {
                      key: 'register',
                      label: 'Registrar recebimento',
                      icon: Wallet,
                      onClick: onRegister,
                    },
                  ]
                : []),
            ]
          : [],
    },
    {
      key: 'video',
      title: 'Videochamada',
      actions: closed
        ? []
        : [
            ...(meetingUrl
              ? []
              : [
                  {
                    key: 'room',
                    label: 'Criar sala do Google Meet',
                    icon: Video,
                    onClick: () => createRoom.mutate(),
                    loading: createRoom.isPending,
                  },
                ]),
            {
              key: 'join',
              label: user?.id === appointment.professional.id ? 'Entrar na sala' : 'Abrir sala',
              icon: Video,
              disabled: !meetingUrl,
              hint: meetingUrl ? undefined : noRoom,
              onClick: () => meetingUrl && window.open(meetingUrl, '_blank', 'noopener,noreferrer'),
            },
            {
              key: 'send-link',
              label: 'Enviar link pelo WhatsApp',
              icon: MessageCircle,
              disabled: !meetingUrl,
              hint: meetingUrl ? undefined : noRoom,
              onClick: () => sendLink.mutate(),
              loading: sendLink.isPending,
            },
            {
              key: 'copy-link',
              label: 'Copiar link',
              icon: Copy,
              disabled: !meetingUrl,
              hint: meetingUrl ? undefined : noRoom,
              onClick: () => meetingUrl && void navigator.clipboard.writeText(meetingUrl).then(() => toast.success('Link da sala copiado')),
            },
          ],
    },
    {
      key: 'status',
      title: 'Situação',
      actions:
        withStatus && active
          ? [
              ...(appointment.status === 'SCHEDULED'
                ? [
                    {
                      key: 'confirm',
                      label: 'Marcar como confirmado',
                      icon: CalendarCheck,
                      onClick: () => setStatus.mutate('CONFIRMED'),
                    },
                  ]
                : []),
              {
                key: 'done',
                label: 'Marcar como atendido',
                icon: CheckCircle2,
                onClick: () => setStatus.mutate('COMPLETED'),
              },
              {
                key: 'no-show',
                label: 'Marcar falta',
                icon: UserX,
                onClick: () => setStatus.mutate('NO_SHOW'),
              },
            ].map((a) => ({
              ...a,
              loading: setStatus.isPending && setStatus.variables === STATUS_OF[a.key],
            }))
          : [],
    },
  ];
  return groups.filter((g) => g.actions.length > 0);
}

const STATUS_OF: Record<string, AppointmentStatus> = {
  confirm: 'CONFIRMED',
  done: 'COMPLETED',
  'no-show': 'NO_SHOW',
};

/** Lançar o recebimento de um atendimento (já com paciente, valor e forma de pagamento). */
export function RegisterPaymentModal({ appointment, onClose }: { appointment: Appointment | null; onClose: () => void }) {
  return (
    <EntryFormModal
      open={!!appointment}
      onClose={onClose}
      preset={
        appointment
          ? {
              type: 'INCOME',
              patient: {
                id: appointment.patient.id,
                name: appointment.patient.name,
              },
              appointmentId: appointment.id,
              professionalId: appointment.professional.id,
              amountCents: appointment.priceCents,
              method: appointment.paymentMethod,
            }
          : { type: 'INCOME' }
      }
    />
  );
}
