import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, HeartHandshake, Lock } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import type { FormQuestion, PublicForm } from '@/types';
import { Shell } from './PublicBookingPage';

type Answers = Record<string, number | string>;

const isEmpty = (v: number | string | undefined) => v === undefined || (typeof v === 'string' && !v.trim());

/** Página que o paciente abre pelo link: responde a anamnese, o PHQ-9 ou o GAD-7. As respostas vão para o prontuário do profissional. */
export function PublicFormPage() {
  const { token = '' } = useParams();
  const [answers, setAnswers] = useState<Answers>({});
  const [missing, setMissing] = useState<string[]>([]);

  const query = useQuery({
    queryKey: ['public', 'form', token],
    queryFn: () => api.get<PublicForm>(`/public/forms/${encodeURIComponent(token)}`),
    retry: false,
  });
  const submit = useMutation({
    mutationFn: (body: Answers) => api.post<{ risk: boolean }>(`/public/forms/${encodeURIComponent(token)}`, { answers: body }),
    onSuccess: () => window.scrollTo({ top: 0 }),
  });

  const form = query.data;
  if (query.isLoading) {
    return (
      <Shell>
        <Spinner className="mx-auto size-6 text-brand-600" />
      </Shell>
    );
  }
  if (!form) {
    return (
      <Shell>
        <p className="text-center text-slate-600">Formulário não encontrado. Confira o link ou fale com a clínica.</p>
      </Shell>
    );
  }

  if (submit.isSuccess || form.status === 'ANSWERED') {
    return (
      <Shell title={form.clinicName}>
        <div className="text-center">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="size-7" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">{submit.isSuccess ? 'Respostas enviadas. Obrigado!' : 'Este formulário já foi respondido'}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {form.professionalName} vai ler as suas respostas. Se quiser acrescentar algo, converse na sessão.
          </p>
        </div>
        {submit.data?.risk && <SupportBox />}
      </Shell>
    );
  }

  if (form.status === 'EXPIRED') {
    return (
      <Shell title={form.clinicName}>
        <p className="text-center text-slate-600">Este link não vale mais. Peça um novo a {form.professionalName}.</p>
      </Shell>
    );
  }

  const set = (id: string, value: number | string) => {
    setAnswers((a) => ({ ...a, [id]: value }));
    setMissing((m) => m.filter((x) => x !== id));
  };

  const send = () => {
    const absent = form.questions.filter((q) => q.required && isEmpty(answers[q.id])).map((q) => q.id);
    setMissing(absent);
    if (absent.length) {
      document.getElementById(`q-${absent[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const body: Answers = {};
    for (const [id, v] of Object.entries(answers)) if (!isEmpty(v)) body[id] = typeof v === 'string' ? v.trim() : v;
    submit.mutate(body);
  };

  return (
    <Shell title={form.clinicName} subtitle={`${form.title} · ${form.professionalName}`}>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        noValidate
      >
        <div>
          <p className="text-slate-800">Olá, {form.patientFirstName}!</p>
          <p className="mt-1 text-sm text-slate-600">{form.intro}</p>
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-800">
            <Lock className="mt-0.5 size-4 shrink-0" />
            As respostas são sigilosas e vão só para {form.professionalName}.
          </p>
        </div>

        <ol className="space-y-5">
          {form.questions.map((q, i) => (
            <li key={q.id} id={`q-${q.id}`} className={`scroll-mt-6 rounded-xl p-3 ${missing.includes(q.id) ? 'bg-rose-50 ring-1 ring-rose-300' : ''}`}>
              <QuestionField index={i + 1} question={q} value={answers[q.id]} onChange={(v) => set(q.id, v)} />
              {missing.includes(q.id) && <p className="mt-1.5 text-xs font-medium text-rose-700">Responda esta pergunta para enviar.</p>}
            </li>
          ))}
        </ol>

        {missing.length > 0 && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Falta responder {missing.length === 1 ? '1 pergunta' : `${missing.length} perguntas`}.</p>}
        {submit.error && (
          <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{submit.error instanceof ApiError ? submit.error.message : 'Não foi possível enviar. Tente de novo.'}</p>
        )}
        <Button type="submit" className="w-full" loading={submit.isPending}>
          Enviar respostas
        </Button>
      </form>
    </Shell>
  );
}

function QuestionField({ index, question: q, value, onChange }: { index: number; question: FormQuestion; value: number | string | undefined; onChange: (v: number | string) => void }) {
  const label = (
    <>
      {index}. {q.text}
      {!q.required && q.type !== 'text' && <span className="font-normal text-slate-400"> (opcional)</span>}
    </>
  );
  if (q.type === 'text') {
    return (
      <div>
        <label htmlFor={`a-${q.id}`} className="block text-sm font-medium text-slate-800">
          {label}
          {q.required && <span className="text-rose-600"> *</span>}
        </label>
        {q.hint && <p className="text-xs text-slate-500">{q.hint}</p>}
        <textarea
          id={`a-${q.id}`}
          rows={q.required ? 5 : 3}
          maxLength={3000}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-100"
        />
      </div>
    );
  }
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-800">{label}</legend>
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {q.options!.map((o) => (
          <label
            key={o.value}
            className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${value === o.value ? 'bg-brand-50 text-brand-800 ring-brand-500' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}
          >
            <input type="radio" name={q.id} className="accent-brand-600" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Aparece quando o paciente marcou pensamentos de se ferir: canais de apoio imediato. */
function SupportBox() {
  return (
    <div className="mt-6 rounded-xl bg-sky-50 p-4 text-sm text-sky-900">
      <p className="flex items-center gap-2 font-semibold">
        <HeartHandshake className="size-5" /> Você não está sozinho(a)
      </p>
      <p className="mt-1.5">Se estiver passando por um momento difícil, procure ajuda agora:</p>
      <ul className="mt-2 space-y-1">
        <li>
          <strong>CVV</strong>: ligue <a href="tel:188" className="font-semibold underline">188</a> (gratuito, 24 horas) ou converse em cvv.org.br
        </li>
        <li>
          <strong>SAMU</strong>: <a href="tel:192" className="font-semibold underline">192</a> em caso de emergência
        </li>
        <li>Fale também com o seu profissional ou com alguém de confiança.</li>
      </ul>
    </div>
  );
}
