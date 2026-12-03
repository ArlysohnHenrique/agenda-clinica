import { describe, expect, it } from 'vitest';
import { amountInWords } from './extenso';

describe('valor por extenso (recibo)', () => {
  it.each([
    [100, 'um real'],
    [15000, 'cento e cinquenta reais'],
    [15050, 'cento e cinquenta reais e cinquenta centavos'],
    [101, 'um real e um centavo'],
    [110000, 'mil e cem reais'],
    [234500, 'dois mil trezentos e quarenta e cinco reais'],
    [100000000, 'um milhão de reais'],
    [120000000, 'um milhão e duzentos mil reais'],
    [99, 'noventa e nove centavos'],
  ])('%i centavos → %s', (cents, words) => {
    expect(amountInWords(cents)).toBe(words);
  });
});
