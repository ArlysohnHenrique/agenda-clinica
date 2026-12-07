import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Cloud, Copy, DatabaseBackup, Download, Eye, EyeOff, KeyRound, RefreshCw, Server, Upload } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Badge, Card } from '@/components/ui/misc';
import { api, ApiError } from '@/lib/api';
import { Loading } from './OverviewTab';
import { AUDIT_ACTION_LABEL, formatDateTime, platformKeys, type BackupsOverview, type DriveFile, type DriveStatus, type RailwayBackups } from './types';

const DAY_MS = 86_400_000;
/** Depois deste prazo sem backup baixado, o painel avisa. */
const STALE_DAYS = 7;
/** Tempo que a chave fica na tela. */
const KEY_VISIBLE_SECONDS = 60;

const SCHEDULE_LABEL: Record<string, string> = { DAILY: 'Diário', WEEKLY: 'Semanal', MONTHLY: 'Mensal' };

function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Algo deu errado. Tente novamente.');
const onlyDigits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

export function BackupsTab() {
  const { data, isLoading } = useQuery({ queryKey: platformKeys.backups, queryFn: () => api.get<BackupsOverview>('/platform/backups') });
  if (isLoading || !data) return <Loading />;
  return (
    <div className="space-y-6">
      <DriveCard />
      <DatabaseBackupCard overview={data} />
      <RailwayCard />
      <EncryptionKeyCard overview={data} />
      <HistoryCard overview={data} />
    </div>
  );
}

// ------------------------------------------------------------------ Google Drive (diário)

/** Depois disso sem um backup diário com sucesso, o painel avisa. */
const DRIVE_STALE_MS = 26 * 60 * 60_000;

function DriveCard() {
  const queryClient = useQueryClient();
  const [showFiles, setShowFiles] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: platformKeys.drive, queryFn: () => api.get<DriveStatus>('/platform/drive') });
  const files = useQuery({
    queryKey: platformKeys.driveFiles,
    queryFn: () => api.get<DriveFile[]>('/platform/drive/files'),
    enabled: showFiles && !!data?.connected,
    retry: false,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['platform', 'backups'] });

  const run = useMutation({
    mutationFn: () => api.post<{ fileName: string; bytes: number }>('/platform/drive/run'),
    onSuccess: (r) => {
      toast.success(`Backup enviado ao Google Drive: ${r.fileName}`);
      refresh();
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      refresh();
    },
  });
  const disconnect = useMutation({
    mutationFn: () => api.delete('/platform/drive'),
    onSuccess: () => {
      setConfirmDisconnect(false);
      toast.success('Google Drive desconectado. Os arquivos que já estão lá continuam no Drive.');
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (isLoading || !data) return null;
  const lastOk = data.lastSuccessAt ? new Date(data.lastSuccessAt).getTime() : 0;
  const healthy = data.connected && !data.lastError && Date.now() - lastOk < DRIVE_STALE_MS;

  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700">
          <Cloud className="size-5" />
        </span>
        <div>
          <h3 className="font-semibold text-slate-900">Backup diário no Google Drive</h3>
          <p className="mt-1 text-sm text-slate-600">
            Todo dia às 4h o sistema gera o backup completo, protegido por senha, e envia para a pasta "{data.folderName}" de uma conta Google. Ficam os{' '}
            {data.keep} mais recentes; os mais antigos vão para a lixeira do Drive.
          </p>
        </div>
      </div>

      {!data.configured ? (
        <div className="mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>Preencha o Client ID e o Client Secret do Google em Configurações → Google (os mesmos do Meet).</span>
        </div>
      ) : !data.connected ? (
        <DrivePasswordForm mode="connect" />
      ) : (
        <div className="mt-4 space-y-4">
          <div
            className={
              data.lastError
                ? 'flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700'
                : healthy
                  ? 'flex gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800'
                  : 'flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800'
            }
          >
            {healthy ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
            <span>
              {data.running
                ? 'Enviando um backup agora...'
                : data.lastError
                  ? `A última tentativa (${formatDateTime(data.lastRunAt)}) falhou: ${data.lastError}`
                  : data.lastSuccessAt
                    ? `Último backup enviado em ${formatDateTime(data.lastSuccessAt)}${data.lastFileName ? ` · ${data.lastFileName}` : ''}${data.lastBytes ? ` · ${(data.lastBytes / 1024 / 1024).toFixed(2)} MB` : ''}.`
                    : 'Conectado. O primeiro backup automático sai na próxima madrugada, às 4h. Para testar já, clique em "Fazer backup agora".'}
              {data.lastError && data.lastSuccessAt && ` Último com sucesso: ${formatDateTime(data.lastSuccessAt)}.`}
            </span>
          </div>

          <dl className="space-y-1 text-sm">
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">Conta Google:</dt>
              <dd className="text-slate-800">{data.email ?? '—'}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-slate-500">Conectada em:</dt>
              <dd className="text-slate-800">
                {formatDateTime(data.connectedAt)}
                {data.connectedBy && ` por ${data.connectedBy}`}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={run.isPending} disabled={data.running} onClick={() => run.mutate()}>
              <Upload className="size-4" /> Fazer backup agora
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setShowFiles((v) => !v)}>
              {showFiles ? 'Esconder arquivos' : 'Ver arquivos no Drive'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setChangingPassword((v) => !v)}>
              <KeyRound className="size-4" /> Trocar senha
            </Button>
            {confirmDisconnect ? (
              <>
                <Button size="sm" variant="danger" loading={disconnect.isPending} onClick={() => disconnect.mutate()}>
                  Sim, desconectar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDisconnect(false)}>
                  Cancelar
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDisconnect(true)}>
                Desconectar
              </Button>
            )}
          </div>

          {changingPassword && <DrivePasswordForm mode="change" onDone={() => setChangingPassword(false)} />}

          {showFiles &&
            (files.isLoading ? (
              <p className="text-sm text-slate-500">Consultando o Google Drive...</p>
            ) : files.error ? (
              <p className="text-sm text-rose-700">{errorMessage(files.error)}</p>
            ) : !files.data?.length ? (
              <p className="text-sm text-slate-500">Nenhum arquivo na pasta ainda.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200 text-sm">
                {files.data.map((f) => (
                  <li key={f.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
                    <span className="font-mono text-xs text-slate-800">{f.name}</span>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(f.createdTime)}
                      {f.size != null && ` · ${(f.size / 1024 / 1024).toFixed(2)} MB`}
                    </span>
                  </li>
                ))}
              </ul>
            ))}
          <p className="text-xs text-slate-500">
            Para restaurar, baixe o arquivo do Drive e siga "Como restaurar um backup?" abaixo, com a senha dos backups automáticos. Se algum backup
            diário falhar, os administradores recebem um e-mail.
          </p>
        </div>
      )}
    </Card>
  );
}

/** Senha dos backups automáticos: ao conectar (leva ao login do Google) ou ao trocar. */
function DrivePasswordForm({ mode, onDone }: { mode: 'connect' | 'change'; onDone?: () => void }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const ready = password.length >= 12 && confirm === password && code.length === 6;

  const submit = useMutation({
    mutationFn: async () => {
      if (mode === 'connect') {
        const { url } = await api.post<{ url: string }>('/platform/drive/connect', { password, code });
        window.location.assign(url);
      } else {
        await api.put('/platform/drive/password', { password, code });
      }
    },
    onSuccess: () => {
      if (mode === 'change') {
        toast.success('Senha trocada. Os próximos backups usam a senha nova; os antigos continuam com a anterior.');
        void queryClient.invalidateQueries({ queryKey: ['platform', 'backups'] });
        onDone?.();
      }
    },
    onError: (e) => {
      setCode('');
      toast.error(errorMessage(e));
    },
  });

  return (
    <form
      className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) submit.mutate();
      }}
    >
      {mode === 'connect' && (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>No Google Cloud (mesmo projeto do Meet), ative a "Google Drive API" em APIs e serviços → Biblioteca.</li>
          <li>Escolha a senha dos backups automáticos e guarde num gerenciador de senhas: sem ela, os arquivos do Drive não abrem.</li>
          <li>Clique em Conectar e entre na conta Google que vai guardar os backups.</li>
        </ol>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Input
          label={mode === 'connect' ? 'Senha dos backups automáticos' : 'Nova senha dos backups'}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={password && password.length < 12 ? 'Use pelo menos 12 caracteres' : undefined}
        />
        <Input
          label="Repita a senha"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={confirm && confirm !== password ? 'As senhas não são iguais' : undefined}
        />
        <Input
          label="Código do autenticador"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(onlyDigits(e.target.value))}
        />
      </div>
      <Button type="submit" size="sm" disabled={!ready} loading={submit.isPending}>
        {mode === 'connect' ? (
          <>
            <Cloud className="size-4" /> Conectar Google Drive
          </>
        ) : (
          'Salvar senha nova'
        )}
      </Button>
    </form>
  );
}

// ------------------------------------------------------------------ backup completo

function DatabaseBackupCard({ overview }: { overview: BackupsOverview }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const last = overview.lastDownload;
  const ageDays = last ? Math.floor((Date.now() - new Date(last.createdAt).getTime()) / DAY_MS) : null;
  const stale = ageDays === null || ageDays >= STALE_DAYS;

  const passwordError = password && password.length < 12 ? 'Use pelo menos 12 caracteres' : undefined;
  const confirmError = confirm && confirm !== password ? 'As senhas não são iguais' : undefined;
  const ready = password.length >= 12 && confirm === password && code.length === 6;

  const backup = useMutation({
    mutationFn: () => api.download('/platform/backups/download', { password, code }),
    onSuccess: ({ blob, filename }) => {
      saveFile(blob, filename ?? 'senspsi-backup.spbk');
      setPassword('');
      setConfirm('');
      setCode('');
      toast.success('Backup baixado. Guarde o arquivo e a senha em lugares diferentes.');
      void queryClient.invalidateQueries({ queryKey: platformKeys.backups });
    },
    onError: (e) => {
      setCode('');
      toast.error(errorMessage(e));
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) backup.mutate();
  };

  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
          <DatabaseBackup className="size-5" />
        </span>
        <div>
          <h3 className="font-semibold text-slate-900">Backup completo do banco</h3>
          <p className="mt-1 text-sm text-slate-600">
            Uma cópia de todos os dados (clínicas, pacientes, agenda, financeiro, prontuários) baixada para o seu computador, protegida por uma
            senha que você escolhe agora.
          </p>
        </div>
      </div>

      <div className={stale ? 'mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800' : 'mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800'}>
        {stale && <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
        <span>
          {last
            ? `Último backup baixado ${ageDays === 0 ? 'hoje' : ageDays === 1 ? 'ontem' : `há ${ageDays} dias`} (${formatDateTime(last.createdAt)}) por ${last.email}${last.detail ? ` · ${last.detail}` : ''}.`
            : 'Nenhum backup foi baixado pelo painel ainda.'}
          {stale && ` Recomendado: baixar pelo menos uma vez a cada ${STALE_DAYS} dias.`}
        </span>
      </div>

      <form onSubmit={submit} className="mt-4 grid gap-4 md:grid-cols-3" autoComplete="off">
        <Input
          label="Senha do backup"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={passwordError}
          hint="Pelo menos 12 caracteres."
        />
        <Input label="Repita a senha" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={confirmError} />
        <Input
          label="Código do autenticador"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(onlyDigits(e.target.value))}
          hint="Um código novo (não o usado para entrar)."
        />
        <div className="flex flex-wrap items-center gap-3 md:col-span-3">
          <Button type="submit" disabled={!ready} loading={backup.isPending}>
            <Download className="size-4" /> Gerar e baixar backup
          </Button>
          <button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setShowHelp((v) => !v)}>
            {showHelp ? 'Esconder' : 'Como restaurar um backup?'}
          </button>
        </div>
      </form>

      <p className="mt-3 text-xs text-slate-500">
        Guarde a senha num gerenciador de senhas, separada do arquivo. Sem ela o backup não abre, nem por nós. Os administradores recebem um
        e-mail de aviso a cada backup baixado.
      </p>

      {showHelp && (
        <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">Restaurar (na pasta backend do projeto, com um banco PostgreSQL novo e vazio):</p>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              Aplique as migrações no banco novo: <Code>DATABASE_URL="postgresql://..." npx prisma migrate deploy</Code>
            </li>
            <li>
              Restaure: <Code>DATABASE_URL="postgresql://..." node scripts/restaurar-backup.mjs senspsi-backup-XXXX.spbk</Code>. Ele pede a senha e
              confirma o banco de destino.
            </li>
            <li>O sistema restaurado precisa da mesma chave de criptografia dos prontuários (abaixo), senão os prontuários não abrem.</li>
          </ol>
          <p className="text-xs text-slate-500">
            Só para ver o conteúdo, sem mexer em banco: <Code>node scripts/restaurar-backup.mjs arquivo.spbk --extrair saida.jsonl</Code>
          </p>
        </div>
      )}
    </Card>
  );
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-slate-800 ring-1 ring-slate-200">{children}</code>;
}

// ------------------------------------------------------------------ Railway

function RailwayCard() {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: platformKeys.railwayBackups,
    queryFn: () => api.get<RailwayBackups>('/platform/backups/railway'),
    retry: false,
  });
  const create = useMutation({
    mutationFn: () => api.post('/platform/backups/railway'),
    onSuccess: () => {
      setConfirming(false);
      toast.success('Backup pedido ao Railway. Ele aparece na lista em alguns minutos.');
      void queryClient.invalidateQueries({ queryKey: ['platform', 'backups'] });
    },
    onError: (e) => {
      setConfirming(false);
      toast.error(errorMessage(e));
    },
  });

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
            <Server className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold text-slate-900">Backups do Railway</h3>
            <p className="mt-1 text-sm text-slate-600">Cópias automáticas que o próprio Railway faz do volume do banco de dados.</p>
          </div>
        </div>
        {data?.configured && (
          <Button variant="ghost" size="sm" loading={isFetching} onClick={() => void refetch()}>
            <RefreshCw className="size-4" /> Atualizar
          </Button>
        )}
      </div>

      {isLoading ? (
        <p className="mt-4 text-sm text-slate-500">Consultando o Railway...</p>
      ) : error ? (
        <div className="mt-4 flex gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage(error)}</span>
        </div>
      ) : !data?.configured ? (
        <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
          <p className="font-medium text-slate-900">Para ver os backups do Railway aqui:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>No Railway, abra o projeto → Settings → Tokens.</li>
            <li>Crie um token para o ambiente production e copie.</li>
            <li>
              Aqui no painel, em Configurações → Sistema, cole no campo <strong>Token do Railway (backups)</strong> e salve.
            </li>
          </ol>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span>
              Volume <strong className="text-slate-800">{data.volume.service}</strong> · {Math.round(data.volume.currentSizeMB)} MB usados de{' '}
              {data.volume.sizeMB.toLocaleString('pt-BR')} MB
            </span>
            {data.schedules.map((s) => (
              <Badge key={s.id} className="bg-emerald-50 text-emerald-700">
                {SCHEDULE_LABEL[s.kind] ?? s.kind}
                {s.retentionSeconds ? ` · guarda ${Math.round(s.retentionSeconds / 86_400)} dias` : ''}
              </Badge>
            ))}
          </div>
          {data.schedules.length === 0 && (
            <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>Nenhum backup automático ligado. No Railway: serviço do Postgres → Backups → ligue o diário (e, se quiser, o semanal).</span>
            </div>
          )}

          {data.backups.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum backup no Railway ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Criado em</th>
                    <th className="py-2 pr-4 font-medium">Nome</th>
                    <th className="py-2 pr-4 font-medium">Tamanho</th>
                    <th className="py-2 font-medium">Apagado em</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.backups.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 pr-4 text-slate-800">{formatDateTime(b.createdAt)}</td>
                      <td className="py-2 pr-4 text-slate-600">{b.name ?? '—'}</td>
                      <td className="py-2 pr-4 text-slate-600">{b.referencedMB != null ? `${b.referencedMB} MB` : '—'}</td>
                      <td className="py-2 text-slate-600">{b.expiresAt ? formatDateTime(b.expiresAt) : 'Não expira'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {confirming ? (
              <>
                <span className="text-sm text-slate-700">Criar um backup manual agora no Railway?</span>
                <Button size="sm" loading={create.isPending} onClick={() => create.mutate()}>
                  Sim, criar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                  Cancelar
                </Button>
              </>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
                <DatabaseBackup className="size-4" /> Fazer backup no Railway agora
              </Button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Os backups do Railway ficam no mesmo provedor do sistema e só podem ser restaurados por lá. Por isso vale manter também o backup baixado
            acima.
          </p>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ chave do prontuário

function EncryptionKeyCard({ overview }: { overview: BackupsOverview }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [revealed, setRevealed] = useState<{ key: string; fingerprint: string } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!revealed) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setRevealed(null);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [revealed]);

  const reveal = useMutation({
    mutationFn: () => api.post<{ key: string; fingerprint: string }>('/platform/encryption-key/reveal', { code }),
    onSuccess: (data) => {
      setRevealed(data);
      setSecondsLeft(KEY_VISIBLE_SECONDS);
      setCode('');
      void queryClient.invalidateQueries({ queryKey: platformKeys.backups });
    },
    onError: (e) => {
      setCode('');
      toast.error(errorMessage(e));
    },
  });

  const copy = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed.key);
      toast.success('Chave copiada. Cole no gerenciador de senhas e limpe a área de transferência.');
    } catch {
      toast.error('Não foi possível copiar. Selecione a chave e copie manualmente.');
    }
  };

  const downloadKey = () => {
    if (!revealed) return;
    const now = new Date();
    const text = [
      'SensPsi · Chave de criptografia dos prontuários (RECORDS_ENCRYPTION_KEY)',
      '',
      revealed.key,
      '',
      `Impressão digital: ${revealed.fingerprint}`,
      `Exportada em: ${now.toLocaleString('pt-BR')}`,
      '',
      'Guarde este arquivo em local seguro e separado dos backups (ex.: gerenciador de senhas, pendrive guardado).',
      'Sem esta chave, os prontuários de um backup restaurado não podem ser lidos.',
      'Para usar: variável RECORDS_ENCRYPTION_KEY do servidor, com exatamente este valor.',
      '',
    ].join('\n');
    saveFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), `senspsi-chave-prontuario-${now.toISOString().slice(0, 10)}.txt`);
  };

  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700">
          <KeyRound className="size-5" />
        </span>
        <div>
          <h3 className="font-semibold text-slate-900">Chave de criptografia dos prontuários</h3>
          <p className="mt-1 text-sm text-slate-600">
            Os prontuários ficam cifrados no banco com esta chave. Se ela se perder, nem um backup consegue recuperar os prontuários. Guarde uma cópia
            fora do Railway.
          </p>
        </div>
      </div>

      <dl className="mt-4 space-y-1.5 text-sm">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-slate-500">Impressão digital:</dt>
          <dd className="font-mono font-medium text-slate-800">{overview.keyFingerprint}</dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-slate-500">Última exibição:</dt>
          <dd className="text-slate-800">{overview.lastKeyView ? `${formatDateTime(overview.lastKeyView.createdAt)} por ${overview.lastKeyView.email}` : 'nunca'}</dd>
        </div>
      </dl>
      <p className="mt-1 text-xs text-slate-500">A impressão digital não revela a chave: serve para conferir se a cópia guardada é a mesma em uso.</p>

      {revealed ? (
        <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <p className="text-sm font-medium text-rose-800">Não compartilhe nem tire print. Some da tela em {secondsLeft} s.</p>
          <p className="break-all rounded-lg bg-white p-3 font-mono text-sm text-slate-900 ring-1 ring-rose-200">{revealed.key}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void copy()}>
              <Copy className="size-4" /> Copiar
            </Button>
            <Button size="sm" variant="secondary" onClick={downloadKey}>
              <Download className="size-4" /> Baixar em arquivo
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRevealed(null)}>
              <EyeOff className="size-4" /> Esconder
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="mt-4 flex flex-wrap items-end gap-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) reveal.mutate();
          }}
        >
          <Input
            label="Código do autenticador"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(onlyDigits(e.target.value))}
            containerClassName="w-48"
          />
          <Button type="submit" variant="danger" disabled={code.length !== 6} loading={reveal.isPending}>
            <Eye className="size-4" /> Mostrar chave
          </Button>
        </form>
      )}
      <p className="mt-3 text-xs text-slate-500">Cada exibição fica na trilha do painel e todos os administradores recebem um e-mail de aviso.</p>
    </Card>
  );
}

// ------------------------------------------------------------------ histórico

function HistoryCard({ overview }: { overview: BackupsOverview }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold text-slate-900">Histórico</h3>
      {overview.history.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nada por aqui ainda.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {overview.history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
              <span className="text-slate-800">
                {AUDIT_ACTION_LABEL[h.action] ?? h.action}
                {h.detail && <span className="text-slate-500"> · {h.detail}</span>}
              </span>
              <span className="text-xs text-slate-500">
                {formatDateTime(h.createdAt)} · {h.email}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
