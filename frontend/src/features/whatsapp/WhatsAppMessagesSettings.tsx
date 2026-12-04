import { useState } from 'react';
import { Checkbox } from '@/components/ui/Field';
import type { ClinicSettings } from '@/types';
import { WA_MESSAGES } from './messages';

type Patch = Partial<Pick<ClinicSettings, 'remindersEnabled' | 'waBooked' | 'waReminder24h' | 'waReminder2h' | 'waCanceled' | 'waBirthday'>>;

/** Mensagens automáticas do WhatsApp da plataforma: liga tudo e escolhe quais saem. */
export function WhatsAppMessagesSettings({ clinic, onChange }: { clinic: ClinicSettings; onChange: (patch: Patch) => void }) {
  const [example, setExample] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        As mensagens saem do WhatsApp do sistema, só para pacientes que autorizaram recebê-las. Cada paciente pode ter exceções, na ficha dele.
      </p>
      <Checkbox label="Enviar mensagens automáticas" checked={clinic.remindersEnabled} onChange={(e) => onChange({ remindersEnabled: e.target.checked })} />
      <ul className={`divide-y divide-slate-100 rounded-xl border border-slate-200 ${clinic.remindersEnabled ? '' : 'opacity-50'}`}>
        {WA_MESSAGES.map((m) => (
          <li key={m.key} className="px-3 py-2">
            <div className="flex items-start justify-between gap-3">
              <Checkbox
                label={m.label}
                hint={m.hint}
                checked={clinic[m.clinicField]}
                disabled={!clinic.remindersEnabled}
                onChange={(e) => onChange({ [m.clinicField]: e.target.checked })}
              />
              <button
                type="button"
                onClick={() => setExample(example === m.key ? null : m.key)}
                className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                aria-expanded={example === m.key}
              >
                {example === m.key ? 'Fechar' : 'Exemplo'}
              </button>
            </div>
            {example === m.key && <WhatsAppBubble text={m.example} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Balão no estilo do WhatsApp, com *negrito*. */
export function WhatsAppBubble({ text }: { text: string }) {
  return (
    <div className="my-2 rounded-xl bg-[#e7fbd8] p-3 text-[13px] leading-relaxed whitespace-pre-line text-slate-800 shadow-sm">
      {text
        .split(/(\*[^*]+\*)/g)
        .map((part, i) => (part.startsWith('*') && part.endsWith('*') ? <strong key={i}>{part.slice(1, -1)}</strong> : <span key={i}>{part}</span>))}
    </div>
  );
}
