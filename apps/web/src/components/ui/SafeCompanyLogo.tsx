'use client';

import { useState } from 'react';
import { cn } from './cn';

export type SafeCompanyLogoSize = 'sm' | 'md' | 'lg';

export interface SafeCompanyLogoProps {
  /** Backend-provided, policy-checked logo URL. Null renders the placeholder. */
  readonly src: string | null | undefined;
  /** Accessible name for the logo image or placeholder. */
  readonly label: string;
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

function LogoPlaceholder({ label }: Readonly<{ label: string }>) {
  return (
    <span role="img" aria-label={label} className="ui-company-logo-placeholder">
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
    </span>
  );
}

/**
 * Safe presentation for already-approved company logo URLs.
 *
 * It never performs host allowlisting itself. It renders a neutral placeholder
 * for null or invalid input and switches to the placeholder after one failed
 * image load. The failed URL is remembered, so there is no retry loop.
 */
export function SafeCompanyLogo({
  src,
  label,
  size = 'md',
  className,
}: SafeCompanyLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const renderable = isRenderableLogoSrc(src) ? src.trim() : null;
  const showImage = renderable !== null && failedSrc !== renderable;

  return (
    <span
      className={cn('ui-company-logo', `ui-company-logo-${size}`, className)}
      data-state={showImage ? 'image' : 'placeholder'}
    >
      {showImage ? (
        <img
          className="ui-company-logo-image"
          src={renderable}
          alt={label}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(renderable)}
        />
      ) : (
        <LogoPlaceholder label={label} />
      )}
    </span>
  );
}
