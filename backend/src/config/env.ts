import { z } from 'zod';

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'precisa ser uma chave de 32 bytes em base64');

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

/**
 * Valida as variáveis de ambiente na inicialização.
 * Se algo estiver faltando ou inseguro, a API nem sobe.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  FRONTEND_URL: z.string().url(),
  // Endereço público da API (usado para montar o link do calendário)
  PUBLIC_API_URL: z.string().url().default('http://localhost:3000/api'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET precisa ter pelo menos 32 caracteres'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET precisa ter pelo menos 32 caracteres'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),

  // Prontuário: chave AES-256 (32 bytes em base64). Guarde com cuidado: sem ela, os registros não podem ser lidos.
  RECORDS_ENCRYPTION_KEY: base64Key32,

  // Lembretes por WhatsApp (API oficial da Meta). "none" desliga o envio automático.
  WHATSAPP_PROVIDER: z.enum(['none', 'meta', 'baileys']).default('none'),
  WHATSAPP_API_VERSION: optionalString,
  WHATSAPP_PHONE_NUMBER_ID: optionalString,
  WHATSAPP_ACCESS_TOKEN: optionalString,
  WHATSAPP_TEMPLATE_NAME: optionalString,
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('pt_BR'),
  REMINDER_HOURS_BEFORE: z.coerce.number().int().min(1).max(72).default(24),

  // Google (sala do Meet por atendimento). Sem CLIENT_ID e CLIENT_SECRET, o recurso fica desligado.
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  // Endereço de retorno do login Google. Padrão: PUBLIC_API_URL + /google/callback
  GOOGLE_REDIRECT_URI: optionalString,

  // Mercado Pago: aplicação do sistema para o botão "Conectar com Mercado Pago" (OAuth).
  // Sem CLIENT_ID e CLIENT_SECRET, a clínica só conecta colando o Access Token.
  MERCADOPAGO_CLIENT_ID: optionalString,
  MERCADOPAGO_CLIENT_SECRET: optionalString,
  // Endereço de retorno da autorização. Padrão: PUBLIC_API_URL + /mercadopago/callback
  MERCADOPAGO_REDIRECT_URI: optionalString,

  // E-mail (confirmação do cadastro). "none": o cadastro não pede confirmação; "log": só escreve no log (desenvolvimento).
  EMAIL_PROVIDER: z.enum(['none', 'log', 'brevo']).default('none'),
  BREVO_API_KEY: optionalString,
  // Remetente (na Brevo, precisa ser um remetente confirmado no painel).
  EMAIL_FROM: optionalString,
  EMAIL_FROM_NAME: z.string().default('SensPsi'),

  // Cabeçalho com o IP do visitante, preenchido pela hospedagem (Railway: x-real-ip). Sem ele, usa X-Forwarded-For.
  // Só defina com um cabeçalho que a hospedagem sobrescreve (senão o visitante escolhe o próprio IP).
  CLIENT_IP_HEADER: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || /^[a-z0-9-]{1,64}$/i.test(v), 'nome de cabeçalho inválido'),

  // Backups do Railway no painel da plataforma: token de projeto (ou de workspace) criado no Railway.
  RAILWAY_API_TOKEN: optionalString,
  // Preenchida pelo próprio Railway em cada serviço: o ambiente (produção) onde está o banco.
  RAILWAY_ENVIRONMENT_ID: optionalString,

  // Pasta com o build do frontend. Definida só na hospedagem em serviço único (Dockerfile da raiz).
  STATIC_DIR: optionalString,

  // Contas de demonstração públicas (e-mails separados por vírgula): não trocam a senha nem conectam o Google.
  DEMO_EMAILS: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),

  // Painel da plataforma: e-mails de quem administra o sistema (separados por vírgula). Só pode ser
  // mudado aqui (no Railway), nunca pelo próprio painel. Vazio: o painel fica desligado.
  PLATFORM_ADMIN_EMAILS: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),

  // Mercado Pago da plataforma (conta de quem vende o sistema): cobrança das assinaturas.
  PLATFORM_MP_ACCESS_TOKEN: optionalString,

  // Retenção: por quantos dias manter a trilha de auditoria.
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(180).default(1825),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Variáveis de ambiente inválidas:\n${issues}`);
  }
  const env = parsed.data;
  checkEnvConsistency(env);
  return env;
}

/** Regras entre variáveis (pares obrigatórios, formatos). Usada também ao salvar pelo painel da plataforma. */
export function checkEnvConsistency(env: Env): void {
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET e JWT_REFRESH_SECRET devem ser diferentes');
  }
  if (env.WHATSAPP_PROVIDER === 'meta') {
    const missing = (['WHATSAPP_API_VERSION', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_TEMPLATE_NAME'] as const).filter(
      (key) => !env[key],
    );
    if (missing.length > 0) throw new Error(`Com WHATSAPP_PROVIDER=meta, defina: ${missing.join(', ')}`);
  }
  if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) {
    throw new Error('Defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET juntos (ou nenhum dos dois)');
  }
  if (env.GOOGLE_REDIRECT_URI && !/^https?:\/\//.test(env.GOOGLE_REDIRECT_URI)) {
    throw new Error('GOOGLE_REDIRECT_URI precisa ser um endereço completo (https://...)');
  }
  if (env.EMAIL_PROVIDER === 'brevo' && (!env.BREVO_API_KEY || !env.EMAIL_FROM)) {
    throw new Error('Com EMAIL_PROVIDER=brevo, defina BREVO_API_KEY e EMAIL_FROM');
  }
  if (env.EMAIL_FROM && !z.string().email().safeParse(env.EMAIL_FROM).success) {
    throw new Error('EMAIL_FROM precisa ser um e-mail válido');
  }
  if (!!env.MERCADOPAGO_CLIENT_ID !== !!env.MERCADOPAGO_CLIENT_SECRET) {
    throw new Error('Defina MERCADOPAGO_CLIENT_ID e MERCADOPAGO_CLIENT_SECRET juntos (ou nenhum dos dois)');
  }
  if (env.MERCADOPAGO_REDIRECT_URI && !/^https?:\/\//.test(env.MERCADOPAGO_REDIRECT_URI)) {
    throw new Error('MERCADOPAGO_REDIRECT_URI precisa ser um endereço completo (https://...)');
  }
}
