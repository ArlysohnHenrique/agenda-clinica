import type { AuthenticationCreds, AuthenticationState, SignalDataTypeMap } from 'baileys';
import { decryptText, encryptText } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { Baileys } from './baileys.loader';

/**
 * Sessão do WhatsApp guardada no banco (criptografada), no lugar das pastas de arquivos da biblioteca:
 * a hospedagem apaga o disco a cada publicação e a conexão precisa continuar valendo.
 */
export async function useDbAuthState(
  prisma: PrismaService,
  key: Buffer,
  baileys: Baileys,
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  const { BufferJSON, initAuthCreds, proto } = baileys;
  const encode = (value: unknown) => encryptText(JSON.stringify(value, BufferJSON.replacer), key);
  const decode = (valueEnc: string): unknown => JSON.parse(decryptText(valueEnc, key), BufferJSON.reviver);

  // Gravações da mesma chave em fila: a biblioteca pode salvar a mesma chave duas vezes seguidas.
  const queues = new Map<string, Promise<unknown>>();
  const serialize = <T>(id: string, work: () => Promise<T>): Promise<T> => {
    const next = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(work);
    queues.set(id, next);
    void next.finally(() => queues.get(id) === next && queues.delete(id)).catch(() => undefined);
    return next;
  };
  const write = (id: string, value: unknown) =>
    serialize(id, () => prisma.whatsAppAuth.upsert({ where: { key: id }, create: { key: id, valueEnc: encode(value) }, update: { valueEnc: encode(value) } }));
  const remove = (id: string) => serialize(id, () => prisma.whatsAppAuth.deleteMany({ where: { key: id } }));

  const stored = await prisma.whatsAppAuth.findUnique({ where: { key: 'creds' } });
  const creds = (stored ? decode(stored.valueEnc) : initAuthCreds()) as AuthenticationCreds;

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const rows = await prisma.whatsAppAuth.findMany({ where: { key: { in: ids.map((id) => `${type}-${id}`) } } });
          const byKey = new Map(rows.map((r) => [r.key, r.valueEnc]));
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            const enc = byKey.get(`${type}-${id}`);
            if (!enc) continue;
            let value = decode(enc);
            if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value as object);
            data[id] = value as SignalDataTypeMap[T];
          }
          return data;
        },
        set: async (data) => {
          const tasks: Promise<unknown>[] = [];
          for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
            const entries = data[category] ?? {};
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              tasks.push(value ? write(`${category}-${id}`, value) : remove(`${category}-${id}`));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await write('creds', creds);
    },
  };
}

/** Apaga a sessão (ao desconectar): o próximo "Conectar" pede um QR Code novo. */
export async function clearDbAuthState(prisma: PrismaService): Promise<void> {
  await prisma.whatsAppAuth.deleteMany({});
}
