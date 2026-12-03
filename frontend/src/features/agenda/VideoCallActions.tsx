import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format, isToday } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Video } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from '@/lib/api';
import { whatsappLinks } from '@/lib/format';
import { queryKeys } from '@/lib/queries';
import type { Appointment } from '@/types';

/** Mensagem enviada ao paciente com o link da sala do atendimento. */
export function videoCallMessage(appointment: Appointment, meetingUrl: string): string {
  const start = new Date(appointment.startsAt);
  const when = isToday(start) ? `hoje às ${format(start, 'HH:mm')}` : format(start, "EEEE, dd/MM 'às' HH:mm", { locale: ptBR });
  const firstName = appointment.patient.name.split(' ')[0];
  return (
    `Olá, ${firstName}! Seu atendimento por videochamada com ${appointment.professional.name} é ${when}.\n\n` +
    `Para entrar, acesse: ${meetingUrl}\n\n` +
    'Ao abrir, clique em "Pedir para participar" e aguarde: você será admitido(a) na sala.'
  );
}

/**
 * Ações de um atendimento por videochamada:
 * 1) criar a sala do Google Meet exclusiva deste atendimento;
 * 2) mandar o link ao paciente pelo WhatsApp (abre o aplicativo com a mensagem pronta; quem envia é o profissional).
 */
export function VideoCallActions({ appointment, compact = false }: { appointment: Appointment; compact?: boolean }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  // Guarda o link criado aqui mesmo, para o botão de envio aparecer na hora (inclusive dentro do modal).
  const [meetingUrl, setMeetingUrl] = useState(appointment.meetingUrl);
  const isOwnAppointment = user?.id === appointment.professional.id;

  const createRoom = useMutation({
    mutationFn: () => api.post<{ meetingUrl: string }>(`/appointments/${appointment.id}/meeting`),
    onSuccess: ({ meetingUrl: url }) => {
      setMeetingUrl(url);
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      toast.success('Sala do Meet criada para este atendimento');
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : 'Não foi possível criar a sala');
      // A conexão com o Google pode ter expirado: atualiza o estado mostrado em "Minha conta".
      void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
    },
  });

  if (!meetingUrl) {
    return (
      <div className={compact ? 'space-y-2' : 'flex flex-wrap items-center gap-2'}>
        <Button onClick={() => createRoom.mutate()} loading={createRoom.isPending} className={compact ? 'w-full' : undefined}>
          <Video className="size-4" /> Criar sala do Meet
        </Button>
        <p className="text-xs text-slate-500">Uma sala exclusiva para este atendimento, no Google Agenda de {appointment.professional.name}.</p>
      </div>
    );
  }

  const links = appointment.patient.phone ? whatsappLinks(appointment.patient.phone, videoCallMessage(appointment, meetingUrl)) : null;

  return (
    <div className={compact ? 'space-y-2' : 'flex flex-wrap items-center gap-2'}>
      {links ? (
        <a
          href={links.app}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 ${compact ? 'w-full' : ''}`}
        >
          <Video className="size-4" /> Enviar link pelo WhatsApp
        </a>
      ) : (
        <p className="text-xs text-slate-500">Paciente sem telefone válido para WhatsApp. Link da sala: {meetingUrl}</p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {links && (
          <a href={links.web} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-500 underline hover:text-slate-700">
            Usar WhatsApp Web
          </a>
        )}
        <a href={meetingUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
          {isOwnAppointment ? 'Entrar na sala' : 'Abrir sala'}
        </a>
      </div>
    </div>
  );
}
