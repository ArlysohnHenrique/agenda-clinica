import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Lock, NotebookPen } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/auth/AuthContext";
import { api, ApiError } from "@/lib/api";
import { queryKeys, usePatientAppointments, useRecords } from "@/lib/queries";
import type { ClinicalRecord, RecordKind } from "@/types";

const MAX_LENGTH = 20_000;

/** Tipos de registro do prontuário psicológico (Resolução CFP nº 01/2009). */
export const RECORD_KINDS: {
  id: RecordKind;
  label: string;
  placeholder: string;
}[] = [
  {
    id: "EVOLUTION",
    label: "Evolução da sessão",
    placeholder:
      "Temas trabalhados, intervenções, como o paciente chegou e saiu, combinados para a próxima sessão…",
  },
  { id: "ANAMNESIS", label: "Anamnese", placeholder: "" },
  {
    id: "REFERRAL",
    label: "Encaminhamento / encerramento",
    placeholder:
      "Motivo, para quem foi encaminhado ou como se deu o encerramento…",
  },
  { id: "NOTE", label: "Outro registro", placeholder: "Registro livre…" },
];
const KIND_LABEL: Record<RecordKind, string> = {
  ANAMNESIS: "Anamnese",
  EVOLUTION: "Evolução",
  REFERRAL: "Encaminhamento / encerramento",
  DOCUMENT: "Documento emitido",
  NOTE: "Registro",
  ASSESSMENT: "Escala (formulário)",
};
const KIND_STYLE: Record<RecordKind, string> = {
  ANAMNESIS: "bg-violet-100 text-violet-700",
  EVOLUTION: "bg-brand-50 text-brand-700",
  REFERRAL: "bg-amber-100 text-amber-800",
  DOCUMENT: "bg-slate-200 text-slate-700",
  NOTE: "bg-slate-100 text-slate-600",
  ASSESSMENT: "bg-sky-100 text-sky-800",
};

/** Roteiro da anamnese psicológica: a profissional apaga o que não usar. */
const ANAMNESIS_TEMPLATE =
  "Demanda e queixa principal:\n\n" +
  "Histórico da queixa (início, frequência, o que piora ou melhora):\n\n" +
  "Histórico de vida (família, infância, escola, trabalho, relacionamentos):\n\n" +
  "Saúde (acompanhamentos anteriores, psiquiatria, medicações em uso, sono, alimentação):\n\n" +
  "Rede de apoio e rotina:\n\n" +
  "Expectativas e objetivos com o processo terapêutico:\n\n" +
  "Observações:\n";

/**
 * Prontuário do paciente: só os registros do profissional logado.
 * Registros não são editados nem apagados; uma correção é um novo registro.
 */
export function RecordsPanel({ patientId }: { patientId: string }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: records = [], isLoading } = useRecords(patientId);
  const { data: appointments = [] } = usePatientAppointments(patientId);
  const [content, setContent] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  // Primeiro registro do paciente costuma ser a anamnese; depois, a evolução de cada sessão.
  const [kind, setKind] = useState<RecordKind | null>(null);
  const [filter, setFilter] = useState<RecordKind | "ALL">("ALL");
  const currentKind: RecordKind =
    kind ?? (isLoading || records.length > 0 ? "EVOLUTION" : "ANAMNESIS");
  const kindInfo =
    RECORD_KINDS.find((k) => k.id === currentKind) ?? RECORD_KINDS[0];
  const shown =
    filter === "ALL" ? records : records.filter((r) => r.kind === filter);
  const kindsInUse = RECORD_KINDS.map((k) => k.id)
    .concat("DOCUMENT", "ASSESSMENT")
    .filter((k) => records.some((r) => r.kind === k));

  // Paciente sem registros abre direto na anamnese: já traz o roteiro.
  const defaultIsAnamnesis = kind === null && currentKind === "ANAMNESIS";
  useEffect(() => {
    if (defaultIsAnamnesis)
      setContent((c) => (c.trim() ? c : ANAMNESIS_TEMPLATE));
  }, [defaultIsAnamnesis]);

  const chooseKind = (next: RecordKind) => {
    setKind(next);
    // Anamnese começa com o roteiro (só se o campo estiver vazio ou com o roteiro intacto).
    if (next === "ANAMNESIS" && !content.trim()) setContent(ANAMNESIS_TEMPLATE);
    else if (next !== "ANAMNESIS" && content === ANAMNESIS_TEMPLATE)
      setContent("");
  };

  const myAppointments = appointments.filter(
    (a) => a.professional.id === user?.id && a.status !== "CANCELED",
  );

  const mutation = useMutation({
    mutationFn: () =>
      api.post<ClinicalRecord>(`/patients/${patientId}/records`, {
        content,
        kind: currentKind,
        appointmentId: appointmentId || undefined,
      }),
    onSuccess: () => {
      setContent("");
      setAppointmentId("");
      setKind(null);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.records(patientId),
      });
      toast.success("Registro salvo no prontuário");
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiError ? error.message : "Erro ao salvar o registro",
      ),
  });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <form
        className="space-y-4 lg:col-span-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (content.trim()) mutation.mutate();
        }}
      >
        <div className="flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <p>
            Só você vê os seus registros. O texto é criptografado e, depois de
            salvo, não pode ser alterado nem apagado.
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">Tipo do registro</p>
          <div className="flex flex-wrap gap-1.5">
            {RECORD_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={currentKind === k.id}
                onClick={() => chooseKind(k.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${currentKind === k.id ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="record-content"
            className="block text-sm font-medium text-slate-700"
          >
            {kindInfo.label}
          </label>
          <textarea
            id="record-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={MAX_LENGTH}
            rows={currentKind === "ANAMNESIS" ? 16 : 9}
            placeholder={kindInfo.placeholder}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
          />
          <p className="text-right text-xs text-slate-400">
            {content.length.toLocaleString("pt-BR")} /{" "}
            {MAX_LENGTH.toLocaleString("pt-BR")}
          </p>
        </div>
        {myAppointments.length > 0 && (
          <Select
            label="Sessão (opcional)"
            value={appointmentId}
            onChange={(e) => setAppointmentId(e.target.value)}
          >
            <option value="">Sem vínculo</option>
            {myAppointments.map((a) => (
              <option key={a.id} value={a.id}>
                {format(new Date(a.startsAt), "dd/MM/yyyy 'às' HH:mm")}
              </option>
            ))}
          </Select>
        )}
        <Button
          type="submit"
          loading={mutation.isPending}
          disabled={!content.trim()}
        >
          Salvar registro
        </Button>
      </form>

      <div className="lg:col-span-3">
        {isLoading ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6 text-brand-600" />
          </div>
        ) : records.length === 0 ? (
          <EmptyState
            icon={NotebookPen}
            title="Nenhum registro seu ainda"
            description="Comece pela anamnese; depois registre a evolução de cada sessão. Os registros aparecem aqui, do mais recente para o mais antigo."
          />
        ) : (
          <>
            {kindsInUse.length > 1 && (
              <div
                className="mb-4 flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filtrar registros"
              >
                {(["ALL", ...kindsInUse] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${filter === k ? "bg-slate-800 text-white ring-slate-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                  >
                    {k === "ALL" ? "Todos" : KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            )}
            <ol className="relative space-y-5 border-l border-slate-200 pl-6">
              {shown.map((record) => (
                <li key={record.id} className="relative">
                  <span className="absolute -left-[31px] top-1.5 size-3 rounded-full border-2 border-white bg-brand-600" />
                  <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                    <span
                      className={`rounded-full px-2 py-0.5 ${KIND_STYLE[record.kind]}`}
                    >
                      {KIND_LABEL[record.kind]}
                    </span>
                    {format(
                      new Date(record.createdAt),
                      "d 'de' MMMM 'de' yyyy, HH:mm",
                      { locale: ptBR },
                    )}
                    {record.appointment &&
                      ` · sessão de ${format(new Date(record.appointment.startsAt), "dd/MM HH:mm")}`}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-800">
                    {record.content}
                  </p>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
