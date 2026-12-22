'use client';

import type { ChangeEvent, ClipboardEvent, KeyboardEvent } from 'react';
import { useRef } from 'react';

const OTP_LENGTH = 6;

export interface OtpInputProps {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly label: string;
  readonly digitLabel: (index: number) => string;
  readonly disabled?: boolean | undefined;
  readonly invalid?: boolean | undefined;
}

/**
 * Six single-digit inputs with auto-advance, arrow/backspace navigation, and
 * full-code paste. The value is controlled by the caller.
 */
export function OtpInput({
  value,
  onChange,
  label,
  digitLabel,
  disabled = false,
  invalid = false,
}: OtpInputProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, index) => value[index] ?? '');

  function focusIndex(index: number): void {
    const clamped = Math.min(Math.max(index, 0), OTP_LENGTH - 1);
    refs.current[clamped]?.focus();
  }

  function commit(nextDigits: readonly string[], focusAfter: number): void {
    const firstEmpty = nextDigits.findIndex((digit) => digit === '');
    const compact = (firstEmpty === -1 ? nextDigits : nextDigits.slice(0, firstEmpty)).join('');
    onChange(compact.replace(/\D/g, '').slice(0, OTP_LENGTH));
    focusIndex(focusAfter);
  }

  function handleChange(index: number, event: ChangeEvent<HTMLInputElement>): void {
    const raw = event.target.value.replace(/\D/g, '');
    const next = digits.slice();
    if (raw.length === 0) {
      next[index] = '';
      commit(next, index);
      return;
    }
    if (raw.length > 1) {
      let insertAt = index;
      for (const character of raw) {
        if (insertAt >= OTP_LENGTH) break;
        next[insertAt] = character;
        insertAt += 1;
      }
      commit(next, insertAt);
      return;
    }
    next[index] = raw;
    commit(next, index + 1);
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Backspace') {
      if (digits[index] !== '') {
        event.preventDefault();
        const next = digits.slice();
        next[index] = '';
        commit(next, index);
        return;
      }
      if (index > 0) {
        event.preventDefault();
        const next = digits.slice();
        next[index - 1] = '';
        commit(next, index - 1);
      }
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      focusIndex(index - 1);
      return;
    }
    if (event.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      event.preventDefault();
      focusIndex(index + 1);
    }
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>): void {
    const pasted = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
    if (pasted === '') {
      return;
    }
    event.preventDefault();
    const raw = pasted.slice(0, OTP_LENGTH);
    const start = raw.length === OTP_LENGTH ? 0 : index;
    const next = digits.slice();
    for (let offset = 0; offset < raw.length && start + offset < OTP_LENGTH; offset += 1) {
      next[start + offset] = raw[offset] ?? '';
    }
    commit(next, start + raw.length);
  }

  return (
    <div className="otp-inputs" role="group" aria-label={label}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element;
          }}
          className={invalid ? 'ui-input otp-digit is-invalid' : 'ui-input otp-digit'}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          value={digit}
          disabled={disabled}
          aria-label={digitLabel(index + 1)}
          aria-invalid={invalid ? true : undefined}
          onChange={(event) => handleChange(index, event)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={(event) => handlePaste(index, event)}
        />
      ))}
    </div>
  );
}
