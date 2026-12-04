import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { WhatsAppBubble } from '@/features/whatsapp/WhatsAppMessagesSettings';
import { formatDateTime, platformKeys } from './types';

export interface WaTemplate {
  key: string;
  label: string;
  description: string;
  placeholders: { key: string; label: string; example: string }[];
  required: string[];
  variants: string[];
  defaults: string[];
  custom: boolean;
  updatedAt: string | null;
}

const MAX_VARIANTS = 3;
const MAX_LENGTH = 1000;
const FIELD = /\{([a-z_]+)\}/g;

/** Mesma regra do servidor: troca os campos e tira as linhas que sobraram vazias. */
export function renderTemplate(text: string, values: Record<string, string>): string {
  return text
    .replace(FIELD, (match, name: string) => (name in values ? values[name] : match))
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Problemas de um texto (os mesmos que o servidor recusa), ou null. */
export function templateProblem(template: WaTemplate, text: string): string | null {
  if (!text.trim()) return 'Escreva o texto.';
  if (text.length > MAX_LENGTH) return `No máximo ${MAX_LENGTH} caracteres.`;
  const allowed = new Set(template.placeholders.map((p) => p.key));
  const unknown = [...new Set([...text.matchAll(FIELD)].map((m) => m[1]).filter((n) => !allowed.has(n)))];
  if (unknown.length) return `Campo desconhecido: ${unknown.map((u) => `{${u}}`).join(', ')}.`;
  const missing = template.required.filter((p) => !text.includes(`{${p}}`));
  if (missing.length) return `Precisa ter ${missing.map((p) => `{${p}}`).join(', ')}.`;
  return null;
}

/** Textos das mensagens automáticas do WhatsApp, editáveis (valem para todas as clínicas). */
export function WhatsAppTemplatesEditor() {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: platformKeys.whatsappTemplates,
    queryFn: () => api.get<WaTemplate[]>('/platform/whatsapp/templates'),
  });

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-semibold text-slate-900">Textos das mensagens</h2>
      <p className="mt-1 text-sm text-slate-500">
        Personalize o que o paciente recebe. Os campos entre chaves, como <code className="rounded bg-slate-100 px-1">{'{nome}'}</code>, são trocados pelos
        dados de cada envio. Cada mensagem pode ter até 3 versões: o sistema sorteia uma a cada envio, o que ajuda a evitar bloqueio do número.
      </p>
      {isLoading || !data ? (
        <p className="mt-4 text-sm text-slate-500">Carregando…</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {data.map((t) => (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => setOpenKey(openKey === t.key ? null : t.key)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                aria-expanded={openKey === t.key}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-800">
                    {t.label}
                    {t.custom && <Badge className="bg-brand-50 text-brand-700">Personalizado</Badge>}
                  </p>
                  <p className="text-xs text-slate-500">{t.description}</p>
                </div>
                <ChevronDown className={`size-4 shrink-0 text-slate-400 transition ${openKey === t.key ? 'rotate-180' : ''}`} />
              </button>
              {openKey === t.key && <TemplateForm key={`${t.key}:${t.updatedAt ?? 'padrao'}`} template={t} onClose={() => setOpenKey(null)} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function TemplateForm({ template, onClose }: { template: WaTemplate; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [variants, setVariants] = useState<string[]>(template.variants);
  const [focused, setFocused] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const areas = useRef<(HTMLTextAreaElement | null)[]>([]);
  const examples = Object.fromEntries(template.placeholders.map((p) => [p.key, p.example]));
  const problems = variants.map((v) => templateProblem(template, v));
  const changed = JSON.stringify(variants.map((v) => v.trim())) !== JSON.stringify(template.variants);

  const onSaved = (next: WaTemplate, message: string) => {
    queryClient.setQueryData<WaTemplate[]>(platformKeys.whatsappTemplates, (list) => list?.map((t) => (t.key === next.key ? next : t)));
    toast.success(message);
  };
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar');
  const save = useMutation({
    mutationFn: () => api.put<WaTemplate>(`/platform/whatsapp/templates/${template.key}`, { variants }),
    onSuccess: (next) => onSaved(next, 'Texto salvo. Vale a partir do próximo envio.'),
    onError,
  });
  const reset = useMutation({
    mutationFn: () => api.delete<WaTemplate>(`/platform/whatsapp/templates/${template.key}`),
    onSuccess: (next) => {
      setConfirmReset(false);
      onSaved(next, 'Texto padrão restaurado');
    },
    onError,
  });

  const update = (i: number, text: string) => setVariants((list) => list.map((v, j) => (j === i ? text : v)));

  /** Coloca o campo onde está o cursor da versão que estava sendo editada. */
  const insert = (field: string) => {
    const i = Math.min(focused, variants.length - 1);
    const el = areas.current[i];
    const token = `{${field}}`;
    const text = variants[i];
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    update(i, text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="space-y-4 border-t border-slate-100 bg-slate-50/60 px-4 py-4">
      <div>
        <p className="text-xs font-medium text-slate-600">Campos disponíveis (clique para inserir)</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {template.placeholders.map((p) => (
            <button
              key={p.key}
              type="button"
              title={p.label}
              onClick={() => insert(p.key)}
              className={`rounded-lg border px-2 py-1 font-mono text-xs hover:bg-white ${
                template.required.includes(p.key) ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white/70 text-slate-700'
              }`}
            >
              {`{${p.key}}`}
            </button>
          ))}
        </div>
        <ul className="mt-2 grid gap-x-4 gap-y-0.5 text-xs text-slate-500 sm:grid-cols-2">
          {template.placeholders.map((p) => (
            <li key={p.key}>
              <span className="font-mono text-slate-600">{`{${p.key}}`}</span> {p.label}
            </li>
          ))}
        </ul>
        {template.required.length > 0 && (
          <p className="mt-2 text-xs text-amber-800">
            Obrigatório em todas as versões: {template.required.map((r) => `{${r}}`).join(', ')}
            {template.required.includes('opcoes') && ' (sem as opções o paciente não sabe que pode responder 1, 2 ou 3)'}
            {template.required.includes('link_pagamento') && ' (sem o link o paciente não consegue pagar)'}.
          </p>
        )}
      </div>

      {variants.map((text, i) => (
        <div key={i} className="grid gap-3 lg:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor={`${template.key}-${i}`} className="text-xs font-medium text-slate-600">
                {variants.length > 1 ? `Versão ${i + 1}` : 'Texto'}
              </label>
              {variants.length > 1 && (
                <button
                  type="button"
                  onClick={() => setVariants((list) => list.filter((_, j) => j !== i))}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="size-3.5" /> Remover versão
                </button>
              )}
            </div>
            <textarea
              id={`${template.key}-${i}`}
              ref={(el) => {
                areas.current[i] = el;
              }}
              value={text}
              rows={8}
              maxLength={MAX_LENGTH}
              onFocus={() => setFocused(i)}
              onChange={(e) => update(i, e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-[13px] leading-relaxed focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
            />
            <div className="mt-1 flex justify-between gap-2 text-xs">
              <span className="text-rose-700">{problems[i]}</span>
              <span className="text-slate-400">
                {text.length}/{MAX_LENGTH}
              </span>
            </div>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-slate-600">Prévia (dados de exemplo)</p>
            <WhatsAppBubble text={renderTemplate(text, examples) || ' '} />
          </div>
        </div>
      ))}

      <p className="text-xs text-slate-500">
        Use *asteriscos* para <strong>negrito</strong> e _sublinhados_ para itálico, como no WhatsApp. Campos que não se aplicam (ex.: o link da sala numa
        sessão presencial) somem sozinhos.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {variants.length < MAX_VARIANTS && (
          <Button size="sm" variant="secondary" onClick={() => setVariants((list) => [...list, list[list.length - 1] ?? ''])}>
            <Plus className="size-4" /> Adicionar versão
          </Button>
        )}
        {template.custom && (
          <Button size="sm" variant="secondary" onClick={() => setConfirmReset(true)}>
            <RotateCcw className="size-4" /> Restaurar padrão
          </Button>
        )}
        <span className="flex-1" />
        {template.updatedAt && <span className="text-xs text-slate-400">Editado em {formatDateTime(template.updatedAt)}</span>}
        <Button size="sm" variant="secondary" onClick={onClose}>
          Fechar
        </Button>
        <Button size="sm" loading={save.isPending} disabled={!changed || problems.some(Boolean)} onClick={() => save.mutate()}>
          Salvar texto
        </Button>
      </div>

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Voltar ao texto padrão?">
        <p className="text-sm text-slate-600">O texto personalizado desta mensagem é substituído pelo padrão do sistema.</p>
        <div className="mt-4 space-y-2">
          {template.defaults.map((d, i) => (
            <WhatsAppBubble key={i} text={renderTemplate(d, examples)} />
          ))}
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" onClick={() => setConfirmReset(false)}>
            Cancelar
          </Button>
          <Button loading={reset.isPending} onClick={() => reset.mutate()}>
            Restaurar padrão
          </Button>
        </div>
      </Modal>
    </div>
  );
}
