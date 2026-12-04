/**
 * A biblioteca do WhatsApp (Baileys) só existe como módulo ES; a API é CommonJS.
 * O import dinâmico abaixo é montado em tempo de execução para o TypeScript não trocá-lo por require().
 */
export type Baileys = typeof import('baileys');

const importEsm = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<Baileys>;

let loaded: Promise<Baileys> | undefined;

export function loadBaileys(): Promise<Baileys> {
  loaded ??= importEsm('baileys');
  return loaded;
}
