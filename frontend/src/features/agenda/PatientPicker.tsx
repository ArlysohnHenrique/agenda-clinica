import { clsx } from 'clsx';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { formatPhone } from '@/lib/format';
import { usePatients } from '@/lib/queries';
import { useDebounce } from '@/lib/useDebounce';
import type { BillingMode } from '@/types';

export interface PickedPatient {
  id: string;
  name: string;
  /** Valor da sessão e forma de cobrança do paciente (só ao escolher na lista). */
  sessionPriceCents?: number | null;
  billingMode?: BillingMode;
  /** Data de nascimento (só ao escolher na lista): sem ela, a agenda avisa. */
  birthDate?: string | null;
}

interface Props {
  value: PickedPatient | null;
  onChange: (patient: PickedPatient | null) => void;
  error?: string;
}

/** Campo de busca de paciente com lista de sugestões. */
export function PatientPicker({ value, onChange, error }: Props) {
  const [search, setSearch] = useState('');
  const q = useDebounce(search.trim());
  const { data, isFetching } = usePatients({ q, page: 1, archived: false });

  if (value) {
    return (
      <div className="space-y-1.5">
        <span className="block text-sm font-medium text-slate-700">Paciente</span>
        <div className="flex h-11 items-center justify-between rounded-xl border border-brand-200 bg-brand-50 px-3.5 text-sm">
          <span className="font-medium text-brand-800">{value.name}</span>
          <button type="button" onClick={() => onChange(null)} className="rounded p-1 text-brand-700 hover:bg-brand-100" aria-label="Trocar paciente">
            <X className="size-4" />
          </button>
        </div>
      </div>
    );
  }

  const results = data?.items.slice(0, 6) ?? [];

  return (
    <div className="space-y-1.5">
      <label htmlFor="patient-search" className="block text-sm font-medium text-slate-700">
        Paciente
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          id="patient-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Digite para buscar"
          autoComplete="off"
          aria-invalid={!!error}
          className={clsx(
            'h-11 w-full rounded-xl border bg-white pl-10 pr-3 text-sm focus:outline-none focus:ring-4',
            error ? 'border-rose-300 focus:ring-rose-100' : 'border-slate-200 focus:border-brand-500 focus:ring-brand-100',
          )}
        />
      </div>
      <ul className="max-h-52 overflow-y-auto rounded-xl border border-slate-100" role="listbox" aria-label="Pacientes encontrados">
        {results.length === 0 ? (
          <li className="px-3.5 py-3 text-sm text-slate-500">{isFetching ? 'Buscando…' : 'Nenhum paciente encontrado'}</li>
        ) : (
          results.map((patient) => (
            <li key={patient.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => onChange({ id: patient.id, name: patient.name, sessionPriceCents: patient.sessionPriceCents, billingMode: patient.billingMode, birthDate: patient.birthDate })}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm hover:bg-slate-50"
              >
                <span className="font-medium text-slate-800">{patient.name}</span>
                {patient.phone && <span className="text-xs text-slate-500">{formatPhone(patient.phone)}</span>}
              </button>
            </li>
          ))
        )}
      </ul>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
