import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { createBackupCipher } from './backup-format';

const RAILWAY_API = 'https://backboard.railway.com/graphql/v2';
/** Linhas lidas do banco por vez ao gerar o backup. */
const PAGE = 1000;

export interface BackupFile {
  path: string;
  bytes: number;
  rows: number;
  tables: number;
}

type FetchFn = typeof fetch;
type RailwayAuth = 'project' | 'bearer';

export interface RailwayVolume {
  id: string;
  mountPath: string;
  sizeMB: number;
  currentSizeMB: number;
  service: string;
}

/**
 * Backups: cópia completa do banco gerada aqui (baixada pelo painel, com senha) e os backups do próprio
 * Railway (lidos pela API pública do Railway com o token salvo nas configurações).
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  /** Substituível nos testes. */
  fetchFn: FetchFn = fetch;
  /** Tipo de token que funcionou da última vez (o Railway tem token de projeto e token de conta/workspace). */
  private railwayAuth: RailwayAuth | null = null;
  private railwayTokenUsed: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ------------------------------------------------------------ chave do prontuário

  /** Impressão digital da chave (não revela a chave): serve para conferir se uma cópia guardada é a certa. */
  keyFingerprint(): string {
    const hex = createHash('sha256').update(Buffer.from(this.recordsKey(), 'base64')).digest('hex').slice(0, 16).toUpperCase();
    return hex.match(/.{4}/g)!.join('-');
  }

  recordsKey(): string {
    return this.config.get('RECORDS_ENCRYPTION_KEY', { infer: true });
  }

  // ------------------------------------------------------------ backup do banco

  /**
   * Gera o backup completo num arquivo temporário cifrado com a senha. Lê tudo numa só transação
   * somente leitura (REPEATABLE READ): o arquivo é uma foto consistente do banco, mesmo com o sistema em uso.
   * Quem chama apaga o arquivo depois de enviar.
   */
  async createBackupFile(password: string): Promise<BackupFile> {
    const path = join(tmpdir(), `senspsi-backup-${randomBytes(8).toString('hex')}.spbk`);
    const file = createWriteStream(path, { mode: 0o600 });
    try {
      const { header, cipher } = createBackupCipher(password);
      file.write(header);
      const gzip = createGzip({ level: 6 });
      gzip.pipe(cipher).pipe(file, { end: false });
      const stats = await this.writeDump(gzip);
      gzip.end();
      await once(cipher, 'end');
      file.end(cipher.getAuthTag());
      await once(file, 'close');
      const { size } = await stat(path);
      return { path, bytes: size, ...stats };
    } catch (error) {
      file.destroy();
      await unlink(path).catch(() => undefined);
      throw error;
    }
  }

  private async writeDump(out: Writable): Promise<{ rows: number; tables: number }> {
    const write = async (line: string) => {
      if (!out.write(line + '\n')) await once(out, 'drain');
    };
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        const tables = (
          await tx.$queryRaw<{ name: string }[]>`
            SELECT tablename AS name FROM pg_tables
            WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
            ORDER BY tablename`
        ).map((t) => t.name);
        const [migration] = await tx.$queryRaw<{ name: string }[]>`
          SELECT migration_name AS name FROM _prisma_migrations
          WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
          ORDER BY migration_name DESC LIMIT 1`;
        await write(
          JSON.stringify({ format: 'senspsi-backup', version: 1, createdAt: new Date().toISOString(), migration: migration?.name ?? null, tables }),
        );

        let rows = 0;
        for (const table of tables) {
          const quoted = `"${table.replace(/"/g, '""')}"`;
          for (let offset = 0; ; offset += PAGE) {
            // row_to_json mantém os tipos do PostgreSQL (bytea, datas, json); a restauração usa json_populate_recordset.
            const page = await tx.$queryRawUnsafe<{ j: string }[]>(
              `SELECT row_to_json(t)::text AS j FROM ${quoted} t ORDER BY ctid LIMIT ${PAGE} OFFSET ${offset}`,
            );
            for (const { j } of page) await write(`{"t":${JSON.stringify(table)},"r":${j}}`);
            rows += page.length;
            if (page.length < PAGE) break;
          }
        }
        // Marca de fim: a restauração recusa um arquivo sem ela (cortado no meio).
        await write(JSON.stringify({ end: true, rows }));
        return { rows, tables: tables.length };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10_000, timeout: 30 * 60_000 },
    );
  }

  // ------------------------------------------------------------ backups do Railway

  async railwayStatus() {
    const token = this.settings.get('RAILWAY_API_TOKEN', { infer: true });
    if (!token) return { configured: false as const };
    const volume = await this.railwayVolume(token);
    const data = await this.railway<{
      volumeInstanceBackupList: { id: string; name: string | null; createdAt: string; expiresAt: string | null; usedMB: number | null; referencedMB: number | null }[];
      volumeInstanceBackupScheduleList: { id: string; name: string; kind: string; retentionSeconds: number | null }[];
    }>(
      token,
      `query ($id: String!) {
        volumeInstanceBackupList(volumeInstanceId: $id) { id name createdAt expiresAt usedMB referencedMB }
        volumeInstanceBackupScheduleList(volumeInstanceId: $id) { id name kind retentionSeconds }
      }`,
      { id: volume.id },
    );
    const backups = [...data.volumeInstanceBackupList].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { configured: true as const, volume, schedules: data.volumeInstanceBackupScheduleList, backups };
  }

  async railwayCreateBackup(): Promise<void> {
    const token = this.settings.get('RAILWAY_API_TOKEN', { infer: true });
    if (!token) throw new ServiceUnavailableException('Cadastre o token do Railway nas Configurações primeiro');
    const volume = await this.railwayVolume(token);
    await this.railway(token, `mutation ($id: String!) { volumeInstanceBackupCreate(volumeInstanceId: $id) { workflowId } }`, { id: volume.id });
  }

  /** Volume do PostgreSQL neste ambiente do Railway. */
  private async railwayVolume(token: string): Promise<RailwayVolume> {
    let environmentId = this.config.get('RAILWAY_ENVIRONMENT_ID', { infer: true });
    if (!environmentId) {
      const data = await this.railway<{ projectToken: { environmentId: string } }>(token, '{ projectToken { environmentId } }', {}, 'project');
      environmentId = data.projectToken.environmentId;
    }
    const data = await this.railway<{
      environment: { volumeInstances: { edges: { node: { id: string; mountPath: string; sizeMB: number; currentSizeMB: number; service: { name: string } } }[] } };
    }>(
      token,
      `query ($env: String!) {
        environment(id: $env) { volumeInstances { edges { node { id mountPath sizeMB currentSizeMB service { name } } } } }
      }`,
      { env: environmentId },
    );
    const volumes = data.environment.volumeInstances.edges.map(({ node }) => ({ ...node, service: node.service.name }));
    const postgres =
      volumes.find((v) => /postgres/i.test(v.mountPath)) ?? volumes.find((v) => /postgres/i.test(v.service)) ?? (volumes.length === 1 ? volumes[0] : undefined);
    if (!postgres) throw new BadGatewayException('Não achei o volume do banco de dados neste projeto do Railway');
    return postgres;
  }

  /**
   * Chamada à API do Railway. Tenta o tipo de token que funcionou antes; sem histórico, tenta token de
   * projeto (cabeçalho Project-Access-Token) e depois token de conta/workspace (Authorization: Bearer).
   */
  private async railway<T>(token: string, query: string, variables: Record<string, unknown>, only?: RailwayAuth): Promise<T> {
    if (this.railwayTokenUsed !== token) {
      this.railwayAuth = null;
      this.railwayTokenUsed = token;
    }
    const modes: RailwayAuth[] = only ? [only] : this.railwayAuth ? [this.railwayAuth] : ['project', 'bearer'];
    let lastError = 'sem resposta';
    for (const mode of modes) {
      let res: Response;
      try {
        res = await this.fetchFn(RAILWAY_API, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(mode === 'project' ? { 'Project-Access-Token': token } : { Authorization: `Bearer ${token}` }),
          },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        this.logger.warn(`Railway fora do ar: ${(error as Error).message}`);
        throw new BadGatewayException('O Railway não respondeu. Tente de novo em instantes.');
      }
      const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
      if (res.ok && body.data && !body.errors?.length) {
        if (!only) this.railwayAuth = mode;
        return body.data;
      }
      lastError = body.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`;
      const authProblem = res.status === 401 || res.status === 403 || /not authorized|unauthorized|forbidden|invalid token/i.test(lastError);
      if (!authProblem) break;
    }
    this.logger.warn(`Erro na API do Railway: ${lastError}`);
    throw new BadGatewayException(`O Railway recusou o pedido: ${lastError.slice(0, 200)}`);
  }
}
