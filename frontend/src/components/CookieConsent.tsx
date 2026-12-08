import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { getConsent, isAdsLoaded, isTrackedPath, loadAds, setConsent } from '@/lib/adsTracking';

/** Evento para reabrir o aviso (botão "Preferências de cookies" na Política de Privacidade). */
export const OPEN_COOKIE_PREFERENCES = 'senspsi:cookie-preferences';

/**
 * Aviso de cookies das páginas públicas: o Google só carrega depois do "Aceitar".
 * Ao entrar no sistema com o Google já carregado, recarrega a página para ele não ficar ativo lá dentro.
 */
export function CookieConsent() {
  const { pathname } = useLocation();
  const tracked = isTrackedPath(pathname);
  const [open, setOpen] = useState(() => tracked && getConsent() === null);

  useEffect(() => {
    if (tracked) {
      loadAds(pathname);
      if (getConsent() === null) setOpen(true);
    } else if (isAdsLoaded()) {
      window.location.replace(window.location.href);
    }
  }, [pathname, tracked]);

  useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_COOKIE_PREFERENCES, reopen);
    return () => window.removeEventListener(OPEN_COOKIE_PREFERENCES, reopen);
  }, []);

  if (!open || !tracked) return null;

  const choose = (accepted: boolean) => {
    const before = getConsent();
    setConsent(accepted ? 'accepted' : 'rejected');
    setOpen(false);
    if (accepted) loadAds(pathname);
    // Recusou depois de ter aceito: recarrega para tirar o Google desta página.
    else if (before === 'accepted' && isAdsLoaded()) window.location.reload();
  };

  return (
    <div
      role="dialog"
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl rounded-2xl bg-white p-4 shadow-xl ring-1 ring-slate-200 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm text-slate-600">
          Com a sua permissão, usamos cookies do Google para saber quais anúncios trazem novos usuários. Eles funcionam só nas páginas de apresentação e
          cadastro, nunca dentro do sistema nem com dados de pacientes.{' '}
          <Link to="/privacidade" className="font-medium text-brand-700 hover:underline">
            Política de Privacidade
          </Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="sm" onClick={() => choose(false)}>
            Recusar
          </Button>
          <Button size="sm" onClick={() => choose(true)}>
            Aceitar
          </Button>
        </div>
      </div>
    </div>
  );
}
