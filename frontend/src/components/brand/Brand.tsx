import { clsx } from 'clsx';

/** Ícone do SensPsi (quadrado verde-petróleo com o monograma). */
export function BrandIcon({ className }: { className?: string }) {
  return <img src="/brand/senspsi-icon-192.png" alt="" aria-hidden="true" className={clsx('shrink-0 rounded-[24%]', className)} />;
}

/** Nome escrito com as cores do logo: "Sens" em verde-petróleo e "Psi" em grafite (ou tudo claro sobre fundo escuro). */
export function BrandName({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={clsx('font-extrabold tracking-tight', className)}>
      <span className={light ? 'text-white' : 'text-[#124d55]'}>Sens</span>
      <span className={light ? 'text-[#a9d3c9]' : 'text-[#23262b]'}>Psi</span>
    </span>
  );
}
