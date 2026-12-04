import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { ME_KEY, useAuth } from '@/auth/AuthContext';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';

type Theme = 'CLASSIC' | 'SERENE';

const OPTIONS: { id: Theme; title: string; text: string }[] = [
  { id: 'CLASSIC', title: 'Clássico', text: 'Menu lateral, verde-azulado. O padrão.' },
  { id: 'SERENE', title: 'Sereno', text: 'Menu no topo, tons de areia e terracota.' },
];

/** Aparência do sistema: cada pessoa escolhe a sua (vale em qualquer computador). */
export function AppearanceCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const current: Theme = user?.theme ?? 'CLASSIC';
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
  if (theme === 'CLASSIC') {
    return (
      <div className="flex h-20 overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc]" aria-hidden>
        <div className="w-10 space-y-1.5 border-r border-[#e2e8f0] bg-[#ffffff] p-1.5">
          <div className="size-3 rounded bg-[#0d9488]" />
          <div className="h-1.5 rounded bg-[#ccfbf1]" />
          <div className="h-1.5 rounded bg-[#e2e8f0]" />
          <div className="h-1.5 rounded bg-[#e2e8f0]" />
        </div>
        <div className="flex-1 space-y-1.5 p-2">
          <div className="h-2 w-16 rounded bg-[#334155]" />
          <div className="grid grid-cols-3 gap-1">
            <div className="h-6 rounded bg-[#ffffff]" />
            <div className="h-6 rounded bg-[#ffffff]" />
            <div className="h-6 rounded bg-[#ffffff]" />
          </div>
          <div className="h-2.5 w-10 rounded bg-[#0d9488]" />
        </div>
      </div>
    );
  }
  return (
    <div className="h-20 overflow-hidden rounded-xl border border-[#e5dbcd] bg-[#f6f1ea]" aria-hidden>
      <div className="flex items-center gap-1.5 border-b border-[#e5dbcd] bg-[#fffdf9] px-2 py-1.5">
        <div className="size-3 rounded-full bg-[#a9644c]" />
        <div className="h-2 w-6 rounded-full bg-[#66785a]" />
        <div className="h-1.5 w-5 rounded-full bg-[#d3c6b5]" />
        <div className="h-1.5 w-5 rounded-full bg-[#d3c6b5]" />
      </div>
      <div className="space-y-1.5 p-2">
        <div className="h-2 w-16 rounded-full bg-[#3f3a33]" />
        <div className="grid grid-cols-3 gap-1">
          <div className="h-5 rounded-lg bg-[#fffdf9]" />
          <div className="h-5 rounded-lg bg-[#fffdf9]" />
          <div className="h-5 rounded-lg bg-[#fffdf9]" />
        </div>
      </div>
    </div>
  );
}
