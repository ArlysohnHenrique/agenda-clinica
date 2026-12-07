import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Combine, Pencil, ThumbsUp, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card } from '@/components/ui/misc';
import {
  CATEGORY_LABEL,
  STATUS_BADGE,
  STATUS_LABEL,
  suggestionKeys,
  type PlatformSuggestion,
  type SuggestionCategory,
  type SuggestionStatus,
} from '@/features/suggestions/types';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { formatDate } from './types';

const FILTERS: { id: 'PENDING' | 'BOARD' | 'CLOSED' | 'ALL'; label: string; statuses?: SuggestionStatus[] }[] = [
  { id: 'PENDING', label: 'Aguardando aprovação', statuses: ['PENDING'] },
  { id: 'BOARD', label: 'No quadro', statuses: ['OPEN', 'PLANNED', 'IN_PROGRESS', 'DONE'] },
  { id: 'CLOSED', label: 'Recusadas e juntadas', statuses: ['REJECTED', 'MERGED'] },
  { id: 'ALL', label: 'Todas' },
];
const EDITABLE_STATUSES: SuggestionStatus[] = ['PENDING', 'OPEN', 'PLANNED', 'IN_PROGRESS', 'DONE', 'REJECTED'];
const PUBLIC: SuggestionStatus[] = ['OPEN', 'PLANNED', 'IN_PROGRESS', 'DONE'];

const errorMessage = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/** Moderação da aba "Sugestões" das clínicas: aprovar, mover no quadro, responder, juntar repetidas. */
export function SuggestionsTab() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: suggestionKeys.platform,
    queryFn: () => api.get<{ items: PlatformSuggestion[]; pending: number }>('/platform/suggestions'),
  });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('PENDING');
  const [editing, setEditing] = useState<PlatformSuggestion | null>(null);
  const [merging, setMerging] = useState<PlatformSuggestion | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: suggestionKeys.platform });
    void queryClient.invalidateQueries({ queryKey: suggestionKeys.board });
  };

  const quick = useMutation({
    mutationFn: ({ id, status }: { id: string; status: SuggestionStatus }) => api.put(`/platform/suggestions/${id}`, { status }),
    onSuccess: (_, v) => {
      refresh();
      toast.success(v.status === 'OPEN' ? 'Aprovada: já aparece no quadro' : 'Sugestão recusada');
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível salvar')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/platform/suggestions/${id}`),
    onSuccess: () => {
      refresh();
      toast.success('Sugestão apagada');
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível apagar')),
  });

  const items = useMemo(() => {
    const statuses = FILTERS.find((f) => f.id === filter)?.statuses;
    return (data?.items ?? []).filter((i) => !statuses || statuses.includes(i.status));
  }, [data, filter]);

  if (isLoading || !data) return <Loading />;

  return (
    <div className="space-y-4">
      <Card className="p-4 text-sm text-slate-600">
        Sugestões novas só aparecem para as clínicas depois que você aprova. Antes de aprovar, confira se o texto não tem nome ou dado de paciente;
        se tiver, edite ou apague. O quadro nunca mostra quem enviou.
      </Card>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ${
              filter === f.id ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {f.label}
            {f.id === 'PENDING' && data.pending > 0 && <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 text-xs text-white">{data.pending}</span>}
          </button>
        ))}
      </div>

      <Card>
        {items.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-slate-400">Nenhuma sugestão aqui.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-slate-800">{item.title}</p>
                  <Badge className={STATUS_BADGE[item.status]}>{STATUS_LABEL[item.status]}</Badge>
                  <Badge className="bg-slate-100 text-slate-600">{CATEGORY_LABEL[item.category]}</Badge>
                  {item.eta && <Badge className="bg-slate-100 text-slate-600">Previsão: {item.eta}</Badge>}
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <ThumbsUp className="size-3.5" /> {item.votes}
                  </span>
                </div>
                <p className="whitespace-pre-line text-sm text-slate-600">{item.description}</p>
                {item.reply && <p className="text-sm text-brand-700">Resposta: {item.reply}</p>}
                {item.mergedInto && <p className="text-sm text-slate-500">Juntada com “{item.mergedInto.title}”</p>}
                <p className="text-xs text-slate-400">
                  {item.author ? `${item.author.name} (${item.author.email})` : 'Autor removido'}
                  {item.clinic ? ` · ${item.clinic.name}` : ''} · enviada em {formatDate(item.createdAt)}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {item.status === 'PENDING' && (
                    <>
                      <Button size="sm" onClick={() => quick.mutate({ id: item.id, status: 'OPEN' })} loading={quick.isPending && quick.variables?.id === item.id && quick.variables.status === 'OPEN'}>
                        Aprovar
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => quick.mutate({ id: item.id, status: 'REJECTED' })}>
                        Recusar
                      </Button>
                    </>
                  )}
                  {item.status !== 'MERGED' && (
                    <Button size="sm" variant="secondary" onClick={() => setEditing(item)}>
                      <Pencil className="size-4" /> Editar
                    </Button>
                  )}
                  {item.status !== 'MERGED' && (
                    <Button size="sm" variant="secondary" onClick={() => setMerging(item)}>
                      <Combine className="size-4" /> Juntar com outra
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (window.confirm(`Apagar de vez a sugestão “${item.title}”? Os votos também somem.`)) remove.mutate(item.id);
                    }}
                    loading={remove.isPending && remove.variables === item.id}
                  >
                    <Trash2 className="size-4" /> Apagar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {editing && <EditModal item={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      {merging && (
        <MergeModal item={merging} options={data.items.filter((i) => i.id !== merging.id && PUBLIC.includes(i.status))} onClose={() => setMerging(null)} onSaved={refresh} />
      )}
    </div>
  );
}

function EditModal({ item, onClose, onSaved }: { item: PlatformSuggestion; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    title: item.title,
    description: item.description,
    category: item.category,
    status: item.status,
    eta: item.eta ?? '',
    reply: item.reply ?? '',
  });
  const save = useMutation({
    mutationFn: () => api.put(`/platform/suggestions/${item.id}`, form),
    onSuccess: () => {
      onSaved();
      toast.success('Sugestão salva');
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível salvar')),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <Modal open title="Editar sugestão" description="O texto aparece no quadro sem o nome de quem enviou." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Título" value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={120} required />
        <Textarea label="Descrição" value={form.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} rows={5} required />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Assunto" value={form.category} onChange={(e) => set('category', e.target.value as SuggestionCategory)}>
            {(Object.keys(CATEGORY_LABEL) as SuggestionCategory[]).map((key) => (
              <option key={key} value={key}>
                {CATEGORY_LABEL[key]}
              </option>
            ))}
          </Select>
          <Select label="Situação" value={form.status} onChange={(e) => set('status', e.target.value as SuggestionStatus)}>
            {EDITABLE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
        <Input label="Previsão (opcional)" value={form.eta} onChange={(e) => set('eta', e.target.value)} maxLength={40} placeholder="Ex.: 1º trimestre de 2027" />
        <Textarea label="Resposta da equipe (opcional)" value={form.reply} onChange={(e) => set('reply', e.target.value)} maxLength={1000} rows={3} hint="Aparece no cartão para todas as clínicas." />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={save.isPending}>
            Salvar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function MergeModal({ item, options, onClose, onSaved }: { item: PlatformSuggestion; options: PlatformSuggestion[]; onClose: () => void; onSaved: () => void }) {
  const [targetId, setTargetId] = useState(options[0]?.id ?? '');
  const merge = useMutation({
    mutationFn: () => api.post(`/platform/suggestions/${item.id}/merge`, { targetId }),
    onSuccess: () => {
      onSaved();
      toast.success('Sugestões juntadas');
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível juntar')),
  });
  return (
    <Modal open title="Juntar com outra sugestão" description={`“${item.title}” sai do quadro e os votos (e o autor) passam para a escolhida.`} onClose={onClose}>
      {options.length === 0 ? (
        <p className="text-sm text-slate-500">Não há outra sugestão publicada no quadro para juntar.</p>
      ) : (
        <div className="space-y-4">
          <Select label="Juntar com" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title} ({o.votes} {o.votes === 1 ? 'voto' : 'votos'})
              </option>
            ))}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={() => merge.mutate()} loading={merge.isPending} disabled={!targetId}>
              Juntar
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
