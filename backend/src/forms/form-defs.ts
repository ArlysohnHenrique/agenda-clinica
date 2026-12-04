import { FormKind } from '@prisma/client';

/**
 * Formulários que o paciente responde pelo link: ficha de anamnese (respostas abertas) e as escalas
 * PHQ-9 (sintomas depressivos) e GAD-7 (ansiedade), de uso livre, nas versões em português.
 * Escalas são instrumentos de rastreio: a pontuação ajuda, mas não substitui a avaliação clínica.
 * Funções puras (sem banco), testadas em form-defs.spec.ts.
 */

export interface Option {
  value: number;
  label: string;
}

export interface Question {
  id: string;
  text: string;
  /** scale: opções com pontos (entram na soma). choice: opções sem pontos. text: resposta aberta. */
  type: 'scale' | 'choice' | 'text';
  options?: Option[];
  required: boolean;
  hint?: string;
}

export interface FormDef {
  kind: FormKind;
  /** Nome mostrado ao paciente (página e WhatsApp). */
  title: string;
  intro: string;
  questions: Question[];
  /** Pontuação máxima (escalas). */
  maxScore?: number;
}

export interface FormResult {
  score: number | null;
  maxScore: number | null;
  /** Faixa da pontuação ("Moderada"...). */
  severity: string | null;
  /** PHQ-9: o paciente marcou pensamentos de se ferir ou de morte (item 9 acima de zero). */
  risk: boolean;
}

export type Answers = Record<string, number | string>;

const FREQUENCY: Option[] = [
  { value: 0, label: 'Nenhuma vez' },
  { value: 1, label: 'Vários dias' },
  { value: 2, label: 'Mais da metade dos dias' },
  { value: 3, label: 'Quase todos os dias' },
];

const DIFFICULTY: Option[] = [
  { value: 0, label: 'Nenhuma dificuldade' },
  { value: 1, label: 'Alguma dificuldade' },
  { value: 2, label: 'Muita dificuldade' },
  { value: 3, label: 'Extrema dificuldade' },
];

const difficultyQuestion: Question = {
  id: 'dificuldade',
  text: 'Se você marcou algum dos problemas, quanta dificuldade eles causaram para trabalhar, cuidar da casa ou se relacionar com as pessoas?',
  type: 'choice',
  options: DIFFICULTY,
  required: false,
};

const scale = (texts: string[]): Question[] => texts.map((text, i) => ({ id: `q${i + 1}`, text, type: 'scale', options: FREQUENCY, required: true }));

const text = (id: string, question: string, hint?: string, required = false): Question => ({ id, text: question, type: 'text', required, hint });

export const FORM_DEFS: Record<FormKind, FormDef> = {
  ANAMNESIS: {
    kind: 'ANAMNESIS',
    title: 'Ficha de anamnese',
    intro:
      'Estas perguntas ajudam a conhecer você antes da sessão. Responda com calma, do seu jeito. Só a pergunta sobre o motivo da procura é obrigatória: as outras você pode deixar em branco e conversar na sessão.',
    questions: [
      text('motivo', 'O que levou você a procurar atendimento agora?', 'Conte o que está acontecendo e o que mais incomoda.', true),
      text('inicio', 'Desde quando isso acontece? Algo marcou o começo?'),
      text('tratamentos', 'Você já fez terapia ou tratamento psiquiátrico antes? Como foi?'),
      text('medicamentos', 'Usa algum medicamento hoje? Quais?'),
      text('saude', 'Tem alguma questão de saúde física, diagnóstico ou acompanhamento médico?'),
      text('sono', 'Como estão o seu sono e a sua alimentação?'),
      text('substancias', 'Como é o seu uso de álcool, cigarro ou outras substâncias?'),
      text('convivio', 'Com quem você mora? Com quem pode contar quando precisa?'),
      text('rotina', 'Como está a sua rotina de trabalho, estudo e lazer?'),
      text('familia', 'Há histórico de questões de saúde mental na família?'),
      text('expectativas', 'O que você espera da terapia?'),
      text('outros', 'Quer contar mais alguma coisa?'),
    ],
  },
  PHQ9: {
    kind: 'PHQ9',
    title: 'Questionário PHQ-9',
    intro: 'Nas últimas duas semanas, com que frequência você foi incomodado(a) por algum dos problemas abaixo? Marque uma opção em cada linha.',
    maxScore: 27,
    questions: [
      ...scale([
        'Pouco interesse ou pouco prazer em fazer as coisas',
        'Sentir-se para baixo, deprimido(a) ou sem perspectiva',
        'Dificuldade para pegar no sono ou permanecer dormindo, ou dormir mais do que de costume',
        'Sentir-se cansado(a) ou com pouca energia',
        'Falta de apetite ou comer demais',
        'Sentir-se mal consigo mesmo(a), ou achar que é um fracasso, ou que decepcionou sua família ou a si mesmo(a)',
        'Dificuldade para se concentrar nas coisas, como ler o jornal ou ver televisão',
        'Lentidão para se movimentar ou falar, a ponto de outras pessoas perceberem; ou o oposto: estar tão agitado(a) ou inquieto(a) que se mexe muito mais do que de costume',
        'Pensar em se ferir de alguma maneira ou que seria melhor estar morto(a)',
      ]),
      difficultyQuestion,
    ],
  },
  GAD7: {
    kind: 'GAD7',
    title: 'Questionário GAD-7',
    intro: 'Nas últimas duas semanas, com que frequência você foi incomodado(a) por algum dos problemas abaixo? Marque uma opção em cada linha.',
    maxScore: 21,
    questions: [
      ...scale([
        'Sentir-se nervoso(a), ansioso(a) ou muito tenso(a)',
        'Não ser capaz de impedir ou de controlar as preocupações',
        'Preocupar-se muito com diversas coisas',
        'Dificuldade para relaxar',
        'Ficar tão agitado(a) que é difícil permanecer sentado(a)',
        'Ficar facilmente aborrecido(a) ou irritado(a)',
        'Sentir medo, como se algo horrível fosse acontecer',
      ]),
      difficultyQuestion,
    ],
  },
};

/** Faixas usuais (Kroenke e Spitzer): até 4 mínima, 5–9 leve, 10–14 moderada; PHQ-9 15–19 moderadamente grave, 20+ grave; GAD-7 15+ grave. */
export function severityOf(kind: FormKind, score: number): string | null {
  if (kind === 'ANAMNESIS') return null;
  if (score <= 4) return 'Mínima';
  if (score <= 9) return 'Leve';
  if (score <= 14) return 'Moderada';
  if (kind === 'PHQ9' && score <= 19) return 'Moderadamente grave';
  return 'Grave';
}

const MAX_TEXT = 3000;

/** Confere as respostas (obrigatórias, opções válidas, tamanho do texto). Devolve a mensagem de erro ou null. */
export function validateAnswers(def: FormDef, answers: Answers): string | null {
  const known = new Set(def.questions.map((q) => q.id));
  if (Object.keys(answers).some((id) => !known.has(id))) return 'Resposta para uma pergunta que não existe';
  for (const q of def.questions) {
    const answer = answers[q.id];
    const empty = answer === undefined || answer === null || (typeof answer === 'string' && answer.trim() === '');
    if (empty) {
      if (q.required) return `Responda: ${q.text}`;
      continue;
    }
    if (q.type === 'text') {
      if (typeof answer !== 'string') return 'Resposta inválida';
      if (answer.length > MAX_TEXT) return `Resposta muito longa (máximo de ${MAX_TEXT} caracteres)`;
    } else if (typeof answer !== 'number' || !q.options!.some((o) => o.value === answer)) {
      return 'Opção inválida';
    }
  }
  return null;
}

export function scoreAnswers(def: FormDef, answers: Answers): FormResult {
  if (!def.maxScore) return { score: null, maxScore: null, severity: null, risk: false };
  const score = def.questions.filter((q) => q.type === 'scale').reduce((sum, q) => sum + Number(answers[q.id] ?? 0), 0);
  return {
    score,
    maxScore: def.maxScore,
    severity: severityOf(def.kind, score),
    risk: def.kind === 'PHQ9' && Number(answers.q9 ?? 0) > 0,
  };
}

/** Texto do registro no prontuário: resultado (escalas) e cada pergunta com a resposta. */
export function recordText(def: FormDef, answers: Answers, result: FormResult, answeredAt: string): string {
  const lines = [`${def.title}, respondido pelo paciente pelo link em ${answeredAt}.`];
  if (result.score !== null) {
    lines.push('', `Pontuação: ${result.score} de ${result.maxScore} (${result.severity}).`);
    if (result.risk) lines.push('ATENÇÃO: o paciente marcou pensamentos de se ferir ou de que seria melhor estar morto(a) (item 9).');
    lines.push('Instrumento de rastreio: não substitui a avaliação clínica.');
  }
  lines.push('');
  def.questions.forEach((q, i) => {
    const answer = answers[q.id];
    const empty = answer === undefined || (typeof answer === 'string' && !answer.trim());
    if (q.type === 'text') {
      lines.push(`${i + 1}. ${q.text}`, empty ? '(sem resposta)' : String(answer).trim(), '');
    } else {
      const option = q.options!.find((o) => o.value === answer);
      const shown = empty || !option ? '(sem resposta)' : q.type === 'scale' ? `${option.label} (${option.value})` : option.label;
      lines.push(`${i + 1}. ${q.text}: ${shown}`);
    }
  });
  return lines.join('\n').trim();
}
