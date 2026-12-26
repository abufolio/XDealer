import { Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';

import { Public } from '../auth/public.decorator.js';
import { PassthroughHttpException } from '../common/passthrough.exception.js';
import { TELEGRAM_WEBHOOK_RESPONSES } from './telegram-webhook-ingress.js';
import { TelegramWebhookService } from './telegram-webhook.service.js';
import { getTelegramWebhookContext } from './telegram-webhook.context.js';

@Controller('telegram')
export class TelegramWebhookController {
  constructor(private readonly service: TelegramWebhookService) {}

  @Post('webhook')
  @Public()
  @HttpCode(HttpStatus.OK)
  async webhook(@Req() request: unknown): Promise<{ readonly ok: true }> {
    const context = getTelegramWebhookContext(request);
    if (context === undefined) {
      throw new PassthroughHttpException(TELEGRAM_WEBHOOK_RESPONSES.unauthorized.body, 401);
    }
    return this.service.handle(context.result);
  }
}