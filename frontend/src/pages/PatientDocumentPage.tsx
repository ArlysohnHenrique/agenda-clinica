import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, isSameDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, ArrowLeft, Printer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthContext";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import {
  councilLabel,
  displayName,
  DocumentFooter,
  DocumentHeader,
  DocumentSignature,
  DocumentWatermark,
} from "@/features/documents/DocumentLetterhead";
import { api, ApiError } from "@/lib/api";
import { formatCpf } from "@/lib/format";
import {
  queryKeys,
  usePatient,
  usePatientAppointments,
  useProfessionalProfile,
} from "@/lib/queries";
import type { Appointment, Patient, ProfessionalProfile } from "@/types";

type DocType = "declaracao" | "atestado" | "relatorio" | "laudo" | "parecer";

/** Documentos escritos pela psicóloga ou psicólogo, conforme a Resolução CFP nº 06/2019. */
const DOC_TYPES: { id: DocType; label: string }[] = [
  { id: "declaracao", label: "Declaração" },
  { id: "atestado", label: "Atestado psicológico" },
  { id: "relatorio", label: "Relatório psicológico" },
  { id: "laudo", label: "Laudo psicológico" },
  { id: "parecer", label: "Parecer psicológico" },
];

/** Modelos com os itens que a Resolução CFP nº 06/2019 pede em cada documento. */
function template(
  type: DocType,
  patient: Patient,
  appointmentToday: Appointment | undefined,
  profile: ProfessionalProfile | undefined,
): { title: string; body: string } {
  const who = `${patient.name}${patient.cpf ? `, CPF ${formatCpf(patient.cpf)}` : ""}`;
  const today = format(new Date(), "dd/MM/yyyy");
  const council = profile ? councilLabel(profile) : null;
  const author = profile
    ? `${displayName(profile)}${council ? ` (${council})` : ""}`
    : "";
  const identification = (role: string) =>
    `1. Identificação\n${role}: ${author}\nInteressado(a): ${patient.name}\nSolicitante: \nFinalidade: `;
  switch (type) {
    case "declaracao": {
      const hours = appointmentToday
        ? `, no horário das ${format(new Date(appointmentToday.startsAt), "HH:mm")} às ${format(new Date(appointmentToday.endsAt), "HH:mm")}`
        : ", no horário das __:__ às __:__";
      return {
        title: "Declaração",
        body: `Declaro, para fins de ___, que ${who}, compareceu a atendimento psicológico nesta data (${today})${hours}.`,
      };
    }
    case "atestado":
      return {
        title: "Atestado psicológico",
        body: `Atesto, para fins de ___, que ${who}, encontra-se em acompanhamento psicológico e, com base na avaliação realizada, ___.\n\nSugere-se afastamento de suas atividades por ___ dia(s), a partir de ${today}.`,
      };
    case "relatorio":
      return {
        title: "Relatório psicológico",
        body: `${identification("Autor(a)/relator(a)")}\n\n2. Descrição da demanda\n\n\n3. Procedimento\n\n\n4. Análise\n\n\n5. Conclusão\n`,
      };
    case "laudo":
      return {
        title: "Laudo psicológico",
        body: `${identification("Autor(a)")}\n\n2. Descrição da demanda\n\n\n3. Procedimento\n\n\n4. Análise\n\n\n5. Conclusão\n\n\n6. Referências\n`,
      };
    case "parecer":
      return {
        title: "Parecer psicológico",
        body: `1. Identificação\nParecerista: ${author}\nAssunto/finalidade: \n\n2. Descrição da demanda\n\n\n3. Análise\n\n\n4. Conclusão\n\n\n5. Referências\n`,
      };
  }
}

/** Documento psicológico do paciente (declaração, atestado, relatório, laudo, parecer) para imprimir ou salvar em PDF. */
export function PatientDocumentPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: patient, isLoading } = usePatient(id);
  const { data: appointments } = usePatientAppointments(id);
  const { data: profile } = useProfessionalProfile(user?.id);

  const [type, setType] = useState<DocType>("declaracao");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saveCopy, setSaveCopy] = useState(true);
  const [savedContent, setSavedContent] = useState<string | null>(null);

  // Atendimento de hoje deste profissional (usado na declaração de comparecimento).
  const appointmentToday = useMemo(
    () =>
      appointments?.find(
        (a) =>
          a.professional.id === user?.id &&
          isSameDay(new Date(a.startsAt), new Date()) &&
          a.status !== "CANCELED" &&
          a.status !== "NO_SHOW",
      ),
    [appointments, user?.id],
  );

  useEffect(() => {
    if (!patient) return;
    const t = template(type, patient, appointmentToday, profile);
    setTitle(t.title);
    setBody(t.body);
  }, [type, patient, appointmentToday, profile]);

  const city = profile?.docCity;
  const dateLine = `${city ? `${city}, ` : ""}${format(new Date(), "d 'de' MMMM 'de' yyyy", { locale: ptBR })}`;
  const copy = `Documento emitido em ${format(new Date(), "dd/MM/yyyy HH:mm")}: ${title}\n\n${body.trim()}`;

  const saveToRecord = useMutation({
    mutationFn: () =>
      api.post(`/patients/${id}/records`, {
        content: copy,
        appointmentId: appointmentToday?.id,
        kind: "DOCUMENT",
      }),
    onSuccess: () => {
      setSavedContent(body.trim());
      void queryClient.invalidateQueries({ queryKey: queryKeys.records(id) });
      toast.success("Cópia salva no prontuário");
    },
  });

  const print = async () => {
    if (!body.trim()) {
      toast.error("Escreva o conteúdo do documento");
      return;
    }
    // Só guarda de novo se o texto mudou desde a última cópia salva.
    if (saveCopy && savedContent !== body.trim()) {
      try {
        await saveToRecord.mutateAsync();
      } catch (error) {
        toast.error(
          error instanceof ApiError
            ? error.message
            : "Não foi possível salvar a cópia no prontuário",
        );
        return;
      }
    }
    window.print();
  };

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner className="size-6 text-brand-600" />
      </div>
    );
  }
  if (!patient)
    return (
      <p className="p-10 text-center text-slate-500">
        Paciente não encontrado.
      </p>
    );

  const missingProfile = profile && !councilLabel(profile);

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto mb-4 max-w-3xl space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={`/pacientes/${id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="size-4" /> {patient.name}
          </Link>
          <Button onClick={() => void print()} loading={saveToRecord.isPending}>
            <Printer className="size-4" /> Imprimir ou salvar PDF
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {DOC_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setType(t.id)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 ${type === t.id ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}
            >
              {t.label}
            </button>
          ))}
          <label className="ml-auto inline-flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={saveCopy}
              onChange={(e) => setSaveCopy(e.target.checked)}
              className="size-4 rounded border-slate-300 text-brand-600"
            />
            Salvar cópia no prontuário ao imprimir
          </label>
        </div>
        {missingProfile && (
          <p className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            <AlertTriangle className="size-4 shrink-0" />
            Seu registro no conselho ainda não foi preenchido.{" "}
            <Link to="/configuracoes?aba=documentos" className="font-medium underline">
              Completar em Configurações
            </Link>
          </p>
        )}
        <p className="text-xs text-slate-500">
          Clique no título ou no texto do documento para editar. Os modelos
          seguem os itens da Resolução CFP nº 06/2019; confira e complete antes
          de emitir.
        </p>
      </div>

      <article className="relative isolate mx-auto flex min-h-[29.7cm] max-w-3xl flex-col rounded-2xl bg-white p-6 shadow-sm sm:p-12 print:min-h-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        <DocumentWatermark profile={profile} />
        <header className="border-b border-slate-200 pb-6">
          <DocumentHeader profile={profile} />
        </header>

        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Título do documento"
          maxLength={80}
          className="mt-8 w-full rounded-lg text-center text-lg font-semibold uppercase tracking-wide text-slate-900 outline-none hover:bg-slate-50 focus:bg-slate-50 print:hidden"
        />
        <h1 className="mt-8 hidden text-center text-lg font-semibold uppercase tracking-wide text-slate-900 print:block">
          {title}
        </h1>

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-label="Texto do documento"
          maxLength={15000}
          rows={Math.max(12, body.split("\n").length + 2)}
          className="mt-6 w-full resize-none rounded-lg p-2 leading-7 text-slate-800 outline-none hover:bg-slate-50 focus:bg-slate-50 print:hidden"
        />
        <div className="mt-6 hidden whitespace-pre-wrap p-2 leading-7 text-slate-800 print:block">
          {body}
        </div>

        <div className="mt-auto pt-12">
          <p className="mb-14 text-right text-slate-700">{dateLine}</p>
          <DocumentSignature profile={profile} />
          <div className="mt-10">
            <DocumentFooter profile={profile} />
          </div>
        </div>
      </article>
    </div>
  );
}
