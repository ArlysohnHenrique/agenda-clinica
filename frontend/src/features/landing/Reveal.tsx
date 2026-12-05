import { clsx } from 'clsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Bloco que aparece suavemente quando entra na tela (sem efeito para quem pediu menos movimento no sistema). */
export function Reveal({ delay = 0, className, children }: { delay?: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Já está na tela ao abrir (topo da página): aparece logo, sem esperar o observador.
    const inView = () => {
      const rect = el.getBoundingClientRect();
      return rect.top < window.innerHeight * 0.92 && rect.bottom > 0;
    };
    if (inView() || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const done = () => {
      setShown(true);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && done(), { threshold: 0.12 });
    // Reserva: se o navegador atrasar o observador, a rolagem também revela o bloco.
    const onScroll = () => inView() && done();
    observer.observe(el);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div ref={ref} className={clsx('reveal', shown && 'in', className)} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}
