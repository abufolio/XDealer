/**
 * Application wiring.
 *
 * `main.ts` and the tests use this one function, so the middleware order, the
 * CORS policy and the global filter/pipe/interceptor cannot drift apart.
 *
 * Order:
 *   security headers → request id → CORS → routes → pipe → interceptor → filter
 */

import helmet from 'helmet';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { requestIdMiddleware } from './common/request-context.js';
import { REQUEST_ID_HEADER } from './common/request-id.js';
import { RequestLoggingInterceptor } from './common/request-logging.interceptor.js';
import { createValidationPipe } from './common/validation.pipe.js';
import type { AppConfig } from './config/env.js';
import type { TelegramWorkerHandler } from './telegram/telegram-worker.service.js';
import type { TelegramBotApiTransport } from './telegram/telegram.types.js';
import { createTelegramWebhookIngressMiddleware } from './telegram/telegram-webhook.middleware.js';
import {
  createTrustProxyFunction,
  normalizeClientIps,
  normalizeIp,
} from './common/trusted-proxy.js';
import type { AppLogger } from './logging/logger.js';

export const API_PREFIX = 'api/v1';

/**
 * Minimal cross-origin surface. `CORS_ORIGINS` is an explicit allowlist and a
 * wildcard never passes validation. `credentials` stays false until cookie auth
 * is decided, so no origin gets credentialed access in advance.
 */
const ALLOWED_METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] as const;
const ALLOWED_HEADERS = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Content-Type',
  'X-Company-Id',
  'X-Request-ID',
] as const;

export function configureApplication(
  app: INestApplication,
  config: AppConfig,
  logger: AppLogger,
): void {
  app.setGlobalPrefix(API_PREFIX, { exclude: ['health/ready'] });

  // Security headers. HSTS only in production: a local http server must not
  // teach a browser to force https on localhost.
  app.use(
    helmet({
      hsts: config.isProduction ? { maxAge: 15_552_000, includeSubDomains: true } : false,
    }),
  );

  // Trusted proxy: fail closed by default. Trust is decided from the socket peer
  // only; blanket `trust proxy = true` is never used.
  app.getHttpAdapter().getInstance().set('trust proxy', createTrustProxyFunction(config.trustedProxies.cidrs));

  app.use(requestIdMiddleware);

  // Normalize IPv4-mapped IPv6 addresses in the resolved client identity.
  app.use((request: object, _response: object, next: () => void) => {
    const req = request as { ip?: string; ips?: string[] };
    const rawIp = req.ip;
    const rawIps = Array.isArray(req.ips) ? req.ips : [];
    Object.defineProperty(req, 'ip', {
      value: normalizeIp(rawIp),
      writable: true,
      configurable: true,
      enumerable: true,
    });
    Object.defineProperty(req, 'ips', {
      value: normalizeClientIps(rawIps),
      writable: true,
      configurable: true,
      enumerable: true,
    });
    next();
  });

  app.enableCors({
    origin: [...config.corsOrigins],
    credentials: false,
    methods: [...ALLOWED_METHODS],
    allowedHeaders: [...ALLOWED_HEADERS],
    exposedHeaders: [REQUEST_ID_HEADER, 'Retry-After'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });

  // Telegram webhook ingress runs before the ordinary API parsers and fully
  // consumes its own request body. The parsers below therefore never re-parse
  // the webhook request. It is only active when Telegram is enabled.
  if (config.telegram.enabled) {
    app.use(
      createTelegramWebhookIngressMiddleware(
        config.telegram.webhookSecret,
        config.telegram.ownerUserId,
      ),
    );
  }
  const adapter = app.getHttpAdapter() as { useBodyParser: (...args: unknown[]) => unknown };
  adapter.useBodyParser('json', false);
  adapter.useBodyParser('urlencoded', false, { extended: true });

  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(new RequestLoggingInterceptor(logger));
  app.useGlobalFilters(new AllExceptionsFilter(app.getHttpAdapter(), logger));
  app.enableShutdownHooks();

  // Test-only probe for proxy validation. Disabled unless explicitly enabled.
  if (process.env.XDEALER_PROXY_PROBE === '1') {
    const probe = (request: object, response: { json: (body: unknown) => void }) => {
      const req = request as {
        socket?: { remoteAddress?: string; remoteFamily?: string };
        ip?: string;
        ips?: string[];
        headers?: Record<string, unknown>;
      };
      response.json({
        socketRemoteAddress: req.socket?.remoteAddress ?? null,
        socketRemoteFamily: req.socket?.remoteFamily ?? null,
        reqIp: req.ip ?? null,
        reqIps: req.ips ?? null,
        xForwardedFor: req.headers?.['x-forwarded-for'] ?? null,
      });
    };
    app.getHttpAdapter().getInstance().get('/proxy-probe', probe);
    app.getHttpAdapter().getInstance().get('/api/v1/proxy-probe', probe);
  }
}

function createRegisteredAppModule(options: {
  testMode?: boolean;
  httpMode?: boolean;
  telegramPollerHandler?: TelegramWorkerHandler;
  telegramPollerTransport?: TelegramBotApiTransport;
  telegramPollerOwnerUserId?: unknown;
} = {}) {
  return AppModule.register({
    testMode: options.testMode === true,
    httpMode: options.httpMode !== false,
    ...(options.telegramPollerHandler !== undefined
      ? { telegramPollerHandler: options.telegramPollerHandler }
      : {}),
    ...(options.telegramPollerTransport !== undefined
      ? { telegramPollerTransport: options.telegramPollerTransport }
      : {}),
    ...(options.telegramPollerOwnerUserId !== undefined
      ? { telegramPollerOwnerUserId: options.telegramPollerOwnerUserId }
      : {}),
  });
}

export async function createApplication(
  config: AppConfig,
  logger: AppLogger,
  options: {
    testMode?: boolean;
    httpMode?: boolean;
    telegramPollerHandler?: TelegramWorkerHandler;
    telegramPollerTransport?: TelegramBotApiTransport;
    telegramPollerOwnerUserId?: unknown;
  } = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(createRegisteredAppModule(options), {
    logger,
    bufferLogs: true,
    bodyParser: false,
  });
  app.useLogger(logger);
  configureApplication(app, config, logger);
  return app;
}

/**
 * Build a Nest application context for CLI commands.
 *
 * Uses the same registered module graph as the HTTP application, but never
 * creates or listens on an HTTP server.
 */
export async function createCliApplicationContext(): Promise<INestApplicationContext> {
  return NestFactory.createApplicationContext(
    createRegisteredAppModule({ httpMode: false }),
    {
      logger: ['error', 'warn'],
    },
  );
}
