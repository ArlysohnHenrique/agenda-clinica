#!/usr/bin/env node
/**
 * Restaura um backup baixado no painel da plataforma (arquivo .spbk).
 *
 * 1. Crie um banco VAZIO e aplique as migrações (na pasta backend):
 *      DATABASE_URL="postgresql://..." npx prisma migrate deploy
 * 2. Restaure (pede a senha do backup e confirma o banco de destino):
 *      DATABASE_URL="postgresql://..." node scripts/restaurar-backup.mjs caminho/senspsi-backup-XXXX.spbk
 *
 * Só para abrir o arquivo e ver o conteúdo (JSON por linha), sem mexer em banco nenhum:
 *      node scripts/restaurar-backup.mjs caminho/arquivo.spbk --extrair saida.jsonl
 *
 * Se a senha estiver errada, ou o arquivo estiver cortado ou alterado, nada é gravado.
 * Os prontuários continuam cifrados com RECORDS_ENCRYPTION_KEY: o sistema restaurado precisa da mesma chave.
 */
import { createDecipheriv, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, stat, unlink } from 'node:fs/promises';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

const HEADER = 33;
const TAG = 16;
const BATCH = 500;

function fail(message) {
  console.error(`\nErro: ${message}`);
  process.exit(1);
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (text) => {
        if (text.startsWith(question)) rl.output.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

/** Linhas do backup, já decifradas e descompactadas. A tag só é conferida no fim (decipher.final). */
async function openBackup(path, password) {
  const { size } = await stat(path);
  if (size < HEADER + TAG) fail('arquivo pequeno demais para ser um backup');
  const fh = await open(path, 'r');
  const head = Buffer.alloc(HEADER);
  const tag = Buffer.alloc(TAG);
  await fh.read(head, 0, HEADER, 0);
  await fh.read(tag, 0, TAG, size - TAG);
  await fh.close();
  if (head.subarray(0, 4).toString() !== 'SPBK') fail('este arquivo não é um backup do SensPsi');
  if (head[4] !== 1) fail(`versão de backup desconhecida (${head[4]})`);
  const key = scryptSync(password.normalize('NFKC'), head.subarray(5, 21), 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const decipher = createDecipheriv('aes-256-gcm', key, head.subarray(21, 33));
  decipher.setAuthTag(tag);
  const gunzip = createGunzip();
  let authError = null;
  decipher.on('error', (e) => (authError = e));
  gunzip.on('error', (e) => (authError ??= e));
  createReadStream(path, { start: HEADER, end: size - TAG - 1 }).pipe(decipher).pipe(gunzip);
  const lines = createInterface({ input: gunzip, crlfDelay: Infinity });
  return {
    lines,
    /** Depois de ler tudo: lança erro se a senha estava errada ou o arquivo foi alterado. */
    check() {
      if (authError) throw new Error('senha errada, ou o arquivo está corrompido/alterado');
    },
  };
}

async function extract(path, password, outPath) {
  const backup = await openBackup(path, password);
  const out = createWriteStream(outPath, { mode: 0o600 });
  try {
    for await (const line of backup.lines) {
      if (!out.write(line + '\n')) await once(out, 'drain');
    }
    backup.check();
  } catch (error) {
    out.destroy();
    await unlink(outPath).catch(() => undefined);
    fail(error.message.includes('senha') ? error.message : 'senha errada, ou o arquivo está corrompido/alterado');
  }
  out.end();
  await once(out, 'close');
  console.log(`Conteúdo extraído em ${outPath}`);
}

async function restore(path, password) {
  if (!process.env.DATABASE_URL) fail('defina DATABASE_URL com o banco de destino (vazio, com as migrações aplicadas)');
  const target = new URL(process.env.DATABASE_URL);
  console.log(`\nBanco de destino: ${target.hostname}:${target.port || 5432}${target.pathname}`);
  const confirm = await ask('Digite RESTAURAR para continuar: ');
  if (confirm.trim() !== 'RESTAURAR') fail('cancelado');

  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  const backup = await openBackup(path, password);
  const iterator = backup.lines[Symbol.asyncIterator]();
  const first = await iterator.next();
  let meta;
  try {
    meta = JSON.parse(first.value ?? '');
  } catch {
    backup.check();
    fail('senha errada, ou o arquivo está corrompido/alterado');
  }
  if (meta?.format !== 'senspsi-backup') fail('cabeçalho do backup inválido');
  console.log(`Backup de ${new Date(meta.createdAt).toLocaleString('pt-BR')} · ${meta.tables.length} tabelas · migração ${meta.migration}`);

  const [{ name: migration } = { name: null }] = await prisma.$queryRawUnsafe(
    `SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1`,
  );
  if (migration !== meta.migration) {
    fail(`o banco de destino está na migração ${migration ?? '(nenhuma)'}, e o backup na ${meta.migration}. Aplique as migrações da mesma versão do sistema.`);
  }
  // Banco novo: sem clínicas nem usuários (as migrações só criam linhas de configuração, como a tabela de preços).
  for (const table of ['Clinic', 'User']) {
    const [{ n }] = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM (SELECT 1 FROM "${table}" LIMIT 1) x`);
    if (n > 0) fail(`o banco de destino não está vazio (tabela ${table} tem dados). Use um banco novo.`);
  }

  const counts = {};
  await prisma.$transaction(
    async (tx) => {
      // Sem checar chaves estrangeiras durante a carga (as tabelas chegam em ordem alfabética).
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
      // Tira as linhas de configuração criadas pelas migrações: o backup traz as de verdade.
      await tx.$executeRawUnsafe(`TRUNCATE ${meta.tables.map((t) => `"${t.replace(/"/g, '""')}"`).join(', ')}`);
      let table = null;
      let batch = [];
      let total = 0;
      let ended = false;
      const flush = async () => {
        if (!batch.length) return;
        const quoted = `"${table.replace(/"/g, '""')}"`;
        await tx.$executeRawUnsafe(`INSERT INTO ${quoted} SELECT * FROM json_populate_recordset(NULL::${quoted}, $1::json)`, `[${batch.join(',')}]`);
        counts[table] = (counts[table] ?? 0) + batch.length;
        total += batch.length;
        batch = [];
        process.stdout.write(`\r${total} registros...`);
      };
      for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
        const line = next.value;
        if (!line) continue;
        const row = JSON.parse(line);
        if (row.end) {
          ended = true;
          if (row.rows !== total + batch.length) throw new Error('quantidade de registros não confere');
          break;
        }
        if (row.t !== table) {
          await flush();
          table = row.t;
        }
        batch.push(JSON.stringify(row.r));
        if (batch.length >= BATCH) await flush();
      }
      await flush();
      backup.check();
      if (!ended) throw new Error('o arquivo terminou antes da hora (cortado)');

      // Contadores automáticos (se houver) continuam do maior valor restaurado.
      const serials = await tx.$queryRawUnsafe(`
        SELECT c.table_name AS t, c.column_name AS c, pg_get_serial_sequence(format('%I', c.table_name), c.column_name) AS s
        FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.column_default LIKE 'nextval(%'`);
      for (const { t, c, s } of serials) {
        if (!s) continue;
        await tx.$executeRawUnsafe(`SELECT setval('${s}', COALESCE((SELECT max("${c}") FROM "${t}"), 0) + 1, false)`);
      }
    },
    { timeout: 6 * 60 * 60_000, maxWait: 60_000 },
  );
  await prisma.$disconnect();
  console.log('\n\nRestauração concluída:');
  for (const [t, n] of Object.entries(counts)) console.log(`  ${t}: ${n}`);
}

const [, , file, flag, outPath] = process.argv;
if (!file || (flag && (flag !== '--extrair' || !outPath))) {
  console.log('Uso:\n  node scripts/restaurar-backup.mjs arquivo.spbk\n  node scripts/restaurar-backup.mjs arquivo.spbk --extrair saida.jsonl');
  process.exit(1);
}
const password = process.env.BACKUP_PASSWORD ?? (await ask('Senha do backup: ', { hidden: true }));
try {
  if (flag) await extract(file, password, outPath);
  else await restore(file, password);
} catch (error) {
  // Erro de descompactação ou de autenticação da cifra: senha errada ou arquivo alterado.
  const crypto = /^Z_|ERR_CRYPTO/.test(error.code ?? '') || /authenticate|header check|invalid|unexpected end/i.test(error.message);
  fail(crypto ? 'senha errada, ou o arquivo está corrompido/alterado. Nada foi gravado.' : error.message);
}
