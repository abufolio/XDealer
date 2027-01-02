'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import { Alert, Button, Field, Input, LoadingIndicator } from '../../components/ui';
import {
  completeTelegramChallenge,
  createTelegramChallenge,
  getTelegramChallengeStatus,
} from '../../lib/api/auth';
import type { ApiClient, ApiMethodOptions } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import {
  formatUzbekPhoneInput,
  normalizeUzbekPhone,
} from '../../lib/auth/phone';
import { validateReturnPath } from '../../lib/auth/return-path';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';

type Step = 'phone' | 'waiting' | 'fullName';

interface TelegramLoginFlowProps {
  readonly client?: ApiClient | undefined;
  readonly initialReturnTo?: string | null | undefined;
  readonly onBack?: (() => void) | undefined;
}

export function TelegramLoginFlow({ client, initialReturnTo, onBack }: TelegramLoginFlowProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { establishSession } = useSession();
  const t = dict.telegramAuth;

  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [botDeepLink, setBotDeepLink] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<number | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pending, setPending] = useState<'create' | 'complete' | null>(null);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState<string | null>(null);

  const pendingRef = useRef(false);
  const cancelledRef = useRef(false);
  const callOptions: ApiMethodOptions | undefined = client !== undefined ? { client } : undefined;
  const targetPath = validateReturnPath(initialReturnTo) ?? '/select-company';

  useEffect(() => {
    if (cooldownUntil === null) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) setCooldownUntil(null);
    }, 500);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  const cooldownRemaining =
    cooldownUntil !== null && cooldownUntil > now
      ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      : 0;

  function reset(): void {
    setChallengeId(null);
    setBotDeepLink(null);
    setExpiresIn(null);
    setFullName('');
    setFullNameError(null);
    setFormError(null);
    setStep('phone');
  }

  async function handleCreate(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (pendingRef.current) return;
    const normalized = normalizeUzbekPhone(phoneInput);
    if (normalized === null) {
      setPhoneError(dict.validation.invalidPhone);
      return;
    }
    if (cooldownRemaining > 0) return;
    pendingRef.current = true;
    setPending('create');
    setPhoneError(null);
    setFormError(null);
    try {
      const result = await createTelegramChallenge({ phone: normalized }, callOptions);
      setChallengeId(result.challengeId);
      setBotDeepLink(result.botDeepLink);
      setExpiresIn(result.expiresIn);
      setStep('waiting');
    } catch (error) {
      if (isApiError(error) && error.status === 429 && error.retryAfterSeconds !== null && error.retryAfterSeconds > 0) {
        const current = Date.now();
        setNow(current);
        setCooldownUntil(current + error.retryAfterSeconds * 1000);
      }
      setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  async function completeChallenge(fullNameValue?: string): Promise<void> {
    if (challengeId === null) return;
    pendingRef.current = true;
    setPending('complete');
    setFormError(null);
    try {
      const tokens = await completeTelegramChallenge(
        { challengeId: challengeId!, ...(fullNameValue === undefined ? {} : { fullName: fullNameValue }) },
        callOptions,
      );
      reset();
      establishSession({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
      });
      router.replace(targetPath);
    } catch (error) {
      if (fullNameValue === undefined && isApiError(error) && error.status === 400 && error.code === 'VALIDATION_ERROR' && error.details.every((d) => d.field === 'fullName')) {
        setStep('fullName');
        setFullNameError(null);
        return;
      }
      if (fullNameValue !== undefined && isApiError(error) && error.status === 400) {
        setFormError(getLocalizedApiErrorMessage(error, locale));
        return;
      }
      if (isApiError(error) && error.code === 'AUTH_TELEGRAM_CONFLICT') {
        setFormError(t.conflict);
        setStep('phone');
        reset();
        return;
      }
      if (isApiError(error) && error.code === 'AUTH_CHALLENGE_EXPIRED') {
        setFormError(t.expired);
        return;
      }
      setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  useEffect(() => {
    if (step !== 'waiting' || challengeId === null) return;
    cancelledRef.current = false;
    const controller = new AbortController();
    let active = true;

    async function poll(): Promise<void> {
      while (active && !cancelledRef.current) {
        try {
          const result = await getTelegramChallengeStatus(challengeId!, {
            client,
            signal: controller.signal,
          });
          if (!active || cancelledRef.current) return;
          setExpiresIn(result.expiresIn);
          if (result.status === 'verified') {
            await completeChallenge();
            return;
          }
          if (result.status === 'expired') {
            setFormError(t.expired);
            return;
          }
          if (result.status === 'failed' || result.status === 'consumed') {
            setFormError(t.conflict);
            return;
          }
        } catch (error) {
          if (controller.signal.aborted) return;
          if (isApiError(error) && error.code === 'AUTH_CHALLENGE_EXPIRED') {
            setFormError(t.expired);
            return;
          }
          setFormError(isApiError(error) ? getLocalizedApiErrorMessage(error, locale) : dict.apiErrors.generic);
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
      }
    }

    void poll();
    return () => {
      active = false;
      cancelledRef.current = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, challengeId]);

  function handleCancel(): void {
    cancelledRef.current = true;
    reset();
  }

  const busy = pending !== null;

  return (
    <div className="app-shell">
      <AppHeader client={client} />
      <main className="app-main">
        <div className="app-container app-narrow">
          <section className="app-card" aria-labelledby="telegram-login-title">
            <h1 id="telegram-login-title" className="app-title">{t.title}</h1>
            <p className="app-description">{t.description}</p>

            {formError !== null && (
              <div className="app-notice-list">
                <Alert tone="danger">{formError}</Alert>
              </div>
            )}

            {step === 'phone' && (
              <form className="app-form" onSubmit={(e) => void handleCreate(e)} noValidate>
                <Field label={dict.auth.phoneLabel} hint={dict.auth.phoneHint} error={phoneError} required>
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneInput}
                    placeholder={dict.auth.phonePlaceholder}
                    disabled={busy}
                    onChange={(e) => {
                      setPhoneInput(formatUzbekPhoneInput(e.target.value));
                      if (phoneError !== null) setPhoneError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button type="submit" fullWidth loading={pending === 'create'} loadingLabel={dict.auth.requestingCode} disabled={busy || cooldownRemaining > 0}>
                    {pending === 'create' ? dict.auth.requestingCode : dict.auth.requestCode}
                  </Button>
                  {onBack !== undefined && (
                    <Button variant="ghost" onClick={onBack} disabled={busy}>{dict.auth.changePhone}</Button>
                  )}
                  {cooldownRemaining > 0 && (
                    <p className="app-hint" role="status">{fillTemplate(dict.auth.resendCooldown, { seconds: cooldownRemaining })}</p>
                  )}
                </div>
              </form>
            )}

            {step === 'waiting' && (
              <div className="app-form">
                <Alert tone="info">{t.waiting}</Alert>
                {expiresIn !== null && (
                  <p className="app-hint" role="status">{fillTemplate(dict.auth.codeExpiresIn, { seconds: expiresIn })}</p>
                )}
                <p className="app-hint">{t.waitingHint}</p>
                {botDeepLink !== null && (
                  <Button fullWidth onClick={() => window.open(botDeepLink, '_blank', 'noopener,noreferrer')}>
                    {t.openTelegram}
                  </Button>
                )}
                {pending === 'complete' && <LoadingIndicator inline label={dict.auth.completingRegistration} />}
                <div className="app-actions">
                  <Button variant="ghost" onClick={handleCancel} disabled={busy}>{t.cancel}</Button>
                  <Button variant="secondary" onClick={() => void handleCreate()} disabled={busy || cooldownRemaining > 0}>{t.retry}</Button>
                </div>
              </div>
            )}

            {step === 'fullName' && (
              <form className="app-form" onSubmit={(e) => { e.preventDefault(); void completeChallenge(fullName.trim()); }} noValidate>
                <Alert tone="info" title={dict.auth.newAccountTitle}>{dict.auth.newAccountDescription}</Alert>
                <Field label={dict.auth.fullNameLabel} error={fullNameError} required>
                  <Input
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    placeholder={dict.auth.fullNamePlaceholder}
                    disabled={busy}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fullNameError !== null) setFullNameError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button type="submit" fullWidth loading={pending === 'complete'} loadingLabel={dict.auth.completingRegistration} disabled={busy}>
                    {pending === 'complete' ? dict.auth.completingRegistration : dict.auth.completeRegistration}
                  </Button>
                  <Button variant="ghost" onClick={handleCancel} disabled={busy}>{t.cancel}</Button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
