import type { TelegramLocale, TelegramSendMessageRequest, TelegramAnswerCallbackQueryRequest } from './telegram.types.js';

export type TelegramPhase1bMessageKey =
  | 'firstTimeWelcome'
  | 'returningWelcome'
  | 'help'
  | 'settings'
  | 'languageSelection'
  | 'languageChanged'
  | 'languageAlreadySelected'
  | 'staleCallback'
  | 'unavailable'
  | 'linkingDisabled';

const UZBEK_LANGUAGE_LABEL = "O‘zbekcha";
const RUSSIAN_LANGUAGE_LABEL = 'Русский';

import type { TelegramInlineKeyboardButton } from './telegram.types.js';
export type { TelegramInlineKeyboardButton };

export const TELEGRAM_PHASE1B_MESSAGES: Readonly<
  Record<TelegramLocale, Readonly<Record<TelegramPhase1bMessageKey, string>>>
> = {
  'uz-Latn': {
    firstTimeWelcome:
      "👋 XDealer botiga xush kelibsiz!\n\nDilerlar, distribyutorlar va savdo do‘konlarini birlashtiruvchi platforma.\n\nDavom etish uchun tilni tanlang.\n\nДля продолжения выберите язык.",
    returningWelcome: 'Xush kelibsiz! XDealer bilan davom eting.',
    help: 'XDealer — Yordam\n\n/start — Botni boshlash\n/settings — Tilni o‘zgartirish\n/help — Yordam olish',
    settings: 'Sozlamalar\n\nJoriy til: {language}',
    languageSelection: 'Tilni tanlang.',
    languageChanged: '✅ O‘zbek tili tanlandi.',
    languageAlreadySelected: 'O‘zbek tili allaqachon tanlangan.',
    staleCallback: 'Bu so‘rov eskirgan.',
    unavailable: 'Xizmat vaqtincha mavjud emas.',
    linkingDisabled: 'Hozircha hisobni bog‘lab bo‘lmaydi.',
  },
  ru: {
    firstTimeWelcome:
      "👋 XDealer botiga xush kelibsiz!\n\nDilerlar, distribyutorlar va savdo do‘konlarini birlashtiruvchi platforma.\n\nDavom etish uchun tilni tanlang.\n\nДля продолжения выберите язык.",
    returningWelcome: 'Добро пожаловать! Продолжайте работу в XDealer.',
    help: 'XDealer — Помощь\n\n/start — Запустить бота\n/settings — Изменить язык\n/help — Получить помощь',
    settings: 'Настройки\n\nТекущий язык: {language}',
    languageSelection: 'Выберите язык.',
    languageChanged: '✅ Выбран русский язык.',
    languageAlreadySelected: 'Русский язык уже выбран.',
    staleCallback: 'Запрос устарел.',
    unavailable: 'Сервис временно недоступен.',
    linkingDisabled: 'Привязка аккаунта пока недоступна.',
  },
};

export function getPhase1bMessage(
  key: TelegramPhase1bMessageKey,
  locale: TelegramLocale,
  values: { readonly language?: string } = {},
): string {
  const template = TELEGRAM_PHASE1B_MESSAGES[locale][key];
  if (template.includes('{language}')) {
    const language = values.language;
    if (typeof language !== 'string' || language.trim().length === 0) {
      throw new Error('Telegram phase 1B message requires a non-empty language value.');
    }
    return template.replace('{language}', language);
  }
  return template;
}

export function languageLabel(locale: TelegramLocale): string {
  return locale === 'uz-Latn' ? UZBEK_LANGUAGE_LABEL : RUSSIAN_LANGUAGE_LABEL;
}

export type TelegramInlineKeyboard = readonly (readonly TelegramInlineKeyboardButton[])[];

export function buildLanguageKeyboard(selected: TelegramLocale | null): TelegramInlineKeyboard {
  return [
    [
      {
        text: selected === 'uz-Latn' ? `✅ ${UZBEK_LANGUAGE_LABEL}` : `🇺🇿 ${UZBEK_LANGUAGE_LABEL}`,
        callbackData: 'lang:uz-Latn',
      },
      {
        text: selected === 'ru' ? `✅ ${RUSSIAN_LANGUAGE_LABEL}` : `🇷🇺 ${RUSSIAN_LANGUAGE_LABEL}`,
        callbackData: 'lang:ru',
      },
    ],
  ];
}

export type TelegramLocaleResolution =
  | { readonly kind: 'locale'; readonly locale: TelegramLocale; readonly source: 'chat' | 'linked' | 'fallback' }
  | { readonly kind: 'bilingual' };

export function resolveTelegramLocale(input: {
  readonly chatLanguage?: TelegramLocale | null;
  readonly linkedUserLanguage?: TelegramLocale | null;
  readonly isFirstTime?: boolean;
}): TelegramLocaleResolution {
  if (input.chatLanguage === 'uz-Latn' || input.chatLanguage === 'ru') {
    return { kind: 'locale', locale: input.chatLanguage, source: 'chat' };
  }
  if (input.linkedUserLanguage === 'uz-Latn' || input.linkedUserLanguage === 'ru') {
    return { kind: 'locale', locale: input.linkedUserLanguage, source: 'linked' };
  }
  if (input.isFirstTime === true) {
    return { kind: 'bilingual' };
  }
  return { kind: 'locale', locale: 'uz-Latn', source: 'fallback' };
}

export type TelegramReplyAction =
  | { readonly kind: 'sendMessage'; readonly request: TelegramSendMessageRequest }
  | { readonly kind: 'answerCallbackQuery'; readonly request: TelegramAnswerCallbackQueryRequest };

export type TelegramReplyPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'sendMessage'; readonly message: TelegramSendMessageRequest }
  | { readonly kind: 'answerCallbackQuery'; readonly callback: TelegramAnswerCallbackQueryRequest }
  | {
      readonly kind: 'answerThenSend';
      readonly callback: TelegramAnswerCallbackQueryRequest;
      readonly message: TelegramSendMessageRequest;
    };
