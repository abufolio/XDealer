'use client';

import { useState } from 'react';
import { cn } from './cn';

export type SafeCompanyLogoSize = 'sm' | 'md' | 'lg';

export interface SafeCompanyLogoProps {
  /** Backend-provided, policy-checked logo URL. Null renders the placeholder. */
  readonly src: string | null | undefined;
  /** Accessible name for the logo image or placeholder. */
  readonly label: string;
  /**
   * Optional company initials shown when no usable logo exists (null, empty,
   * invalid URL, failed load, or while a slow image is still loading).
   */
  readonly initials?: string | undefined;
  readonly size?: SafeCompanyLogoSize | undefined;
  readonly className?: string | undefined;
}

function isRenderableLogoSrc(value: string | null | undefined): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (trimmed === '' || /[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return false;
  }
  // Defensive scheme check only. Host allowlisting remains backend policy.
  return /^https?:\/\/[^/]+/i.test(trimmed);
}

function normaliseInitials(value: string | undefined): string {
  if (typeof value !== 'string') {
    return '';
  }
  const compact = value.trim();
  return compact === '' ? '' : compact.slice(0, 3);
}

const PALETTE_COUNT = 6;

/** Deterministic pastel tone for initials; same initials always get the same tone. */
export function logoInitialsTone(initials: string): number {
  let hash = 0;
  for (const char of Array.from(initials)) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973;
  }
  return hash % PALETTE_COUNT;
}

function LogoPlaceholder({ label, initials }: Readonly<{ label: string; initials: string }>) {
  return (
    <span role="img" aria-label={label} className="ui-company-logo-placeholder">
      {initials !== '' ? (
        <span className="ui-company-logo-initials" aria-hidden="true">
          {initials}
        </span>
      ) : (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M4 21V8.5L12 4l8 4.5V21" />
          <path d="M9 21v-6h6v6" />
          <path d="M3 21h18" />
        </svg>
      )}
    </span>
  );
}

/**
 * Safe presentation for already-approved company logo URLs.
 *
 * It never performs host allowlisting itself. It renders a neutral placeholder
 * for null or invalid input and switches to the placeholder after one failed
 * image load. The failed URL is remembered, so there is no retry loop.
 *
 * When `initials` are provided they are shown while no usable image exists,
 * including during slow image loading, so the logo box is never an empty square.
 */
export function SafeCompanyLogo({
  src,
  label,
  initials,
  size = 'md',
  className,
}: SafeCompanyLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const renderable = isRenderableLogoSrc(src) ? src.trim() : null;
  const showImage = renderable !== null && failedSrc !== renderable;
  const isLoaded = renderable !== null && loadedSrc === renderable;
  const displayInitials = normaliseInitials(initials);
  const toneClass =
    displayInitials === '' ? undefined : `ui-company-logo-tone-${logoInitialsTone(displayInitials)}`;

  return (
    <span
      className={cn('ui-company-logo', `ui-company-logo-${size}`, toneClass, className)}
      data-state={showImage ? 'image' : 'placeholder'}
    >
      {showImage ? (
        <>
          {displayInitials !== '' && !isLoaded && (
            <span
              className="ui-company-logo-initials ui-company-logo-initials-loading"
              aria-hidden="true"
            >
              {displayInitials}
            </span>
          )}
          <img
            className={cn('ui-company-logo-image', !isLoaded && 'is-loading')}
            src={renderable}
            alt={label}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedSrc(renderable)}
            onError={() => setFailedSrc(renderable)}
          />
        </>
      ) : (
        <LogoPlaceholder label={label} initials={displayInitials} />
      )}
    </span>
  );
}
