import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, Video } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/lib/queries';
import type { Appointment } from '@/types';
import { showSendResult, type SendNowResult } from '@/features/whatsapp/sendResult';

/**
 * Ações de um atendimento por videochamada:
 * 1) criar a sala do Google Meet exclusiva deste atendimento;
 * 2) mandar o link ao paciente pelo WhatsApp do sistema (o texto é o da mensagem "Link da sala do Meet" do painel).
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
      // A conexão com o Google pode ter expirado: atualiza o estado mostrado em Configurações > Google.
      void queryClient.invalidateQueries({ queryKey: queryKeys.googleStatus });
    },
  });

  const sendLink = useMutation({
    mutationFn: () => api.post<SendNowResult>(`/appointments/${appointment.id}/whatsapp/meeting-link`),
    onSuccess: (result) =>
      showSendResult(result, {
        success: 'Link da sala enviado pelo WhatsApp',
        description: `${appointment.patient.name.split(' ')[0]} recebeu o link da sessão online.`,
        failure: 'O link da sala não foi enviado',
        copy: meetingUrl ? { label: 'Copiar link', text: meetingUrl } : undefined,
      }),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível enviar o link'),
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

  return (
    <div className={compact ? 'space-y-2' : 'flex flex-wrap items-center gap-2'}>
      <Button onClick={() => sendLink.mutate()} loading={sendLink.isPending} className={compact ? 'w-full' : undefined}>
        <Video className="size-4" /> Enviar link pelo WhatsApp
      </Button>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <button
          type="button"
          className="inline-flex items-center gap-1 font-medium text-slate-500 underline hover:text-slate-700"
          onClick={() => void navigator.clipboard.writeText(meetingUrl).then(() => toast.success('Link da sala copiado'))}
        >
          <Copy className="size-3.5" /> Copiar link
        </button>
        <a href={meetingUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
          {isOwnAppointment ? 'Entrar na sala' : 'Abrir sala'}
        </a>
      </div>
    </div>
  );
}
