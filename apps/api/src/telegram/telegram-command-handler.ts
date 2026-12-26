import type { Prisma } from '../generated/prisma/client.js';

import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramWorkerHandler, TelegramWorkerHandlerResult } from './telegram-worker.service.js';
import type { TelegramWorkerStoredEvent } from './telegram-worker-event.js';
import { bigintToSafeNumber } from './telegram-worker-event.js';
import { resolveTelegramLocale, getPhase1bMessage, buildLanguageKeyboard, languageLabel } from './telegram-bot-ux.js';
import type { TelegramLocale } from './telegram.types.js';
import type { TelegramSendMessageRequest } from './telegram.types.js';

export function createTelegramCommandHandler(
  chatRepository: TelegramChatRepository,
): TelegramWorkerHandler {
  return async (
    tx: Prisma.TransactionClient,
    source: unknown,
    event: TelegramWorkerStoredEvent,
  ): Promise<TelegramWorkerHandlerResult> => {
    const chatId = bigintToSafeNumber(event.telegramChatId, 'TELEGRAM_CHAT_ID');
    const userId = bigintToSafeNumber(event.telegramUserId, 'TELEGRAM_USER_ID');
    const identity = { telegramChatId: chatId, telegramUserId: userId };

    switch (event.kind) {
      case 'command.start': {
        const { chat, firstStart } = await chatRepository.recordBotStartWithFirstStart(identity, tx);
        void firstStart;
        const selectedLanguage = chat.language;
        if (selectedLanguage === null) {
          const text = getPhase1bMessage('firstTimeWelcome', 'uz-Latn');
          const message: TelegramSendMessageRequest = {
            chatId,
            text,
            inlineKeyboard: buildLanguageKeyboard(null),
          };
          return { replyPlan: { kind: 'sendMessage', message } };
        }
        const locale: TelegramLocale = selectedLanguage;
        const text = getPhase1bMessage('returningWelcome', locale);
        const message: TelegramSendMessageRequest = { chatId, text };
        return { replyPlan: { kind: 'sendMessage', message } };
      }
      case 'command.help': {
        const chat = await chatRepository.recordInteraction(identity, tx);
        const resolution = resolveTelegramLocale({
          chatLanguage: chat.language,
          linkedUserLanguage: null,
          isFirstTime: chat.botStartedAt === null,
        });
        const locale: TelegramLocale =
          resolution.kind === 'locale' ? resolution.locale : 'uz-Latn';
        const text = getPhase1bMessage('help', locale);
        const message: TelegramSendMessageRequest = { chatId, text };
        return { replyPlan: { kind: 'sendMessage', message } };
      }
      case 'command.settings': {
        const chat = await chatRepository.recordInteraction(identity, tx);
        const locale: TelegramLocale = chat.language ?? 'uz-Latn';
        const text = getPhase1bMessage('settings', locale, {
          language: languageLabel(locale),
        });
        const message: TelegramSendMessageRequest = {
          chatId,
          text,
          inlineKeyboard: buildLanguageKeyboard(chat.language),
        };
        return { replyPlan: { kind: 'sendMessage', message } };
      }
      case 'callback.language': {
        const result = await chatRepository.applyLanguagePreference(identity, source, tx);
        if (!result.applied) {
          const locale: TelegramLocale = 'uz-Latn';
          const text = getPhase1bMessage('staleCallback', locale);
          return {
            replyPlan: {
              kind: 'answerCallbackQuery',
              callback: { callbackQueryId: event.callbackQueryId, text },
            },
          };
        }
        const chat = result.chat;
        const selected: TelegramLocale = event.language;
        if (result.changed) {
          const confirmation = getPhase1bMessage('languageChanged', selected);
          const message: TelegramSendMessageRequest = {
            chatId,
            text: confirmation,
          };
          return {
            replyPlan: {
              kind: 'answerThenSend',
              callback: { callbackQueryId: event.callbackQueryId },
              message,
            },
          };
        }
        const locale: TelegramLocale = selected;
        const already = getPhase1bMessage('languageAlreadySelected', locale);
        return {
          replyPlan: {
            kind: 'answerCallbackQuery',
            callback: { callbackQueryId: event.callbackQueryId, text: already, showAlert: false },
          },
        };
      }
      default: {
        // Exhaustive handling: no arbitrary command execution.
        return { replyPlan: { kind: 'none' } };
      }
    }
  };
}
