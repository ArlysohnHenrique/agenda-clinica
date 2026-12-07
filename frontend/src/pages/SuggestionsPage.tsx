import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Hammer, Lightbulb, MessageSquareText, Plus, Rocket, ThumbsUp, Trash2, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { Badge, Card, PageHeader } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import {
  CATEGORY_LABEL,
  STATUS_BADGE,
  STATUS_LABEL,
  suggestionKeys,
  type SuggestionBoard,
  type SuggestionCard,
  type SuggestionCategory,
  type SuggestionStatus,
} from '@/features/suggestions/types';
import { api, ApiError } from '@/lib/api';

const COLUMNS: { status: SuggestionStatus; title: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { status: 'OPEN', title: 'Sugestões', hint: 'Ideias de quem usa o SensPsi. Vote nas que fariam diferença para você.', icon: Lightbulb, tone: 'bg-sky-50 text-sky-700' },
  { status: 'PLANNED', title: 'Próximos passos', hint: 'Escolhidas para começar em breve.', icon: CalendarClock, tone: 'bg-violet-50 text-violet-700' },
  { status: 'IN_PROGRESS', title: 'Em desenvolvimento', hint: 'Sendo construídas agora.', icon: Hammer, tone: 'bg-orange-50 text-orange-700' },
  { status: 'DONE', title: 'Entregues', hint: 'Já disponíveis para usar.', icon: Rocket, tone: 'bg-emerald-50 text-emerald-700' },
];

const errorMessage = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

export function SuggestionsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: suggestionKeys.board, queryFn: () => api.get<SuggestionBoard>('/suggestions') });
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<SuggestionCard | null>(null);

  const vote = useMutation({
    mutationFn: (card: SuggestionCard) =>
      card.votedByMe ? api.delete<{ votes: number; votedByMe: boolean }>(`/suggestions/${card.id}/vote`) : api.post<{ votes: number; votedByMe: boolean }>(`/suggestions/${card.id}/vote`),
    onSuccess: (result, card) => {
      queryClient.setQueryData<SuggestionBoard>(suggestionKeys.board, (old) =>
        old && { ...old, board: old.board.map((c) => (c.id === card.id ? { ...c, ...result } : c)) },
      );
      setOpen((current) => (current?.id === card.id ? { ...current, ...result } : current));
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível registrar o voto')),
  });

  const withdraw = useMutation({
    mutationFn: (id: string) => api.delete(`/suggestions/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: suggestionKeys.board });
      toast.success('Sugestão retirada');
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível retirar')),
  });

  return (
    <>
      <PageHeader
        title="Sugestões"
        description="Conte o que faria o SensPsi melhor para o seu dia a dia e acompanhe o que está sendo construído."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Enviar sugestão
          </Button>
        }
      />

      {isLoading || !data ? (
        <div className="grid place-items-center py-20">
          <Spinner className="size-6 text-brand-600" />
        </div>
      ) : (
        <div className="space-y-8">
          <div className="-mx-4 overflow-x-auto px-4 pb-2 xl:mx-0 xl:overflow-visible xl:px-0">
            <div className="grid auto-cols-[minmax(270px,1fr)] grid-flow-col gap-4 xl:grid-flow-row xl:grid-cols-4">
              {COLUMNS.map((col) => {
                const cards = data.board.filter((c) => c.status === col.status);
                return (
                  <section key={col.status} className="flex flex-col rounded-2xl bg-slate-50/80 p-3 ring-1 ring-slate-200/70">
                    <header className="mb-3 px-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${col.tone}`}>
                          <col.icon className="size-3.5" /> {col.title}
                        </span>
                        <span className="text-xs text-slate-400">{cards.length}</span>
                      </div>
                      <p className="mt-2 text-xs text-slate-500">{col.hint}</p>
                    </header>
                    <div className="space-y-2.5 xl:max-h-[62vh] xl:overflow-y-auto xl:pr-0.5">
                      {cards.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">Nada por aqui ainda</p>
                      ) : (
                        cards.map((card) => (
                          <BoardCard key={card.id} card={card} onOpen={() => setOpen(card)} onVote={() => vote.mutate(card)} voting={vote.isPending && vote.variables?.id === card.id} />
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
          {data.updatedAt && <p className="-mt-6 text-xs text-slate-400">Quadro atualizado em {new Date(data.updatedAt).toLocaleDateString('pt-BR')}</p>}

          <MySuggestions items={data.mine} onWithdraw={(id) => withdraw.mutate(id)} withdrawing={withdraw.isPending ? withdraw.variables : undefined} />
        </div>
      )}

      <NewSuggestionModal open={creating} onClose={() => setCreating(false)} />

      <Modal open={!!open} title={open?.title ?? ''} description={open ? CATEGORY_LABEL[open.category] : undefined} onClose={() => setOpen(null)}>
        {open && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge className={STATUS_BADGE[open.status]}>{STATUS_LABEL[open.status]}</Badge>
              {open.eta && <Badge className="bg-slate-100 text-slate-600">Previsão: {open.eta}</Badge>}
              {open.mine && <Badge className="bg-brand-50 text-brand-700">Enviada por você</Badge>}
            </div>
            <p className="whitespace-pre-line text-sm text-slate-700">{open.description}</p>
            {open.reply && <TeamReply text={open.reply} />}
            {open.status !== 'DONE' && (
              <Button variant={open.votedByMe ? 'secondary' : 'primary'} onClick={() => vote.mutate(open)} loading={vote.isPending}>
                <ThumbsUp className="size-4" /> {open.votedByMe ? `Tirar meu voto (${open.votes})` : `Quero também (${open.votes})`}
              </Button>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}

function BoardCard({ card, onOpen, onVote, voting }: { card: SuggestionCard; onOpen: () => void; onVote: () => void; voting: boolean }) {
  const canVote = card.status !== 'DONE';
  return (
    <article className="group flex gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-brand-200 hover:shadow">
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 space-y-1.5 text-left">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{CATEGORY_LABEL[card.category]}</p>
        <h3 className="text-sm font-semibold text-slate-800 group-hover:text-brand-700">{card.title}</h3>
        <p className="line-clamp-3 text-xs text-slate-500">{card.description}</p>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {card.eta && <Badge className="bg-slate-100 text-slate-600">{card.eta}</Badge>}
          {card.reply && (
            <Badge className="bg-brand-50 text-brand-700">
              <MessageSquareText className="mr-1 size-3" /> Resposta
            </Badge>
          )}
          {card.mine && <Badge className="bg-brand-50 text-brand-700">Sua</Badge>}
        </div>
      </button>
      <div className="flex shrink-0 flex-col items-center gap-1">
        <button
          type="button"
          onClick={onVote}
          disabled={!canVote || voting}
          aria-pressed={card.votedByMe}
          aria-label={card.votedByMe ? 'Tirar meu voto' : 'Votar nesta sugestão'}
          title={canVote ? (card.votedByMe ? 'Tirar meu voto' : 'Quero também') : 'Já entregue'}
          className={`grid size-10 place-items-center rounded-xl ring-1 transition disabled:cursor-default ${
            card.votedByMe ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50 hover:text-brand-700'
          } ${!canVote ? 'opacity-60' : ''}`}
        >
          {voting ? <Spinner className="size-4" /> : <ThumbsUp className="size-4" />}
        </button>
        <span className="text-xs font-medium text-slate-500">{card.votes}</span>
      </div>
    </article>
  );
}

function TeamReply({ text }: { text: string }) {
  return (
    <div className="rounded-xl bg-brand-50/60 p-3 text-sm text-slate-700">
      <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-brand-700">
        <MessageSquareText className="size-3.5" /> Resposta da equipe SensPsi
      </p>
      <p className="whitespace-pre-line">{text}</p>
    </div>
  );
}

function MySuggestions({ items, onWithdraw, withdrawing }: { items: SuggestionCard[]; onWithdraw: (id: string) => void; withdrawing?: string }) {
  return (
    <Card>
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">Minhas sugestões</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Toda sugestão passa pela equipe do SensPsi antes de aparecer no quadro. Não escreva nomes nem dados de pacientes.
        </p>
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-400">Você ainda não enviou sugestões.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-slate-800">{item.title}</p>
                  <Badge className={STATUS_BADGE[item.status]}>{STATUS_LABEL[item.status]}</Badge>
                  {item.eta && <Badge className="bg-slate-100 text-slate-600">Previsão: {item.eta}</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {CATEGORY_LABEL[item.category]} · enviada em {new Date(item.createdAt).toLocaleDateString('pt-BR')}
                  {item.status !== 'PENDING' && item.status !== 'REJECTED' && item.status !== 'MERGED' && ` · ${item.votes} ${item.votes === 1 ? 'voto' : 'votos'}`}
                </p>
                {item.status === 'MERGED' && item.mergedInto && (
                  <p className="mt-1 text-sm text-slate-500">Era igual a “{item.mergedInto.title}”: o seu interesse foi somado a ela.</p>
                )}
                {item.reply && (
                  <div className="mt-2">
                    <TeamReply text={item.reply} />
                  </div>
                )}
              </div>
              {item.status === 'PENDING' && (
                <Button variant="ghost" size="sm" onClick={() => onWithdraw(item.id)} loading={withdrawing === item.id} aria-label={`Retirar ${item.title}`}>
                  <Trash2 className="size-4" /> Retirar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function NewSuggestionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<SuggestionCategory>('AGENDA');

  const create = useMutation({
    mutationFn: () => api.post<SuggestionCard>('/suggestions', { title, description, category }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: suggestionKeys.board });
      toast.success('Sugestão enviada! Ela aparece no quadro depois da aprovação da equipe.');
      setTitle('');
      setDescription('');
      setCategory('AGENDA');
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error, 'Não foi possível enviar')),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  return (
    <Modal open={open} title="Enviar sugestão" description="A equipe do SensPsi lê todas. As aprovadas aparecem no quadro para as outras clínicas votarem." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} minLength={5} required placeholder="Ex.: Avisar quando dois horários se chocam" />
        <Select label="Assunto" value={category} onChange={(e) => setCategory(e.target.value as SuggestionCategory)}>
          {(Object.keys(CATEGORY_LABEL) as SuggestionCategory[]).map((key) => (
            <option key={key} value={key}>
              {CATEGORY_LABEL[key]}
            </option>
          ))}
        </Select>
        <Textarea
          label="Descreva a ideia"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
          minLength={10}
          required
          rows={6}
          hint="Conte o problema que ela resolve no seu dia a dia. Não escreva nomes nem dados de pacientes."
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={create.isPending}>
            Enviar
          </Button>
        </div>
      </form>
    </Modal>
  );
}
