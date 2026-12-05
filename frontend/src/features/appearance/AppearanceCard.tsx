import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { ME_KEY, useAuth } from '@/auth/AuthContext';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';

type Theme = 'BLUE' | 'SAGE';

const OPTIONS: { id: Theme; title: string; text: string }[] = [
  { id: 'BLUE', title: 'Azul Clínico', text: 'Branco limpo com azul de confiança. O padrão.' },
  { id: 'SAGE', title: 'Sálvia', text: 'Verde-sálvia e tons de areia, acolhedor.' },
];

/** Aparência do sistema: cada pessoa escolhe a sua (vale em qualquer computador). */
export function AppearanceCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const current: Theme = user?.theme ?? 'BLUE';
  const mutation = useMutation({
    mutationFn: (theme: Theme) => api.patch('/users/me/theme', { theme }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível trocar a aparência'),
  });

  return (
    <Card className="p-6">
      <h2 className="font-semibold text-slate-900">Aparência</h2>
      <p className="mt-1 text-sm text-slate-500">Muda só a sua tela. Documentos impressos e as páginas dos pacientes continuam iguais.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Aparência do sistema">
        {OPTIONS.map((o) => {
          const selected = current === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={mutation.isPending}
              onClick={() => !selected && mutation.mutate(o.id)}
              className={clsx(
                'rounded-2xl border p-3 text-left transition-colors',
                selected ? 'border-brand-600 ring-2 ring-brand-600/30' : 'border-slate-200 hover:border-slate-300',
              )}
            >
              <Preview theme={o.id} />
              <div className="mt-3 flex items-center justify-between">
                <span className="font-medium text-slate-900">{o.title}</span>
                {selected && <Check className="size-4 text-brand-600" />}
              </div>
              <p className="text-sm text-slate-500">{o.text}</p>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

/** Miniatura de cada tema, com cores fixas (não seguem o tema atual). */
function Preview({ theme }: { theme: Theme }) {
  const c =
    theme === 'BLUE'
      ? { bg: '#f5f7fb', side: '#ffffff', line: '#e6eaf2', accent: '#2563eb', soft: '#eff4ff', hero: 'linear-gradient(135deg,#1e3a8a,#2563eb 55%,#4f46e5)', card: '#ffffff', text: '#0f172a' }
      : { bg: '#f6f4ef', side: '#eef0e8', line: '#e2e5da', accent: '#4f7a63', soft: '#fffdf9', hero: 'linear-gradient(135deg,#dfe8dc,#eef0e2 60%,#f4eadb)', card: '#fffdf9', text: '#22302a' };
  return (
    <div className="flex h-24 overflow-hidden rounded-xl border" style={{ background: c.bg, borderColor: c.line }} aria-hidden>
      <div className="w-12 space-y-1.5 border-r p-1.5" style={{ background: c.side, borderColor: c.line }}>
        <div className="size-3.5 rounded" style={{ background: c.accent }} />
        <div className="h-2 rounded" style={{ background: c.soft, boxShadow: `inset 2px 0 ${c.accent}` }} />
        <div className="h-1.5 rounded" style={{ background: c.line }} />
        <div className="h-1.5 rounded" style={{ background: c.line }} />
        <div className="h-1.5 rounded" style={{ background: c.line }} />
      </div>
      <div className="flex-1 space-y-1.5 p-2">
        <div className="h-6 rounded-md" style={{ background: c.hero }} />
        <div className="grid grid-cols-3 gap-1">
          <div className="h-5 rounded" style={{ background: c.card, boxShadow: `0 0 0 1px ${c.line}` }} />
          <div className="h-5 rounded" style={{ background: c.card, boxShadow: `0 0 0 1px ${c.line}` }} />
          <div className="h-5 rounded" style={{ background: c.card, boxShadow: `0 0 0 1px ${c.line}` }} />
        </div>
        <div className="h-1.5 w-12 rounded" style={{ background: c.text }} />
      </div>
    </div>
  );
}
