import { Controller, Delete, Get, Header, Headers, HttpCode, HttpStatus, NotFoundException, Query } from '@nestjs/common';
import { Optional } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { Public } from './public.decorator.js';
import { FakeOtpDeliveryProvider } from './otp-delivery.js';

@Controller('auth/test/otp')
export class TestOtpController {
  constructor(
    private readonly delivery: FakeOtpDeliveryProvider,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  @Public()
  @Get('latest')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  latest(
    @Query('phone') phone: string,
    @Headers('x-e2e-test-token') token?: string,
  ): { data: { code: string } } {
    if (!hasValidTestToken(token)) {
      throw new NotFoundException();
    }
    const entries = this.delivery.sent.filter((entry) => entry.phone === phone);
    const last = entries[entries.length - 1];
    if (last === undefined) {
      throw new NotFoundException();
    }
    return { data: { code: last.code } };
  }

  @Public()
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async clear(
    @Query('phone') phone: string | undefined,
    @Headers('x-e2e-test-token') token?: string,
  ): Promise<void> {
    if (!hasValidTestToken(token)) {
      throw new NotFoundException();
    }
    if (phone === undefined) {
      this.delivery.sent.length = 0;
      return;
    }
    for (let i = this.delivery.sent.length - 1; i >= 0; i -= 1) {
      if (this.delivery.sent[i]?.phone === phone) {
        this.delivery.sent.splice(i, 1);
      }
    }
    if (this.prisma !== undefined) {
      await this.prisma.otpCode.deleteMany({ where: { phone } });
    }
  }
}
function hasValidTestToken(provided: string | undefined): boolean {
  const expected = process.env.E2E_TEST_TOKEN;
  if (expected === undefined || expected === '') {
    return false;
  }
  if (typeof provided !== 'string' || provided === '') {
    return false;
  }
  const providedDigest = createHash('sha256').update(provided).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}
