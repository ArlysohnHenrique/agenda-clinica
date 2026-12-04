import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { DocumentFooter, DocumentHeader, DocumentSignature, DocumentWatermark } from '@/features/documents/DocumentLetterhead';
import { Spinner } from '@/components/ui/Spinner';
import { api } from '@/lib/api';
import { formatCpf, formatDateOnly, formatMoney, METHOD_LABEL } from '@/lib/format';
import { amountInWords } from '@/lib/extenso';
import { useProfessionalProfile } from '@/lib/queries';
import type { Receipt } from '@/types';

/** Recibo pronto para imprimir ou salvar em PDF (Imprimir → Salvar como PDF no navegador). */
export function ReceiptPage() {
  const { id = '' } = useParams();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['finance', 'receipt', id],
    queryFn: () => api.get<Receipt>(`/finance/entries/${id}/receipt`),
  });
  // Com profissional no lançamento, o recibo sai com o cabeçalho e a assinatura dele.
  const { data: profile } = useProfessionalProfile(data?.entry.professional?.id);

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner className="size-6 text-brand-600" />
      </div>
    );
  }
  if (isError || !data) {
    return <p className="p-10 text-center text-slate-500">Recibo não encontrado.</p>;
  }

  const { entry, clinicName, patientCpf } = data;
  const payer = entry.patient?.name;

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-2xl items-center justify-between print:hidden">
        <Link to="/financeiro" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" /> Voltar
        </Link>
        <Button onClick={() => window.print()}>
          <Printer className="size-4" /> Imprimir ou salvar PDF
        </Button>
      </div>

      <article className="relative isolate mx-auto max-w-2xl rounded-2xl bg-white p-6 shadow-sm sm:p-10 print:max-w-none print:rounded-none print:shadow-none">
        <DocumentWatermark profile={profile} />
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div>
            {profile && (
              <div className="mb-4">
                <DocumentHeader profile={profile} />
              </div>
            )}
            <p className="text-xs uppercase tracking-wide text-slate-500">Recibo</p>
            <h1 className="mt-1 text-xl font-semibold text-slate-900">{clinicName}</h1>
          </div>
          <div className="sm:text-right">
            <p className="text-xs text-slate-500">Valor</p>
            <p className="text-2xl font-semibold tabular-nums text-slate-900">{formatMoney(entry.amountCents)}</p>
          </div>
        </header>

        <p className="mt-8 leading-8 text-slate-700">
          Recebemos {payer ? <>de <strong>{payer}</strong></> : 'o valor de'}
          {patientCpf && <>, CPF {formatCpf(patientCpf)},</>} a importância de <strong>{formatMoney(entry.amountCents)}</strong> ({amountInWords(entry.amountCents)}), referente a{' '}
          <strong>{entry.category.toLowerCase()}</strong>
          {entry.professional && <> realizada por {entry.professional.name}</>}
          {entry.description && <> ({entry.description})</>}, paga via {METHOD_LABEL[entry.method].toLowerCase()} em {formatDateOnly(entry.date)}.
        </p>

        <div className="mt-16 grid grid-cols-1 items-end gap-10 text-sm text-slate-500 sm:mt-20 sm:grid-cols-2">
          <p>Data: {formatDateOnly(entry.date)}</p>
          {profile ? (
            <DocumentSignature profile={profile} />
          ) : (
            <div className="border-t border-slate-400 pt-2 text-center">
              Assinatura
              <br />
              {entry.professional?.name ?? clinicName}
            </div>
          )}
        </div>
        <div className="mt-10">
          <DocumentFooter profile={profile} />
        </div>
        <p className="mt-4 text-center text-xs text-slate-400">Recibo nº {entry.id.slice(0, 8).toUpperCase()}</p>
      </article>
    </div>
  );
}
