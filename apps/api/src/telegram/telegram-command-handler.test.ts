import { describe, expect, it, vi } from 'vitest';

import { createTelegramCommandHandler } from './telegram-command-handler.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';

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

describe('telegram command handler', () => {
  it('first start returns bilingual welcome and language keyboard', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn().mockResolvedValue({ chat: makeChat({ language: null, botStartedAt: null }), firstStart: true }),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = (await handler({} as any, {} as any, {
      kind: 'command.start',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('sendMessage');
    if (result.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.text).toContain('xush kelibsiz');
      expect(result.replyPlan.message.inlineKeyboard).toBeDefined();
    }
  });

  it('returning start with language returns localized welcome', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn().mockResolvedValue({ chat: makeChat({ language: 'ru', botStartedAt: new Date() }), firstStart: false }),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = (await handler({} as any, {} as any, {
      kind: 'command.start',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('sendMessage');
    if (result.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.text).toContain('Добро пожаловать');
      expect(result.replyPlan.message.inlineKeyboard).toBeUndefined();
    }
  });

  it('help returns localized help', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn().mockResolvedValue(makeChat({ language: 'uz-Latn' })),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = (await handler({} as any, {} as any, {
      kind: 'command.help',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('sendMessage');
  });

  it('settings returns keyboard with checkmark locale', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn().mockResolvedValue(makeChat({ language: 'ru' })),
      applyLanguagePreference: vi.fn(),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = (await handler({} as any, {} as any, {
      kind: 'command.settings',
      rowId: 'r',
      updateId: 1n,
      telegramUserId: 42n,
      telegramChatId: 42n,
      fencingToken: 1n,
      leaseOwner: 'w',
      attemptCount: 1,
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('sendMessage');
    if (result.replyPlan?.kind === 'sendMessage') {
      expect(result.replyPlan.message.inlineKeyboard).toBeDefined();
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
    const result = (await handler({} as any, {} as any, {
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
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('answerThenSend');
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
    const result = (await handler({} as any, {} as any, {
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
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('answerCallbackQuery');
  });

  it('language callback stale returns answer only', async () => {
    const chatRepo = {
      recordBotStartWithFirstStart: vi.fn(),
      recordInteraction: vi.fn(),
      applyLanguagePreference: vi.fn().mockResolvedValue({
        applied: false,
        reason: 'stale_update',
        chat: makeChat({ language: 'ru' }),
      }),
    } as unknown as TelegramChatRepository;
    const handler = createTelegramCommandHandler(chatRepo);
    const result = (await handler({} as any, {} as any, {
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
    } as any) as any);
    expect(result.replyPlan?.kind).toBe('answerCallbackQuery');
  });
});
