import { Logger, ValidationPipe } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { ACCESS_COOKIE, SESSION_HINT_COOKIE } from './common/cookies';
import { LANDING_PATHS, withLandingContent } from './common/landing-html';
import { trustedClientIp } from './common/client-ip';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { Env } from './config/env';

/**
 * Configuração de segurança e de requisições da API.
 * Fica separada do main.ts para que os testes de ponta a ponta usem exatamente a mesma.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService<Env, true>);

  // Atrás de proxy/hospedagem (Railway, Render, Nginx) para que req.ip seja o IP real.
  if (config.get('NODE_ENV', { infer: true }) === 'production') app.set('trust proxy', 1);
  // Hospedagem que informa o IP do visitante num cabeçalho próprio (Railway: X-Real-IP). Ver client-ip.ts.
  const clientIpHeader = config.get('CLIENT_IP_HEADER', { infer: true });
  if (clientIpHeader) app.use(trustedClientIp(clientIpHeader));

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cookieParser());
  // Respostas da API têm dados de pacientes e mudam a toda hora: o navegador não guarda cópia nenhuma
  // (rotas que querem cache, como o feed da agenda, sobrescrevem com @Header).
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // Envio de logo/assinatura (imagem em base64): só esta rota aceita corpo maior.
  app.use('/api/users/me/images', json({ limit: '800kb' }));
  app.useBodyParser('json', { limit: '100kb' });

  app.enableCors({
    origin: config.get('FRONTEND_URL', { infer: true }),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-Requested-With'],
  });

  serveFrontend(app, config.get('STATIC_DIR', { infer: true }));

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new PrismaExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // descarta campos não declarados nos DTOs
      forbidNonWhitelisted: true, // e recusa a requisição se vierem
      transform: true,
    }),
  );
}

/**
 * Páginas públicas onde a medição dos anúncios (Google Tag Manager) pode rodar, com a permissão da pessoa.
 * Inclui a raiz, que para quem não entrou mostra a apresentação. Ver frontend/src/lib/adsTracking.ts.
 */
export const ADS_PATHS = new Set(['/', '/conheca', '/cadastro', '/login', '/privacidade', '/termos']);

const GOOGLE_ADS_HOSTS = [
  'https://www.googletagmanager.com',
  'https://www.googleadservices.com',
  'https://googleads.g.doubleclick.net',
  'https://ad.doubleclick.net',
  'https://www.google.com',
  'https://www.google.com.br',
];

/** A política padrão do helmet, mais os endereços do Google necessários ao Tag Manager e às conversões do Google Ads. */
export const ADS_CSP = Object.entries({
  ...helmet.contentSecurityPolicy.getDefaultDirectives(),
  'script-src': ["'self'", ...GOOGLE_ADS_HOSTS],
  'img-src': ["'self'", 'data:', ...GOOGLE_ADS_HOSTS],
  'connect-src': ["'self'", ...GOOGLE_ADS_HOSTS, 'https://google.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com'],
  'frame-src': ['https://www.googletagmanager.com', 'https://td.doubleclick.net', 'https://ad.doubleclick.net'],
})
  .map(([name, values]) => (Array.isArray(values) && values.length ? `${name} ${values.join(' ')}` : name))
  .join('; ');

/** Tem cookie de sessão (ou o marcador dela): em "/" mostra o sistema, não a apresentação. */
export function hasSession(req: Request): boolean {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  return !!(cookies[ACCESS_COOKIE] || cookies[SESSION_HINT_COOKIE]);
}

/**
 * Hospedagem em serviço único: a própria API entrega o site (build do frontend).
 * Site e API ficam na mesma origem, então os cookies SameSite=Strict funcionam
 * sem domínio próprio. Só é ativado quando STATIC_DIR está definido (ver Dockerfile da raiz).
 */
function serveFrontend(app: NestExpressApplication, staticDir: string | undefined): void {
  if (!staticDir) return;
  const root = resolve(staticDir);
  const indexHtml = join(root, 'index.html');
  if (!existsSync(indexHtml)) {
    Logger.warn(`STATIC_DIR definido, mas ${indexHtml} não existe: o site não será servido`, 'Frontend');
    return;
  }

  // Arquivos com hash no nome (pasta assets) nunca mudam: cache longo. O resto, sem cache.
  app.useStaticAssets(root, {
    index: false,
    setHeaders: (res, path) => {
      res.setHeader('Cache-Control', path.includes(`${join(root, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });

  let landingHtml: string | undefined;
  // Rotas do React (/agenda, /agendar/demo...): devolve o index.html. A API (/api) segue para o Nest.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api') || extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    // Páginas públicas: libera o Google Tag Manager (o site só o carrega se a pessoa aceitar os cookies).
    if (ADS_PATHS.has(req.path)) res.setHeader('Content-Security-Policy', ADS_CSP);
    // Raiz sem sessão (visitante, robô do Google, clique em anúncio): vai direto para a apresentação, pelo servidor.
    // Assim todos (pessoas e robôs) veem a mesma página, sem redirecionamento feito pelo navegador.
    if (req.path === '/' && !hasSession(req)) {
      const query = req.originalUrl.indexOf('?');
      res.redirect(302, `/conheca${query >= 0 ? req.originalUrl.slice(query) : ''}`);
      return;
    }
    // Página inicial: já vem com o conteúdo escrito, para robôs sem JavaScript (ver landing-html.ts).
    if (LANDING_PATHS.has(req.path)) {
      landingHtml ??= withLandingContent(readFileSync(indexHtml, 'utf8'));
      res.type('html').send(landingHtml);
      return;
    }
    res.sendFile(indexHtml);
  });
  Logger.log(`Servindo o site a partir de ${root}`, 'Frontend');
}
