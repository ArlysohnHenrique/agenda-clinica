import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, Pencil, Plus, Search, UsersRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Avatar, Card, EmptyState, PageHeader } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { PatientFormModal } from '@/features/patients/PatientFormModal';
import { api, ApiError } from '@/lib/api';
import { formatCpf, formatDateOnly, formatPhone } from '@/lib/format';
import { queryKeys, usePatients } from '@/lib/queries';
import { useDebounce } from '@/lib/useDebounce';
import type { Patient } from '@/types';

export function PatientsPage() {
  const queryClient = useQueryClient();
  // A busca do menu lateral chega como ?busca=nome.
  const [params] = useSearchParams();
  const fromMenu = params.get('busca');
  const [search, setSearch] = useState(fromMenu ?? '');
  useEffect(() => {
    if (fromMenu === null) return;
    setSearch(fromMenu);
    setPage(1);
  }, [fromMenu]);
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const [modal, setModal] = useState<{ open: boolean; patient: Patient | null }>({ open: false, patient: null });

  const q = useDebounce(search.trim());
  const { data, isLoading, isFetching } = usePatients({ q, page, archived });
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const archiveMutation = useMutation({
    mutationFn: (patient: Patient) => api.post<Patient>(`/patients/${patient.id}/${archived ? 'unarchive' : 'archive'}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.patientsAll });
      toast.success(archived ? 'Paciente reativado' : 'Paciente arquivado');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao atualizar'),
  });

  return (
    <>
      <PageHeader
        title="Pacientes"
        description={data ? `${data.total} ${data.total === 1 ? 'paciente' : 'pacientes'}` : undefined}
        actions={
          <Button onClick={() => setModal({ open: true, patient: null })}>
            <Plus className="size-4" /> Novo paciente
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nome, CPF, telefone ou e-mail"
              aria-label="Buscar pacientes"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-100"
            />
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-sm">
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                onClick={() => {
                  setArchived(value);
                  setPage(1);
                }}
                className={clsx(
                  'rounded-lg px-3 py-1.5 font-medium transition',
                  archived === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                {value ? 'Arquivados' : 'Ativos'}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={UsersRound}
            title={q ? 'Nenhum paciente encontrado' : archived ? 'Nenhum paciente arquivado' : 'Nenhum paciente ainda'}
            description={q ? 'Tente outro termo de busca.' : archived ? undefined : 'Cadastre o primeiro paciente para começar a agendar.'}
            action={
              !q && !archived ? (
                <Button onClick={() => setModal({ open: true, patient: null })}>
                  <Plus className="size-4" /> Novo paciente
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className={clsx('overflow-x-auto transition-opacity', isFetching && 'opacity-60')}>
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">Paciente</th>
                  <th className="hidden px-5 py-3 font-medium md:table-cell">CPF</th>
                  <th className="hidden px-5 py-3 font-medium sm:table-cell">Telefone</th>
                  <th className="hidden px-5 py-3 font-medium lg:table-cell">Nascimento</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((patient) => (
                  <tr key={patient.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={patient.name} color="#64748b" />
                        <div className="min-w-0">
                          <Link to={`/pacientes/${patient.id}`} className="block truncate font-medium text-slate-800 hover:text-brand-700 hover:underline">
                            {patient.name}
                          </Link>
                          <p className="truncate text-xs text-slate-500">{patient.email ?? 'Sem e-mail'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-5 py-3 text-slate-600 md:table-cell">{formatCpf(patient.cpf)}</td>
                    <td className="hidden px-5 py-3 text-slate-600 sm:table-cell">{formatPhone(patient.phone)}</td>
                    <td className="hidden px-5 py-3 text-slate-600 lg:table-cell">{formatDateOnly(patient.birthDate)}</td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1">
                        {!archived && (
                          <Button variant="ghost" size="sm" onClick={() => setModal({ open: true, patient })} aria-label={`Editar ${patient.name}`}>
                            <Pencil className="size-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => archiveMutation.mutate(patient)}
                          aria-label={archived ? `Reativar ${patient.name}` : `Arquivar ${patient.name}`}
                          title={archived ? 'Reativar' : 'Arquivar'}
                        >
                          {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm text-slate-500">
            <span>
              Página {page} de {totalPages}
            </span>
            <div className="flex gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Próxima página">
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <PatientFormModal open={modal.open} patient={modal.patient} onClose={() => setModal({ open: false, patient: null })} />
    </>
  );
}
