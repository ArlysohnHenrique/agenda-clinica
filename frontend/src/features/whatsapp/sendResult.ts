import { toast } from 'sonner';

/** Resposta dos envios feitos na hora pelo WhatsApp do sistema (cobrança, link da sala, lembrete). */
export interface SendNowResult {
  sent: boolean;
  /** Por que não saiu (paciente não autorizou, WhatsApp do sistema desconectado...). */
  reason?: string;
}

/**
 * Mostra se a mensagem saiu. Quando não sai, explica o motivo e oferece copiar o link,
 * para a equipe mandar por onde quiser.
 */
export function showSendResult(
  result: SendNowResult | undefined,
  texts: { success: string; description?: string; failure: string; copy?: { label: string; text: string } },
) {
  if (result?.sent) {
    toast.success(texts.success, { description: texts.description });
    return;
  }
  const { copy } = texts;
  toast.warning(texts.failure, {
    description: result?.reason ?? 'Não foi possível enviar pelo WhatsApp do sistema',
    duration: 15_000,
    action: copy ? { label: copy.label, onClick: () => void navigator.clipboard.writeText(copy.text).then(() => toast.success('Copiado')) } : undefined,
  });
}
