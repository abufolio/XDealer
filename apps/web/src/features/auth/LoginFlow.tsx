'use client';

import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';

import { AppHeader } from '../../components/app/AppHeader';
import { Alert, Button, Field, Input, LoadingIndicator } from '../../components/ui';
import {
  completeRegistration,
  requestOtp,
  verifyOtp,
  type IssuedTokens,
} from '../../lib/api/auth';
import type { ApiClient, ApiMethodOptions } from '../../lib/api/client';
import { getLocalizedApiErrorMessage } from '../../lib/api/error-messages';
import { isApiError } from '../../lib/api/errors';
import {
  formatUzbekPhoneInput,
  normalizeUzbekPhone,
} from '../../lib/auth/phone';
import { validateReturnPath } from '../../lib/auth/return-path';
import {
  clearLogoutFailure,
  getLogoutFailureSnapshot,
  subscribeLogoutFailure,
} from '../../lib/auth/session-intent';
import { fillTemplate } from '../../messages';
import { useLocale } from '../../providers/LocaleProvider';
import { useSession } from '../../providers/SessionProvider';
import { OtpInput } from './OtpInput';
import { TelegramLoginFlow } from './TelegramLoginFlow';

type Step = 'phone' | 'otp' | 'fullName' | 'retry-complete';
type PendingAction = 'request' | 'verify' | 'complete' | null;

export interface LoginFlowProps {
  readonly client?: ApiClient | undefined;
  readonly initialReturnTo?: string | null | undefined;
  readonly initialReason?: string | null | undefined;
}

function hasOnlyFullNameDetails(error: { readonly details: readonly { readonly field: string }[] }): boolean {
  return error.details.every((detail) => detail.field === 'fullName');
}

/**
 * The backend returns 400 `VALIDATION_ERROR` when `/auth/complete` has no
 * fullName for a new user. Do not treat a generic 400, 422, or another
 * validation code as proof that fullName is required.
 */
function isMissingFullNameResponse(error: unknown): boolean {
  return (
    isApiError(error) &&
    error.status === 400 &&
    error.code === 'VALIDATION_ERROR' &&
    hasOnlyFullNameDetails(error)
  );
}

/**
 * Valid responses when fullName was supplied: the service returns
 * 400 `VALIDATION_ERROR`, and DTO validation returns 400 `VALIDATION_FAILED`
 * with a fullName detail.
 */
function isFullNameValidationError(error: unknown): boolean {
  if (!isApiError(error) || error.status !== 400) {
    return false;
  }
  if (error.code === 'VALIDATION_ERROR') {
    return hasOnlyFullNameDetails(error);
  }
  if (error.code === 'VALIDATION_FAILED') {
    return error.details.some((detail) => detail.field === 'fullName');
  }
  return false;
}

function isGrantRejected(error: unknown): boolean {
  return isApiError(error) && error.status === 401;
}

export function LoginFlow({
  client,
  initialReturnTo,
  initialReason,
}: LoginFlowProps) {
  const router = useRouter();
  const { locale, dict } = useLocale();
  const { session, establishSession } = useSession();
  const logoutFailed = useSyncExternalStore(
    subscribeLogoutFailure,
    getLogoutFailureSnapshot,
    getLogoutFailureSnapshot,
  );

  const [step, setStep] = useState<Step>('phone');
  const [authMethod, setAuthMethod] = useState<'sms' | 'telegram'>('sms');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpPhone, setOtpPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [grant, setGrant] = useState<string | null>(null);
  const [expiresIn, setExpiresIn] = useState<number | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [pending, setPending] = useState<PendingAction>(null);
  const pendingRef = useRef(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const callOptions: ApiMethodOptions | undefined =
    client !== undefined ? { client } : undefined;
  const targetPath = validateReturnPath(initialReturnTo) ?? '/select-company';
  const navigatedRef = useRef(false);

  useEffect(() => {
    return () => {
      clearLogoutFailure();
    };
  }, []);

  useEffect(() => {
    if (session.accessToken !== null && !navigatedRef.current) {
      navigatedRef.current = true;
      router.replace(targetPath);
    }
  }, [router, session.accessToken, targetPath]);

  useEffect(() => {
    if (cooldownUntil === null) {
      return;
    }
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= cooldownUntil) {
        setCooldownUntil(null);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  const cooldownRemaining =
    cooldownUntil !== null && cooldownUntil > now
      ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      : 0;

  function errorMessage(error: unknown): string {
    return isApiError(error)
      ? getLocalizedApiErrorMessage(error, locale)
      : dict.apiErrors.generic;
  }

  function clearTransientState(): void {
    setGrant(null);
    setCode('');
    setCodeError(null);
    setOtpPhone(null);
    setExpiresIn(null);
    setFullName('');
    setFullNameError(null);
  }

  function resetToPhone(message: string | null = null): void {
    clearTransientState();
    setStep('phone');
    setCooldownUntil(null);
    setFormError(message);
    setPhoneError(null);
  }

  async function sendOtp(normalizedPhone: string): Promise<void> {
    if (pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPending('request');
    setPhoneError(null);
    setFormError(null);
    try {
      const result = await requestOtp({ phone: normalizedPhone }, callOptions);
      setOtpPhone(normalizedPhone);
      setExpiresIn(result.expiresIn);
      setCode('');
      setCodeError(null);
      setStep('otp');
    } catch (error) {
      if (
        isApiError(error) &&
        error.status === 429 &&
        error.retryAfterSeconds !== null &&
        error.retryAfterSeconds > 0
      ) {
        const current = Date.now();
        setNow(current);
        setCooldownUntil(current + error.retryAfterSeconds * 1000);
      }
      setFormError(errorMessage(error));
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  function handlePhoneSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (pendingRef.current) {
      return;
    }
    const normalized = normalizeUzbekPhone(phoneInput);
    if (normalized === null) {
      setPhoneError(dict.validation.invalidPhone);
      return;
    }
    if (cooldownRemaining > 0) {
      return;
    }
    void sendOtp(normalized);
  }

  function handleResend(): void {
    if (otpPhone === null || pendingRef.current || cooldownRemaining > 0) {
      return;
    }
    void sendOtp(otpPhone);
  }

  async function completeGrant(
    grantValue: string,
    fullNameValue?: string,
  ): Promise<void> {
    setPending('complete');
    setFormError(null);
    try {
      const tokens: IssuedTokens = await completeRegistration(
        {
          grant: grantValue,
          ...(fullNameValue === undefined ? {} : { fullName: fullNameValue }),
        },
        callOptions,
      );
      clearTransientState();
      setStep('phone');
      establishSession({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
      });
    } catch (error) {
      if (fullNameValue === undefined && isMissingFullNameResponse(error)) {
        setStep('fullName');
        setFullNameError(null);
        return;
      }
      if (fullNameValue !== undefined && isFullNameValidationError(error)) {
        setFormError(getLocalizedApiErrorMessage(isApiError(error) ? error : { code: 'VALIDATION_ERROR', status: 400 }, locale));
        return;
      }
      if (isGrantRejected(error)) {
        resetToPhone(dict.auth.grantExpired);
        return;
      }
      setFormError(errorMessage(error));
      if (fullNameValue === undefined) {
        setStep('retry-complete');
      }
    }
  }

  async function handleVerifySubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pendingRef.current) {
      return;
    }
    if (otpPhone === null) {
      resetToPhone();
      return;
    }
    if (!/^[0-9]{6}$/.test(code)) {
      setCodeError(dict.validation.invalidOtp);
      return;
    }
    setCodeError(null);
    setFormError(null);
    pendingRef.current = true;
    setPending('verify');
    try {
      const result = await verifyOtp(
        { phone: otpPhone, code },
        callOptions,
      );
      setGrant(result.grant);
      setCode('');
      await completeGrant(result.grant);
    } catch (error) {
      if (isApiError(error) && (error.code === 'AUTH_INVALID_OTP' || error.status === 400)) {
        setCodeError(dict.apiErrors.invalidOtp);
      }
      setFormError(errorMessage(error));
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  async function handleFullNameSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (pendingRef.current) {
      return;
    }
    if (grant === null) {
      resetToPhone(dict.auth.grantExpired);
      return;
    }
    const trimmed = fullName.trim();
    if (trimmed.length === 0) {
      setFullNameError(dict.auth.fullNameRequired);
      return;
    }
    if (trimmed.length > 150) {
      setFullNameError(dict.auth.fullNameTooLong);
      return;
    }
    setFullNameError(null);
    setFormError(null);
    pendingRef.current = true;
    setPending('complete');
    try {
      await completeGrant(grant, trimmed);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  async function handleRetryComplete(): Promise<void> {
    if (grant === null || pendingRef.current) {
      return;
    }
    pendingRef.current = true;
    setPending('complete');
    try {
      await completeGrant(grant);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  function handleChangePhone(): void {
    if (pendingRef.current) {
      return;
    }
    resetToPhone();
  }

  let reasonNotice: ReactNode = null;
  if (logoutFailed || initialReason === 'logout-failed') {
    reasonNotice = <Alert tone="warning">{dict.auth.logoutFailed}</Alert>;
  } else if (initialReason === 'session-expired') {
    reasonNotice = (
      <Alert tone="danger" title={dict.session.expiredTitle}>
        {dict.session.expiredDescription}
      </Alert>
    );
  } else if (initialReason === 'logged-out') {
    reasonNotice = <Alert tone="success">{dict.auth.logoutSuccess}</Alert>;
  }

  const busy = pending !== null;

  if (authMethod === 'telegram') {
    return (
      <TelegramLoginFlow
        client={client}
        initialReturnTo={initialReturnTo}
        onBack={() => setAuthMethod('sms')}
      />
    );
  }

  return (
    <div className="app-shell">
      <AppHeader client={client} />
      <main className="app-main">
        <div className="app-container app-narrow">
          <section className="app-card" aria-labelledby="login-title">
            <h1 id="login-title" className="app-title">
              {dict.auth.title}
            </h1>
            <p className="app-description">{dict.auth.description}</p>

            <div className="app-notice-list">
              {reasonNotice}
              <Alert tone="info">{dict.session.localOnlyNotice}</Alert>
            </div>

            {formError !== null && (
              <div className="app-notice-list">
                <Alert tone="danger">{formError}</Alert>
              </div>
            )}

            {step === 'phone' && (
              <form className="app-form" onSubmit={handlePhoneSubmit} noValidate>
                <Field
                  label={dict.auth.phoneLabel}
                  hint={dict.auth.phoneHint}
                  error={phoneError}
                  required
                >
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneInput}
                    placeholder={dict.auth.phonePlaceholder}
                    disabled={busy}
                    onChange={(event) => {
                      setPhoneInput(formatUzbekPhoneInput(event.target.value));
                      if (phoneError !== null) setPhoneError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button
                    type="submit"
                    fullWidth
                    loading={pending === 'request'}
                    loadingLabel={dict.auth.requestingCode}
                    disabled={busy || cooldownRemaining > 0}
                  >
                    {pending === 'request' ? dict.auth.requestingCode : dict.auth.requestCode}
                  </Button>
                  {cooldownRemaining > 0 && (
                    <p className="app-hint" role="status">
                      {fillTemplate(dict.auth.resendCooldown, { seconds: cooldownRemaining })}
                    </p>
                  )}
                </div>
                <Button variant="secondary" fullWidth onClick={() => setAuthMethod('telegram')} disabled={busy}>
                  {dict.telegramAuth.title}
                </Button>
              </form>
            )}

            {step === 'otp' && (
              <form className="app-form" onSubmit={handleVerifySubmit} noValidate>
                <Alert tone="info">{dict.auth.codeSent}</Alert>
                {expiresIn !== null && (
                  <p className="app-hint" role="status">
                    {fillTemplate(dict.auth.codeExpiresIn, { seconds: expiresIn })}
                  </p>
                )}
                <fieldset className="otp-field">
                  <legend className="ui-field-label">
                    {dict.auth.codeLabel}
                    <span className="ui-field-required" aria-hidden="true"> *</span>
                  </legend>
                  <OtpInput
                    value={code}
                    onChange={(next) => {
                      setCode(next);
                      if (codeError !== null) setCodeError(null);
                    }}
                    label={dict.auth.otpGroupLabel}
                    digitLabel={(index) =>
                      fillTemplate(dict.auth.otpDigitLabel, { index })
                    }
                    disabled={busy}
                    invalid={codeError !== null}
                  />
                  <p className="ui-field-hint">{dict.auth.codeHint}</p>
                  {codeError !== null && (
                    <p className="ui-field-error" role="alert">
                      {codeError}
                    </p>
                  )}
                </fieldset>
                <div className="app-stack">
                  <Button
                    type="submit"
                    fullWidth
                    loading={pending === 'verify' || pending === 'complete'}
                    loadingLabel={
                      pending === 'complete'
                        ? dict.auth.checkingAccount
                        : dict.auth.verifyingCode
                    }
                    disabled={busy}
                  >
                    {pending === 'verify' || pending === 'complete'
                      ? dict.auth.checkingAccount
                      : dict.auth.verifyCode}
                  </Button>
                  <div className="app-actions">
                    <Button
                      variant="secondary"
                      onClick={handleResend}
                      loading={pending === 'request'}
                      loadingLabel={dict.auth.resendingCode}
                      disabled={busy || cooldownRemaining > 0}
                    >
                      {dict.auth.resendCode}
                    </Button>
                    <Button variant="ghost" onClick={handleChangePhone} disabled={busy}>
                      {dict.auth.changePhone}
                    </Button>
                  </div>
                  {cooldownRemaining > 0 && (
                    <p className="app-hint" role="status">
                      {fillTemplate(dict.auth.resendCooldown, { seconds: cooldownRemaining })}
                    </p>
                  )}
                </div>
              </form>
            )}

            {step === 'fullName' && (
              <form className="app-form" onSubmit={handleFullNameSubmit} noValidate>
                <Alert tone="info" title={dict.auth.newAccountTitle}>
                  {dict.auth.newAccountDescription}
                </Alert>
                <Field
                  label={dict.auth.fullNameLabel}
                  error={fullNameError}
                  required
                >
                  <Input
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    placeholder={dict.auth.fullNamePlaceholder}
                    disabled={busy}
                    onChange={(event) => {
                      setFullName(event.target.value);
                      if (fullNameError !== null) setFullNameError(null);
                    }}
                  />
                </Field>
                <div className="app-stack">
                  <Button
                    type="submit"
                    fullWidth
                    loading={pending === 'complete'}
                    loadingLabel={dict.auth.completingRegistration}
                    disabled={busy}
                  >
                    {pending === 'complete'
                      ? dict.auth.completingRegistration
                      : dict.auth.completeRegistration}
                  </Button>
                  <div className="app-actions">
                    <Button variant="ghost" onClick={handleChangePhone} disabled={busy}>
                      {dict.auth.changePhone}
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {step === 'retry-complete' && (
              <div className="app-form">
                <Alert tone="danger" title={dict.auth.completeFailed}>
                  {formError ?? dict.apiErrors.generic}
                </Alert>
                <div className="app-actions">
                  <Button
                    onClick={() => void handleRetryComplete()}
                    loading={pending === 'complete'}
                    loadingLabel={dict.auth.completingRegistration}
                    disabled={busy}
                  >
                    {dict.auth.retryComplete}
                  </Button>
                  <Button variant="ghost" onClick={handleChangePhone} disabled={busy}>
                    {dict.auth.changePhone}
                  </Button>
                </div>
              </div>
            )}

            {pending === 'complete' && step === 'fullName' && (
              <p className="app-hint">
                <LoadingIndicator
                  inline
                  label={dict.auth.completingRegistration}
                />
              </p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
