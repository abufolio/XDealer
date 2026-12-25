/**
 * Structured JSON logger for the API.
 *
 * NestJS 12 can print JSON through its built-in `ConsoleLogger`, but it has no
 * configurable redaction and its level names differ from pino. The documented
 * backend stack selects pino (`docs/architecture/BACKEND_ARCHITECTURE.md` §1,
 * `docs/infrastructure/MONITORING.md` §3), so pino is the writer and the class
 * below is the NestJS `LoggerService` adapter.
 *
 * Log lines are one JSON object per line on stdout:
 *   { level, time, service, env, msg, context?, requestId?, ... }
 *
 * Redaction runs before pino. If redaction fails, the payload is withheld and
 * only a fixed safe marker is written.
 */

import type { LoggerService } from '@nestjs/common';
import pino from 'pino';

import type { AppConfig } from '../config/env.js';
import { REDACTED, redactString, redactValue } from './redaction.js';

type PinoLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

type PinoLogFn = (fields: Record<string, unknown>, message: string) => void;

/** Extra safety net for keys that reach pino directly, below `redactValue`. */
const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'secret',
  'otp',
  'otpCode',
  'initData',
  '*.initData',
  '*.*.initData',
  'tgWebAppData',
];

/** Build the pino writer. `destination` exists so tests can read the lines. */
export function createPinoLogger(
  config: AppConfig,
  destination?: pino.DestinationStream,
): pino.Logger {
  const options: pino.LoggerOptions = {
    level: config.logLevel,
    base: { service: 'xdealer-api', env: config.nodeEnv },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: [...REDACT_PATHS], censor: REDACTED },
  };

  return destination === undefined ? pino(options) : pino(options, destination);
}

/** NestJS logger backed by pino. */
export class AppLogger implements LoggerService {
  readonly #logger: pino.Logger;

  constructor(logger: pino.Logger) {
    this.#logger = logger;
  }

  log(message: unknown, ...params: unknown[]): void {
    this.#emit('info', message, params);
  }

  error(message: unknown, ...params: unknown[]): void {
    this.#emit('error', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.#emit('warn', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.#emit('debug', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.#emit('trace', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.#emit('fatal', message, params);
  }

  /**
   * Nest passes the context as the last string argument. Objects become
   * structured fields. An `Error` becomes an `err` field with a stack, which
   * stays on the server and never enters a response.
   *
   * Fail closed: if redaction throws, the payload is withheld. Only a fixed
   * marker line is written; the raw payload is never forwarded.
   */
  #emit(level: PinoLevel, message: unknown, params: readonly unknown[]): void {
    try {
      this.#emitRedacted(level, message, params);
    } catch {
      const write = this.#logger[level] as unknown as PinoLogFn;
      write.call(this.#logger, { redactionFailed: true }, 'Log payload withheld: redaction failed');
    }
  }

  #emitRedacted(level: PinoLevel, message: unknown, params: readonly unknown[]): void {
    const fields: Record<string, unknown> = {};
    const context: string[] = [];

    for (const param of params) {
      if (param === undefined || param === null) {
        continue;
      }
      if (typeof param === 'string') {
        context.push(redactString(param));
        continue;
      }
      if (param instanceof Error) {
        fields['err'] = redactValue(param);
        continue;
      }
      if (typeof param === 'object') {
        const sanitized = redactValue(param);
        if (sanitized !== null && typeof sanitized === 'object' && !Array.isArray(sanitized)) {
          Object.assign(fields, sanitized as Record<string, unknown>);
        } else {
          fields['params'] = sanitized;
        }
        continue;
      }
      fields['params'] = redactValue(param);
    }

    if (context.length > 0) {
      fields['context'] = context.join(' ');
    }

    const text =
      typeof message === 'string' ? redactString(message) : 'message';
    if (typeof message !== 'string') {
      fields['message'] = redactValue(message);
    }

    const write = this.#logger[level] as unknown as PinoLogFn;
    write.call(this.#logger, fields, text);
  }
}

export function createAppLogger(config: AppConfig, destination?: pino.DestinationStream): AppLogger {
  return new AppLogger(createPinoLogger(config, destination));
}
