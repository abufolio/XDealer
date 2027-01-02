import { describe, expect, it, vi } from 'vitest';

import { TelegramRetentionService } from './telegram-retention.service.js';
import type { TelegramInboxRepository } from './telegram-inbox.repository.js';
import type { TelegramChatRepository } from './telegram-chat.repository.js';

describe('telegram retention service', () => {
  it('cleans inbox and chats in bounded batches', async () => {
    const inbox = { cleanupTerminal: vi.fn().mockResolvedValue(['a', 'b']) } as unknown as TelegramInboxRepository
    const chat = { cleanupExpiredChats: vi.fn().mockResolvedValue(['c']) } as unknown as TelegramChatRepository
    const service = new TelegramRetentionService(inbox, chat, 2, 10);
    const result = await service.runOnce();
    expect(result).toEqual({ inboxDeleted: 20, chatsDeleted: 1 });
    expect(inbox.cleanupTerminal).toHaveBeenCalledWith(2);
  });

  it('caps batches at configured maximum', async () => {
    const inbox = { cleanupTerminal: vi.fn().mockResolvedValue(['a', 'b']) } as unknown as TelegramInboxRepository
    const chat = { cleanupExpiredChats: vi.fn().mockResolvedValue([]) } as unknown as TelegramChatRepository
    const service = new TelegramRetentionService(inbox, chat, 2, 1);
    await service.runOnce();
    expect(inbox.cleanupTerminal).toHaveBeenCalledTimes(1);
  });

  it('prevents overlap', async () => {
    let resolveInbox: (value: string[]) => void = () => undefined;
    const inbox = {
      cleanupTerminal: vi.fn().mockImplementation(() => new Promise((resolve) => { resolveInbox = resolve; })),
    } as unknown as TelegramInboxRepository
    const chat = { cleanupExpiredChats: vi.fn().mockResolvedValue([]) } as unknown as TelegramChatRepository
    const service = new TelegramRetentionService(inbox, chat, 2, 10);
    const first = service.runOnce();
    const second = await service.runOnce();
    expect(second).toEqual({ inboxDeleted: 0, chatsDeleted: 0 });
    resolveInbox([]);
    await first;
  });

  it('stops between batches when cancelled', async () => {
    const inbox = { cleanupTerminal: vi.fn().mockResolvedValue(['a', 'b']) } as unknown as TelegramInboxRepository
    const chat = { cleanupExpiredChats: vi.fn().mockResolvedValue(['c', 'd']) } as unknown as TelegramChatRepository
    const service = new TelegramRetentionService(inbox, chat, 2, 10);
    await service.runOnce(() => true);
    expect(inbox.cleanupTerminal).not.toHaveBeenCalled();
    expect(chat.cleanupExpiredChats).not.toHaveBeenCalled();
  });

  it('does not throw when cleanup fails', async () => {
    const inbox = { cleanupTerminal: vi.fn().mockRejectedValue(new Error('db')) } as unknown as TelegramInboxRepository
    const chat = { cleanupExpiredChats: vi.fn().mockResolvedValue([]) } as unknown as TelegramChatRepository
    const service = new TelegramRetentionService(inbox, chat, 2, 10);
    await expect(service.runOnce()).rejects.toThrow('db');
  });
});