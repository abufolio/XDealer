import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';

import type { TelegramWorkerHandler } from './telegram-worker.service.js';
import { createTelegramCommandHandler } from './telegram-command-handler.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramAuthService } from '../auth/telegram-auth.service.js';

function makeChat(overrides: Record<string, unknown> = {}) {
  return {
    id: 'chat-1',
    userId: null,
    telegramChatId: 42n,
    telegramUserId: 42n,
    language: null,
    botStartedAt: null,
    botBlockedAt: null,
    notificationsEnabled: true,
    lastInteractionAt: new Date(),
    unlinkedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

const tx = {} as Parameters<TelegramWorkerHandler>[0];
const source = {} as Parameters<TelegramWorkerHandler>[1];

describe('telegram command handler', () => {
  it('first start returns bilingual welcome and language keyboard', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn().mockResolvedValue({ chat: makeChat({ language: null, botStartedAt: null }), firstStart: true }),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'command.start',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.text).toContain('XDealer botiga xush kelibsiz');
      expect(result.replyPlan.message.text).toContain('выберите язык');
      expect(result?.replyPlan.message.inlineKeyboard).toBeDefined();
    }
  });

  it('returning without a language keeps the keyboard without repeating onboarding', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn().mockResolvedValue({ chat: makeChat({ language: null, botStartedAt: new Date() }), firstStart: false }),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'command.start',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result?.replyPlan.message.text).toBe('Xush kelibsiz! XDealer bilan davom eting.\nTilni tanlang.');
      expect(result?.replyPlan.message.inlineKeyboard).toBeDefined();
    }
  });

  it.each([true, false])('honors saved language with firstStart=%s', async (firstStart) => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn().mockResolvedValue({ chat: makeChat({ language: 'ru', botStartedAt: new Date() }), firstStart }),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'command.start',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result?.replyPlan.message.text).toContain('Добро пожаловать');
      expect(result?.replyPlan.message.inlineKeyboard).toBeUndefined();
    }
  });

  it('help returns localized help', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn().mockResolvedValue(makeChat({ language: 'uz-Latn' })),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'command.help',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
  });

  it('settings returns keyboard with checkmark locale', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn().mockResolvedValue(makeChat({ language: 'ru' })),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'command.settings',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.inlineKeyboard?.[0]?.[1]).toEqual({
        text: '✅ Русский', callbackData: 'lang:ru',
      });
    }
  });

  it('language callback changed returns answerThenSend', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn().mockResolvedValue({
        applied: true,
        chat: makeChat({ language: 'ru' }),
        changed: true,
        previousLanguage: 'uz-Latn',
      }),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'callback.language',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      callbackQueryId: 'cb1',
      language: 'ru',
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('answerThenSend');
  });

  it('language callback already selected returns answer only', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn().mockResolvedValue({
        applied: true,
        chat: makeChat({ language: 'ru' }),
        changed: false,
        previousLanguage: 'ru',
      }),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'callback.language',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      callbackQueryId: 'cb1',
      language: 'ru',
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('answerCallbackQuery');
  });

  it.each([['ru', 'Запрос устарел.'], [null, 'Bu so‘rov eskirgan.']] as const)(
    'stale callback uses persisted locale %s', async (language, expected) => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn().mockResolvedValue({
        applied: false,
        reason: 'stale_update',
        chat: makeChat({ language }),
      }),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = await handler(tx, source, {
      kind: 'callback.language',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      callbackQueryId: 'cb1',
      language: 'uz-Latn',
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('answerCallbackQuery');
    expect(result?.replyPlan).toMatchObject({ callback: { text: expected } });
  });
});

describe('telegram auth command handler', () => {
  it('attaches identity and requests contact on auth start', async () => {
    const chatRepo = {
      recordInteraction: vi.fn(),
    } as unknown as TelegramChatRepository;
    const authService = {
      attachTelegramIdentity: vi.fn(),
      findPendingChallenge: vi.fn(),
      recordContact: vi.fn(),
    } as unknown as TelegramAuthService;
    const handler = createTelegramCommandHandler(chatRepo, authService);
    const result = await handler(tx, source, {
      kind: 'command.start.auth',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      challengeId: '11111111-1111-4111-8111-111111111111',
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(authService.attachTelegramIdentity).toHaveBeenCalled();
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.replyKeyboard?.requestContact).toBe(true);
    }
  });

  it('records contact when a pending challenge exists', async () => {
    const chatRepo = {
      recordInteraction: vi.fn(),
    } as unknown as TelegramChatRepository;
    const authService = {
      attachTelegramIdentity: vi.fn(),
      findPendingChallenge: vi.fn().mockResolvedValue('11111111-1111-4111-8111-111111111111'),
      recordContact: vi.fn(),
    } as unknown as TelegramAuthService;
    const handler = createTelegramCommandHandler(chatRepo, authService);
    const result = await handler(tx, source, {
      kind: 'auth.contact',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      phoneHash: 'a'.repeat(64),
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(authService.recordContact).toHaveBeenCalled();
    expect(result?.replyPlan?.kind).toBe('sendMessage');
  });

  it('returns a localized rejection response when contact is rejected', async () => {
    const chatRepo = {
      recordInteraction: vi.fn().mockResolvedValue({ language: 'uz-Latn' }),
    } as unknown as TelegramChatRepository;
    const authService = {
      attachTelegramIdentity: vi.fn(),
      findPendingChallenge: vi.fn(),
      recordContact: vi.fn().mockRejectedValue(new UnauthorizedException({ code: 'AUTH_TELEGRAM_CONFLICT' })),
    } as unknown as TelegramAuthService;
    const handler = createTelegramCommandHandler(chatRepo, authService);
    const result = await handler(tx, source, {
      kind: 'auth.contact',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      phoneHash: 'a'.repeat(64),
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.text).toContain('Kontakt qabul qilinmadi');
    }
  });

  it('propagates infrastructure failures during contact processing', async () => {
    const chatRepo = {
      recordInteraction: vi.fn().mockResolvedValue({ language: 'uz-Latn' }),
    } as unknown as TelegramChatRepository;
    const authService = {
      attachTelegramIdentity: vi.fn(),
      findPendingChallenge: vi.fn(),
      recordContact: vi.fn().mockRejectedValue(new Error('infra failure')),
    } as unknown as TelegramAuthService;
    const handler = createTelegramCommandHandler(chatRepo, authService);
    await expect(handler(tx, source, {
      kind: 'auth.contact',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      phoneHash: 'a'.repeat(64),
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    })).rejects.toThrow('infra failure');
  });

  it('returns Russian responses when the chat language is Russian', async () => {
    const chatRepo = {
      recordInteraction: vi.fn().mockResolvedValue({ language: 'ru' }),
    } as unknown as TelegramChatRepository;
    const authService = {
      attachTelegramIdentity: vi.fn(),
      findPendingChallenge: vi.fn(),
      recordContact: vi.fn(),
    } as unknown as TelegramAuthService;
    const handler = createTelegramCommandHandler(chatRepo, authService);
    const result = await handler(tx, source, {
      kind: 'auth.contact',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      phoneHash: 'a'.repeat(64),
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    });
    expect(result?.replyPlan?.kind).toBe('sendMessage');
    if (result?.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.text).toContain('Контакт принят');
    }
  });
});
