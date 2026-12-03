/** Valor por extenso em português (usado no recibo). Ex.: 15050 → "cento e cinquenta reais e cinquenta centavos". */

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

/** 0 a 999 */
function hundreds(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest < 20) {
    if (rest) parts.push(UNITS[rest]);
  } else {
    const t = Math.floor(rest / 10);
    const u = rest % 10;
    parts.push(u ? `${TENS[t]} e ${UNITS[u]}` : TENS[t]);
  }
  return parts.join(' e ');
}

/** Inteiro de 0 a 999.999.999 por extenso. */
export function integerInWords(n: number): string {
  if (n === 0) return 'zero';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const groups: { value: number; words: string }[] = [];
  if (millions) groups.push({ value: millions, words: millions === 1 ? 'um milhão' : `${hundreds(millions)} milhões` });
  if (thousands) groups.push({ value: thousands, words: thousands === 1 ? 'mil' : `${hundreds(thousands)} mil` });
  if (rest) groups.push({ value: rest, words: hundreds(rest) });
  // Usa "e" antes de um grupo menor que 100 ou de centena exata: "mil e cem", "dois mil e cinco".
  return groups
    .map((g, i) => (i === 0 ? g.words : `${g.value < 100 || g.value % 100 === 0 ? ' e ' : ' '}${g.words}`))
    .join('');
}

export function amountInWords(cents: number): string {
  const reais = Math.floor(cents / 100);
  const centavos = cents % 100;
  const parts: string[] = [];
  if (reais) {
    const words = integerInWords(reais);
    const ofReais = reais % 1_000_000 === 0 ? ' de' : '';
    parts.push(`${words}${ofReais} ${reais === 1 ? 'real' : 'reais'}`);
  }
  if (centavos) parts.push(`${integerInWords(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}`);
  return parts.length ? parts.join(' e ') : 'zero real';
}
