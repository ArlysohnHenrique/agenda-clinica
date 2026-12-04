import { describe, expect, it } from '@jest/globals';
import { Answers, FORM_DEFS, recordText, scoreAnswers, severityOf, validateAnswers } from './form-defs';

const fill = (n: number, value: number): Answers => Object.fromEntries(Array.from({ length: n }, (_, i) => [`q${i + 1}`, value]));

describe('formulários do paciente', () => {
  it('faixas de gravidade do PHQ-9 e do GAD-7', () => {
    expect(severityOf('PHQ9', 0)).toBe('Mínima');
    expect(severityOf('PHQ9', 4)).toBe('Mínima');
    expect(severityOf('PHQ9', 5)).toBe('Leve');
    expect(severityOf('PHQ9', 10)).toBe('Moderada');
    expect(severityOf('PHQ9', 15)).toBe('Moderadamente grave');
    expect(severityOf('PHQ9', 20)).toBe('Grave');
    expect(severityOf('GAD7', 14)).toBe('Moderada');
    expect(severityOf('GAD7', 15)).toBe('Grave');
    expect(severityOf('ANAMNESIS', 3)).toBeNull();
  });

  it('soma só os itens da escala; item 9 do PHQ-9 marca risco', () => {
    const phq = FORM_DEFS.PHQ9;
    expect(scoreAnswers(phq, { ...fill(9, 1), dificuldade: 3 })).toEqual({ score: 9, maxScore: 27, severity: 'Leve', risk: true });
    expect(scoreAnswers(phq, { ...fill(8, 3), q9: 0 })).toEqual({ score: 24, maxScore: 27, severity: 'Grave', risk: false });
    expect(scoreAnswers(FORM_DEFS.GAD7, fill(7, 3))).toEqual({ score: 21, maxScore: 21, severity: 'Grave', risk: false });
    expect(scoreAnswers(FORM_DEFS.GAD7, fill(7, 3)).risk).toBe(false);
    expect(scoreAnswers(FORM_DEFS.ANAMNESIS, { motivo: 'x' })).toEqual({ score: null, maxScore: null, severity: null, risk: false });
  });

  it('confere obrigatórias, opções e perguntas desconhecidas', () => {
    const phq = FORM_DEFS.PHQ9;
    expect(validateAnswers(phq, fill(9, 0))).toBeNull();
    expect(validateAnswers(phq, fill(8, 0))).toMatch(/^Responda:/);
    expect(validateAnswers(phq, { ...fill(9, 0), q1: 4 })).toBe('Opção inválida');
    expect(validateAnswers(phq, { ...fill(9, 0), q1: '2' })).toBe('Opção inválida');
    expect(validateAnswers(phq, { ...fill(9, 0), extra: 1 })).toBe('Resposta para uma pergunta que não existe');
    const ana = FORM_DEFS.ANAMNESIS;
    expect(validateAnswers(ana, { motivo: '  ' })).toMatch(/^Responda:/);
    expect(validateAnswers(ana, { motivo: 'Ansiedade no trabalho' })).toBeNull();
    expect(validateAnswers(ana, { motivo: 'x', sono: 3 })).toBe('Resposta inválida');
    expect(validateAnswers(ana, { motivo: 'x'.repeat(3001) })).toMatch(/muito longa/);
  });

  it('texto do prontuário traz pontuação, alerta e respostas', () => {
    const phq = FORM_DEFS.PHQ9;
    const answers = { ...fill(9, 2), dificuldade: 1 };
    const text = recordText(phq, answers, scoreAnswers(phq, answers), '04/12/2026 às 10:00');
    expect(text).toContain('Questionário PHQ-9, respondido pelo paciente pelo link em 04/12/2026 às 10:00.');
    expect(text).toContain('Pontuação: 18 de 27 (Moderadamente grave).');
    expect(text).toContain('ATENÇÃO');
    expect(text).toContain('1. Pouco interesse ou pouco prazer em fazer as coisas: Mais da metade dos dias (2)');
    expect(text).toContain('Alguma dificuldade');

    const ana = FORM_DEFS.ANAMNESIS;
    const anaText = recordText(ana, { motivo: '  Insônia  ' }, scoreAnswers(ana, {}), '04/12/2026 às 10:00');
    expect(anaText).not.toContain('Pontuação');
    expect(anaText).toContain('1. O que levou você a procurar atendimento agora?\nInsônia');
    expect(anaText).toContain('(sem resposta)');
  });
});
