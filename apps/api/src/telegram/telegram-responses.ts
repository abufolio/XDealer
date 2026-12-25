import type { TelegramBotLinks, TelegramBotResponseKind, TelegramLocale } from './telegram.types.js';

const RESPONSES: Readonly<
  Record<TelegramLocale, Readonly<Record<TelegramBotResponseKind, string>>>
> = {
  'uz-Latn': {
    start:
      'XDealer botiga xush kelibsiz. Bu bot hisobni Telegram bilan bog‘lash, Mini Appni ochish va bildirishnomalarni boshqarish uchun ishlatiladi. Mini App: {miniAppUrl}',
    help:
      'Yordam: /start, /help, /settings buyruqlaridan foydalaning. Muammo bo‘lsa qo‘llab-quvvatlash bilan bog‘laning: {supportUrl}',
    settings: 'Sozlamalar: tilni tanlang va bildirishnomalarni boshqaring.',
    languageSelection: 'Tilni tanlang: uz-Latn yoki ru.',
    linkSuccess: 'Telegram hisobi muvaffaqiyatli bog‘landi.',
    linkConflict: 'Bu Telegram hisobi boshqa XDealer hisobiga bog‘langan.',
    linkExpired: 'Bog‘lash havolasining muddati tugagan. Yangi havola oling.',
  },
  ru: {
    start:
      'Добро пожаловать в бот XDealer. Бот нужен для привязки аккаунта к Telegram, открытия Mini App и управления уведомлениями. Mini App: {miniAppUrl}',
    help:
      'Помощь: используйте команды /start, /help, /settings. При проблеме обратитесь в поддержку: {supportUrl}',
    settings: 'Настройки: выберите язык и управляйте уведомлениями.',
    languageSelection: 'Выберите язык: uz-Latn или ru.',
    linkSuccess: 'Аккаунт Telegram успешно привязан.',
    linkConflict: 'Этот аккаунт Telegram уже привязан к другому аккаунту XDealer.',
    linkExpired: 'Срок действия ссылки для привязки истёк. Получите новую ссылку.',
  },
};

function fillPlaceholders(template: string, links: TelegramBotLinks | undefined): string {
  const miniAppUrl = links?.miniAppUrl ?? '[MINI_APP_URL]';
  const supportUrl = links?.supportUrl ?? '[SUPPORT_URL]';
  return template
    .replaceAll('{miniAppUrl}', miniAppUrl)
    .replaceAll('{supportUrl}', supportUrl);
}

export function buildTelegramResponse(
  kind: TelegramBotResponseKind,
  locale: TelegramLocale,
  links?: TelegramBotLinks,
): string {
  return fillPlaceholders(RESPONSES[locale][kind], links);
}

export function getTelegramResponse(
  kind: TelegramBotResponseKind,
  locale: TelegramLocale,
  links?: TelegramBotLinks,
): string {
  return buildTelegramResponse(kind, locale, links);
}

export const telegramResponseBuilders = {
  start(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('start', locale, links);
  },
  help(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('help', locale, links);
  },
  settings(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('settings', locale, links);
  },
  languageSelection(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('languageSelection', locale, links);
  },
  linkSuccess(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('linkSuccess', locale, links);
  },
  linkConflict(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('linkConflict', locale, links);
  },
  linkExpired(locale: TelegramLocale, links?: TelegramBotLinks): string {
    return buildTelegramResponse('linkExpired', locale, links);
  },
};

export const telegramResponses = telegramResponseBuilders;