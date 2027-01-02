import type { Prisma } from '../generated/prisma/client.js';

import type { TelegramChatRepository } from './telegram-chat.repository.js';
import type { TelegramWorkerHandler, TelegramWorkerHandlerResult } from './telegram-worker.service.js';
import type { TelegramWorkerStoredEvent } from './telegram-worker-event.js';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { bigintToSafeNumber } from './telegram-worker-event.js';
import { resolveTelegramLocale, getPhase1bMessage, buildLanguageKeyboard, languageLabel } from './telegram-bot-ux.js';
import type { TelegramLocale } from './telegram.types.js';
import type { TelegramSendMessageRequest } from './telegram.types.js';

import type { TelegramAuthService } from '../auth/telegram-auth.service.js';

export function createTelegramCommandHandler(
  chatRepository: TelegramChatRepository,
  authService?: TelegramAuthService,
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
        const selectedLanguage = chat.language;
        if (selectedLanguage === null) {
          const text = firstStart
            ? getPhase1bMessage('firstTimeWelcome', 'uz-Latn')
            : [getPhase1bMessage('returningWelcome', 'uz-Latn'),
               getPhase1bMessage('languageSelection', 'uz-Latn')].join('\n');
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
          const locale: TelegramLocale = result.chat.language ?? 'uz-Latn';
          const text = getPhase1bMessage('staleCallback', locale);
          return {
            replyPlan: {
              kind: 'answerCallbackQuery',
              callback: { callbackQueryId: event.callbackQueryId, text },
            },
          };
        }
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
      case 'command.start.auth': {
        const identity = { telegramChatId: chatId, telegramUserId: userId };
        const chat = await chatRepository.recordInteraction(identity, tx);
        const locale: TelegramLocale = chat?.language === 'ru' ? 'ru' : 'uz-Latn';
        if (authService !== undefined) {
          try {
            await authService.attachTelegramIdentity({
              challengeId: event.challengeId,
              telegramUserId: BigInt(userId),
              telegramChatId: BigInt(chatId),
            });
          } catch (error) {
            if (!(error instanceof UnauthorizedException) && !(error instanceof BadRequestException)) {
              throw error;
            }
            const message: TelegramSendMessageRequest = {
              chatId,
              text: getPhase1bMessage('authRequestExpired', locale),
            };
            return { replyPlan: { kind: 'sendMessage', message } };
          }
        }
        const message: TelegramSendMessageRequest = {
          chatId,
          text: getPhase1bMessage('contactRequest', locale),
          replyKeyboard: { requestContact: true },
        };
        return { replyPlan: { kind: 'sendMessage', message } };
      }
      case 'auth.contact': {
        if (authService === undefined) {
          return { replyPlan: { kind: 'none' } };
        }
        const identity = { telegramChatId: chatId, telegramUserId: userId };
        const chat = await chatRepository.recordInteraction(identity, tx);
        const locale: TelegramLocale = chat?.language === 'ru' ? 'ru' : 'uz-Latn';
        try {
          await authService.recordContact({
            telegramUserId: BigInt(userId),
            telegramChatId: BigInt(chatId),
            phoneHash: event.phoneHash,
          });
        } catch (error) {
          if (!(error instanceof UnauthorizedException) && !(error instanceof BadRequestException)) {
            throw error;
          }
          const code =
            (error as unknown as { response?: { code?: unknown } })?.response?.code ??
            (error as { code?: unknown })?.code;
          const key = code === 'AUTH_CHALLENGE_EXPIRED' ? 'authRequestExpired' : 'contactRejected';
          const message: TelegramSendMessageRequest = {
            chatId,
            text: getPhase1bMessage(key, locale),
          };
          return { replyPlan: { kind: 'sendMessage', message } };
        }
        const message: TelegramSendMessageRequest = {
          chatId,
          text: getPhase1bMessage('contactConfirmed', locale),
        };
        return { replyPlan: { kind: 'sendMessage', message } };
      }
      default: {
        // Exhaustive handling: no arbitrary command execution.
        return { replyPlan: { kind: 'none' } };
      }
    }
  };
}
