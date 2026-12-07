import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { platformKeys, type PlatformStatus } from './types';

/** Antes do painel: ativar a verificação em duas etapas (primeiro acesso) ou digitar o código do app. */
export function PlatformAccess({ status }: { status: PlatformStatus }) {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-6 py-12">
      <Card className="w-full max-w-md p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-600 text-white">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Painel da plataforma</h1>
            <p className="text-sm text-slate-500">{status.email}</p>
          </div>
        </div>
        {status.totpEnabled ? <UnlockForm /> : <SetupTotp />}
        <p className="mt-6 text-center text-sm">
          <Link to="/" className="text-slate-500 hover:underline">
            Voltar ao sistema
          </Link>
        </p>
      </Card>
    </div>
  );
}

function useCodeMutation(path: string, success: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api.post<PlatformStatus>(path, { code }),
    onSuccess: (status) => {
      queryClient.setQueryData(platformKeys.status, status);
      toast.success(success);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível conferir o código'),
  });
}

function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Input
      label="Código de 6 números"
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="text-center text-lg tracking-[0.4em]"
    />
  );
}

function UnlockForm() {
  const [code, setCode] = useState('');
  const mutation = useCodeMutation('/platform/unlock', 'Painel liberado por 30 minutos');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) mutation.mutate(code, { onError: () => setCode('') });
  };
  return (
    <form onSubmit={submit} className="mt-8 space-y-4">
      <p className="flex items-start gap-2 text-sm text-slate-600">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-brand-600" />
        Abra o app autenticador no celular e digite o código de "SensPsi" (ou "Agenda Clínica", se você configurou antes da mudança de nome).
      </p>
      <CodeField value={code} onChange={setCode} />
      <Button type="submit" className="w-full" loading={mutation.isPending} disabled={code.length !== 6}>
        Entrar no painel
      </Button>
    </form>
  );
}

function SetupTotp() {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const start = useMutation({
    mutationFn: () => api.post<{ secret: string; uri: string }>('/platform/totp/setup'),
    onSuccess: setSetup,
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível gerar o QR code'),
  });
  const enable = useCodeMutation('/platform/totp/enable', 'Verificação em duas etapas ativada');

  useEffect(() => {
    if (setup) void QRCode.toDataURL(setup.uri, { margin: 1, width: 220 }).then(setQr);
  }, [setup]);

  if (!setup) {
    return (
      <div className="mt-8 space-y-4 text-sm text-slate-600">
        <p className="flex items-start gap-2">
          <Smartphone className="mt-0.5 size-4 shrink-0 text-brand-600" />
          No primeiro acesso, ative a verificação em duas etapas. Você vai precisar de um app autenticador no celular (Google
          Authenticator, Microsoft Authenticator ou Authy).
        </p>
        <Button className="w-full" loading={start.isPending} onClick={() => start.mutate()}>
          Gerar QR code
        </Button>
      </div>
    );
  }

  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) enable.mutate(code, { onError: () => setCode('') });
      }}
    >
      <p className="text-sm text-slate-600">1. No app autenticador, toque em "+" e leia o QR code:</p>
      <div className="grid place-items-center">{qr ? <img src={qr} alt="QR code da verificação em duas etapas" className="size-[220px]" /> : null}</div>
      <p className="text-xs text-slate-500">
        Sem câmera? Digite esta chave no app: <code className="break-all font-mono text-slate-700">{setup.secret}</code>
      </p>
      <p className="text-sm text-slate-600">2. Digite o código que aparecer no app:</p>
      <CodeField value={code} onChange={setCode} />
      <Button type="submit" className="w-full" loading={enable.isPending} disabled={code.length !== 6}>
        Ativar e entrar
      </Button>
    </form>
  );
}
