import { clsx } from 'clsx';
import { format, subYears } from 'date-fns';
import { ArrowLeft, CalendarDays, FileText, Pencil, Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Avatar, Badge, Card, EmptyState } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { EntriesTable } from '@/features/finance/EntriesTable';
import { EntryFormModal } from '@/features/finance/EntryFormModal';
import { PatientFormModal } from '@/features/patients/PatientFormModal';
import { PortalLinkButton } from '@/features/patients/PortalLinkModal';
import { PrivacyPanel } from '@/features/patients/PrivacyPanel';
import { PatientMessagesPanel } from '@/features/whatsapp/PatientMessagesPanel';
import { PatientBillingPanel } from '@/features/patient-billing/PatientBillingPanel';
import { RecordsPanel } from '@/features/records/RecordsPanel';
import { FormsPanel } from '@/features/forms/FormsPanel';
import { formatCpf, formatDateOnly, formatMoney, formatPhone, STATUS_LABEL, STATUS_STYLE } from '@/lib/format';
import { PaymentBadge } from '@/features/payments/PaymentActions';
import { useEntries, usePatient, usePatientAppointments } from '@/lib/queries';
import type { Role } from '@/types';

type Tab = 'atendimentos' | 'cobranca' | 'prontuario' | 'formularios' | 'financeiro' | 'mensagens' | 'privacidade';

const TABS: { id: Tab; label: string; roles: Role[] }[] = [
  { id: 'atendimentos', label: 'Atendimentos', roles: ['ADMIN', 'PROFESSIONAL', 'RECEPTIONIST'] },
  { id: 'cobranca', label: 'Cobrança', roles: ['ADMIN', 'PROFESSIONAL', 'RECEPTIONIST'] },
  { id: 'prontuario', label: 'Prontuário', roles: ['ADMIN', 'PROFESSIONAL'] },
  { id: 'formularios', label: 'Formulários', roles: ['ADMIN', 'PROFESSIONAL'] },
  { id: 'financeiro', label: 'Financeiro', roles: ['ADMIN', 'RECEPTIONIST'] },
  { id: 'mensagens', label: 'Mensagens', roles: ['ADMIN', 'PROFESSIONAL', 'RECEPTIONIST'] },
  { id: 'privacidade', label: 'Privacidade', roles: ['ADMIN'] },
];

export function PatientDetailPage() {
  const { id = '' } = useParams();
  const { hasRole } = useAuth();
  const { data: patient, isLoading, isError } = usePatient(id);
  const tabs = TABS.filter((t) => hasRole(...t.roles));
  // ?aba=cobranca abre direto na aba (link do agendamento e do financeiro).
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => tabs.find((t) => t.id === params.get('aba'))?.id ?? 'atendimentos');
  const [editing, setEditing] = useState(false);

  if (isLoading) {
    return (
      <div className="grid place-items-center py-24">
        <Spinner className="size-6 text-brand-600" />
      </div>
    );
  }
  if (isError || !patient) {
    return <EmptyState icon={CalendarDays} title="Paciente não encontrado" action={<Link to="/pacientes" className="text-sm font-medium text-brand-700">Voltar para pacientes</Link>} />;
  }

  return (
    <>
      <Link to="/pacientes" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Pacientes
      </Link>

      <Card className="mb-6 p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={patient.name} color="#0f766e" className="size-14 text-base" />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold text-slate-900">{patient.name}</h1>
              <p className="text-sm text-slate-500">
                {[formatPhone(patient.phone), patient.email].filter((v) => v && v !== '—').join(' · ') || 'Sem contato cadastrado'}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {patient.archivedAt && <Badge className="bg-slate-100 text-slate-600">Arquivado</Badge>}
                {!patient.consentAt && <Badge className="bg-amber-100 text-amber-800">Sem consentimento LGPD</Badge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasRole('ADMIN', 'PROFESSIONAL') && !patient.anonymizedAt && (
              <Link
                to={`/pacientes/${patient.id}/documento`}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              >
                <FileText className="size-4" /> Documentos
              </Link>
            )}
            {!patient.archivedAt && !patient.anonymizedAt && <PortalLinkButton patientId={patient.id} />}
            {!patient.archivedAt && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="size-4" /> Editar
              </Button>
            )}
          </div>
        </div>
        <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-5 text-sm sm:grid-cols-3">
          <Info label="CPF" value={formatCpf(patient.cpf)} />
          <Info label="Nascimento" value={formatDateOnly(patient.birthDate)} />
          <Info label="Cadastro" value={format(new Date(patient.createdAt), 'dd/MM/yyyy')} />
        </dl>
        {patient.notes && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{patient.notes}</p>}
      </Card>

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={clsx(
              '-mb-px flex-1 whitespace-nowrap border-b-2 px-1.5 py-2.5 text-xs font-medium transition sm:flex-none sm:px-4 sm:text-sm',
              tab === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {t.label}
            {t.id === 'privacidade' && <span className="hidden sm:inline"> (LGPD)</span>}
          </button>
        ))}
      </div>

      <Card className="p-5 sm:p-6">
        {tab === 'atendimentos' && <AppointmentsTab patientId={patient.id} />}
        {tab === 'cobranca' && <PatientBillingPanel patientId={patient.id} />}
        {tab === 'prontuario' && <RecordsPanel patientId={patient.id} />}
        {tab === 'formularios' && <FormsPanel patientId={patient.id} />}
        {tab === 'financeiro' && <FinanceTab patient={{ id: patient.id, name: patient.name }} />}
        {tab === 'mensagens' && <PatientMessagesPanel patient={patient} />}
        {tab === 'privacidade' && <PrivacyPanel patient={patient} />}
      </Card>

      <PatientFormModal open={editing} patient={patient} onClose={() => setEditing(false)} />
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-slate-800">{value}</dd>
    </div>
  );
}

function AppointmentsTab({ patientId }: { patientId: string }) {
  const { data = [], isLoading } = usePatientAppointments(patientId);
  if (isLoading) return <Spinner className="mx-auto size-6 text-brand-600" />;
  if (data.length === 0) return <EmptyState icon={CalendarDays} title="Nenhum atendimento" description="Agende pela tela Agenda." />;
  return (
    <ul className="divide-y divide-slate-100">
      {data.map((a) => (
        <li key={a.id} className="flex items-center gap-4 py-3">
          <span className="w-24 shrink-0 text-sm font-medium tabular-nums text-slate-700 sm:w-36">{format(new Date(a.startsAt), 'dd/MM/yyyy HH:mm')}</span>
          <span className="h-8 w-1 rounded-full" style={{ backgroundColor: a.professional.color }} />
          <span className="min-w-0 flex-1 truncate text-sm text-slate-600">
            {a.professional.name}
            {a.priceCents !== null && ` · ${formatMoney(a.priceCents)}`}
          </span>
          {/* Situação com largura fixa: as etiquetas ficam alinhadas em coluna. No celular, uma embaixo da outra. */}
          <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
            <PaymentBadge appointment={a} />
            <Badge className={`min-w-24 justify-center ${STATUS_STYLE[a.status]}`}>{STATUS_LABEL[a.status]}</Badge>
          </span>
        </li>
      ))}
    </ul>
  );
}

function FinanceTab({ patient }: { patient: { id: string; name: string } }) {
  const [open, setOpen] = useState(false);
  const today = new Date();
  const { data = [], isLoading } = useEntries({
    from: format(subYears(today, 1), 'yyyy-MM-dd'),
    to: format(today, 'yyyy-MM-dd'),
    patientId: patient.id,
  });
  const total = data.filter((e) => !e.canceledAt && e.type === 'INCOME').reduce((sum, e) => sum + e.amountCents, 0);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Recebido nos últimos 12 meses: <strong className="text-slate-900">{formatMoney(total)}</strong>
        </p>
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" /> Registrar recebimento
        </Button>
      </div>
      {isLoading ? (
        <Spinner className="mx-auto size-6 text-brand-600" />
      ) : data.length === 0 ? (
        <EmptyState icon={Wallet} title="Nenhum lançamento nos últimos 12 meses" />
      ) : (
        <EntriesTable entries={data} showPatient={false} />
      )}
      <EntryFormModal open={open} preset={{ type: 'INCOME', patient }} onClose={() => setOpen(false)} />
    </>
  );
}
