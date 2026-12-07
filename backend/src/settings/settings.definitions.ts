import type { Env } from '../config/env';

export type SettingGroup = 'google' | 'mercadopago' | 'email' | 'whatsapp' | 'system';

export interface SettingDefinition {
  key: keyof Env;
  group: SettingGroup;
  label: string;
  help?: string;
  /** Segredo: o painel nunca devolve o valor, só os 4 últimos caracteres. */
  secret?: boolean;
  /** Valores possíveis (mostrados como lista de escolha). */
  options?: string[];
}

/**
 * Configurações que o painel da plataforma pode mudar. O valor salvo no painel vale no lugar da variável
 * de mesmo nome do Railway; "voltar ao Railway" apaga o valor do painel.
 */
export const EDITABLE_SETTINGS: SettingDefinition[] = [
  { key: 'GOOGLE_CLIENT_ID', group: 'google', label: 'Client ID', help: 'Google Cloud → Credenciais → Cliente OAuth.' },
  { key: 'GOOGLE_CLIENT_SECRET', group: 'google', label: 'Client Secret', secret: true },
  { key: 'GOOGLE_REDIRECT_URI', group: 'google', label: 'Endereço de retorno', help: 'Vazio: endereço da API + /google/callback.' },

  { key: 'MERCADOPAGO_CLIENT_ID', group: 'mercadopago', label: 'Client ID do app', help: 'Botão "Conectar com Mercado Pago" das clínicas.' },
  { key: 'MERCADOPAGO_CLIENT_SECRET', group: 'mercadopago', label: 'Client Secret do app', secret: true },
  { key: 'MERCADOPAGO_REDIRECT_URI', group: 'mercadopago', label: 'Endereço de retorno', help: 'Vazio: endereço da API + /mercadopago/callback.' },
  {
    key: 'PLATFORM_MP_ACCESS_TOKEN',
    group: 'mercadopago',
    label: 'Access Token da plataforma',
    help: 'Da sua conta Mercado Pago: recebe o pagamento das assinaturas.',
    secret: true,
  },

  { key: 'EMAIL_PROVIDER', group: 'email', label: 'Envio de e-mail', options: ['none', 'log', 'brevo'], help: 'none: cadastro sem confirmação por e-mail.' },
  { key: 'BREVO_API_KEY', group: 'email', label: 'Chave da API Brevo', secret: true },
  { key: 'EMAIL_FROM', group: 'email', label: 'E-mail remetente', help: 'Precisa ser um remetente confirmado na Brevo.' },
  { key: 'EMAIL_FROM_NAME', group: 'email', label: 'Nome do remetente' },

  { key: 'WHATSAPP_PROVIDER', group: 'whatsapp', label: 'Lembretes automáticos', options: ['none', 'meta', 'baileys'], help: 'baileys: WhatsApp próprio conectado pelo QR Code (aba WhatsApp).' },
  { key: 'WHATSAPP_API_VERSION', group: 'whatsapp', label: 'Versão da API', help: 'Ex.: v21.0' },
  { key: 'WHATSAPP_PHONE_NUMBER_ID', group: 'whatsapp', label: 'Phone number ID' },
  { key: 'WHATSAPP_ACCESS_TOKEN', group: 'whatsapp', label: 'Access Token', secret: true },
  { key: 'WHATSAPP_TEMPLATE_NAME', group: 'whatsapp', label: 'Modelo da mensagem' },
  { key: 'WHATSAPP_TEMPLATE_LANGUAGE', group: 'whatsapp', label: 'Idioma do modelo', help: 'Ex.: pt_BR' },
  { key: 'REMINDER_HOURS_BEFORE', group: 'whatsapp', label: 'Horas de antecedência do lembrete', help: 'De 1 a 72.' },

  {
    key: 'RAILWAY_API_TOKEN',
    group: 'system',
    label: 'Token do Railway (backups)',
    help: 'Railway → projeto → Settings → Tokens → criar token do ambiente production. Usado só para listar e criar backups do banco.',
    secret: true,
  },
  { key: 'DEMO_EMAILS', group: 'system', label: 'Contas de demonstração', help: 'E-mails separados por vírgula.' },
  { key: 'AUDIT_RETENTION_DAYS', group: 'system', label: 'Dias de retenção da auditoria', help: 'Mínimo 180.' },
];

/**
 * Só no Railway: trocar uma destas pelo painel derrubaria o sistema (banco, login) ou deixaria o
 * prontuário ilegível para sempre (chave de criptografia). O painel só mostra se estão definidas.
 */
export const LOCKED_SETTINGS: { key: keyof Env; label: string }[] = [
  { key: 'DATABASE_URL', label: 'Banco de dados' },
  { key: 'JWT_ACCESS_SECRET', label: 'Chave do login (acesso)' },
  { key: 'JWT_REFRESH_SECRET', label: 'Chave do login (renovação)' },
  { key: 'RECORDS_ENCRYPTION_KEY', label: 'Chave de criptografia do prontuário' },
  { key: 'PLATFORM_ADMIN_EMAILS', label: 'Administradores da plataforma' },
  { key: 'FRONTEND_URL', label: 'Endereço do site' },
  { key: 'PUBLIC_API_URL', label: 'Endereço da API' },
];
