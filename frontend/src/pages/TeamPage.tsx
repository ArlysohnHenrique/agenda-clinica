import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, Card, EmptyState, PageHeader } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { UserFormModal } from '@/features/team/UserFormModal';
import { api, ApiError } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { queryKeys, useTeam } from '@/lib/queries';
import type { TeamMember } from '@/types';

export function TeamPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: team = [], isLoading } = useTeam();
  const [modal, setModal] = useState<{ open: boolean; member: TeamMember | null }>({ open: false, member: null });

  const toggleActive = useMutation({
    mutationFn: (member: TeamMember) => api.patch<TeamMember>(`/users/${member.id}`, { active: !member.active }),
    onSuccess: (member) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.team });
      toast.success(member.active ? 'Acesso reativado' : 'Acesso desativado');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Erro ao atualizar'),
  });

  return (
    <>
      <PageHeader
        title="Equipe"
        description="Gerencie quem acessa o sistema e o que cada pessoa pode ver."
        actions={
          <Button onClick={() => setModal({ open: true, member: null })}>
            <Plus className="size-4" /> Adicionar
          </Button>
        }
      />

      <Card>
        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : team.length === 0 ? (
          <EmptyState icon={Users} title="Nenhum membro" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {team.map((member) => (
              <li key={member.id} className="flex items-center gap-4 px-5 py-4">
                <Avatar name={member.name} color={member.active ? member.color : '#cbd5e1'} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-800">
                    {member.name}
                    {member.id === user?.id && <span className="ml-2 text-xs font-normal text-slate-400">(você)</span>}
                  </p>
                  <p className="truncate text-sm text-slate-500">
                    {member.email}
                    {member.specialty ? ` · ${member.specialty}` : ''}
                  </p>
                </div>
                <Badge className="hidden bg-slate-100 text-slate-600 sm:inline-flex">{ROLE_LABEL[member.role]}</Badge>
                {!member.active && <Badge className="bg-rose-50 text-rose-600">Inativo</Badge>}
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setModal({ open: true, member })} aria-label={`Editar ${member.name}`}>
                    <Pencil className="size-4" />
                  </Button>
                  {member.id !== user?.id && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleActive.mutate(member)}
                      aria-label={member.active ? `Desativar ${member.name}` : `Reativar ${member.name}`}
                      title={member.active ? 'Desativar acesso' : 'Reativar acesso'}
                    >
                      <Power className="size-4" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
        {[
          { role: 'ADMIN', text: 'Acesso total, incluindo equipe e configurações.' },
          { role: 'PROFESSIONAL', text: 'Vê e gerencia apenas a própria agenda.' },
          { role: 'RECEPTIONIST', text: 'Agenda para todos e cadastra pacientes.' },
        ].map(({ role, text }) => (
          <div key={role} className="rounded-2xl border border-dashed border-slate-200 p-4">
            <p className="font-medium text-slate-700">{ROLE_LABEL[role as TeamMember['role']]}</p>
            <p className="mt-1 text-slate-500">{text}</p>
          </div>
        ))}
      </div>

      <UserFormModal open={modal.open} member={modal.member} onClose={() => setModal({ open: false, member: null })} />
    </>
  );
}
