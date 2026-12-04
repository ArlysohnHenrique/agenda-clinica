import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api';
import { centsToInput, MAX_MONEY_CENTS, MAX_MONEY_MESSAGE, METHOD_LABEL, parseMoney } from '@/lib/format';
import { queryKeys, useTeam } from '@/lib/queries';
import type { EntryType, FinancialEntry, PaymentMethod } from '@/types';

const METHODS = Object.keys(METHOD_LABEL) as PaymentMethod[];
export const INCOME_CATEGORIES = ['Sessão', 'Avaliação psicológica', 'Pacote de sessões', 'Supervisão', 'Documento psicológico', 'Outros'];
export const EXPENSE_CATEGORIES = ['Aluguel', 'Salários', 'Impostos', 'Materiais', 'Sistemas e assinaturas', 'Marketing', 'Contas (água, luz, internet)', 'Outros'];

const schema = z.object({
  type: z.enum(['INCOME', 'EXPENSE']),
  amount: z
    .string()
    .refine((v) => {
      const cents = parseMoney(v);
      return cents !== null && !Number.isNaN(cents) && cents > 0;
    }, 'Informe um valor (ex.: 150,00)')
    .refine((v) => (parseMoney(v) ?? 0) <= MAX_MONEY_CENTS, MAX_MONEY_MESSAGE),
  method: z.enum(['PIX', 'CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'BANK_TRANSFER', 'HEALTH_INSURANCE', 'OTHER']),
  category: z.string().trim().min(1, 'Escolha a categoria').max(60),
  description: z.string().max(255),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data'),
  professionalId: z.string(),
});
type FormData = z.infer<typeof schema>;

/** Dados que já vêm preenchidos ao registrar um pagamento a partir de um paciente ou atendimento. */
export interface EntryPreset {
  type?: EntryType;
  patient?: { id: string; name: string };
  appointmentId?: string;
  professionalId?: string;
  amountCents?: number | null;
  /** Forma de pagamento combinada no agendamento. */
  method?: PaymentMethod | null;
  /** Lançamento existente a corrigir (modo edição). */
  entry?: FinancialEntry;
}

interface Props {
  open: boolean;
  preset: EntryPreset;
  onClose: () => void;
}

export function EntryFormModal({ open, preset, onClose }: Props) {
  const editing = preset.entry;
  const title = editing ? (editing.type === 'EXPENSE' ? 'Editar despesa' : 'Editar recebimento') : preset.type === 'EXPENSE' ? 'Nova despesa' : 'Registrar recebimento';
  const patient = editing?.patient ?? preset.patient;
  return (
    <Modal open={open} onClose={onClose} title={title} description={patient ? `Paciente: ${patient.name}` : undefined}>
      {open && <EntryForm preset={preset} onDone={onClose} />}
    </Modal>
  );
}

function EntryForm({ preset, onDone }: { preset: EntryPreset; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { hasRole } = useAuth();
  const { data: team = [] } = useTeam();
  const isAdmin = hasRole('ADMIN');
  const editing = preset.entry;
  const professionals = team.filter((m) => m.role !== 'RECEPTIONIST');

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: editing
      ? {
          type: editing.type,
          amount: centsToInput(editing.amountCents),
          method: editing.method,
          category: editing.category,
          description: editing.description ?? '',
          date: editing.date.slice(0, 10),
          professionalId: editing.professional?.id ?? '',
        }
      : {
          type: preset.type ?? 'INCOME',
          amount: centsToInput(preset.amountCents),
          method: preset.method ?? 'PIX',
          category: preset.type === 'EXPENSE' ? '' : 'Sessão',
          description: '',
          date: format(new Date(), 'yyyy-MM-dd'),
          professionalId: preset.professionalId ?? '',
        },
  });
  const type = watch('type');
  const baseCategories = type === 'EXPENSE' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  // Categoria fora da lista (ex.: "Taxas de pagamento", lançada pelo Mercado Pago) continua disponível na edição.
  const categories = editing && !baseCategories.includes(editing.category) ? [editing.category, ...baseCategories] : baseCategories;
  // O profissional só pode ser escolhido em recebimentos sem atendimento vinculado.
  const canChooseProfessional = type === 'INCOME' && !(editing ? editing.appointment : preset.appointmentId);

  const mutation = useMutation({
    mutationFn: (data: FormData) =>
      editing
        ? api.patch<FinancialEntry>(`/finance/entries/${editing.id}`, {
            amountCents: parseMoney(data.amount),
            method: data.method,
            category: data.category,
            description: data.description,
            date: data.date,
            ...(canChooseProfessional && { professionalId: data.professionalId || null }),
          })
        : api.post<FinancialEntry>('/finance/entries', {
        type: data.type,
        amountCents: parseMoney(data.amount),
        method: data.method,
        category: data.category,
        description: data.description,
        date: data.date,
        patientId: preset.patient?.id,
        appointmentId: preset.appointmentId,
        professionalId: data.type === 'INCOME' && data.professionalId ? data.professionalId : undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.financeAll });
      // Recebimento de um atendimento: ele passa de "A receber" para "Pago".
      if (preset.appointmentId || editing?.appointment) void queryClient.invalidateQueries({ queryKey: queryKeys.appointmentsAll });
      toast.success(editing ? 'Lançamento atualizado' : type === 'EXPENSE' ? 'Despesa registrada' : 'Recebimento registrado');
      onDone();
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao salvar'),
  });

  return (
    <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
      {isAdmin && !preset.patient && !editing && (
        <Select label="Tipo" {...register('type')}>
          <option value="INCOME">Entrada (recebimento)</option>
          <option value="EXPENSE">Saída (despesa)</option>
        </Select>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Valor (R$)" inputMode="decimal" placeholder="150,00" autoFocus error={errors.amount?.message} {...register('amount')} />
        <Input label="Data" type="date" error={errors.date?.message} {...register('date')} />
        <Select label="Forma de pagamento" {...register('method')}>
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABEL[m]}
            </option>
          ))}
        </Select>
        <Select label="Categoria" error={errors.category?.message} {...register('category')}>
          <option value="">Selecione</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </div>
      {canChooseProfessional && (
        <Select label="Profissional (opcional)" {...register('professionalId')}>
          <option value="">Nenhum</option>
          {professionals.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      )}
      <Input label="Descrição (opcional)" error={errors.description?.message} {...register('description')} />
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" loading={mutation.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
