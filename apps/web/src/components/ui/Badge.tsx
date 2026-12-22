import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'copper';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  readonly tone?: BadgeTone | undefined;
}

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: 'badge-neutral',
  info: 'badge-blue',
  success: 'badge-green',
  warning: 'ui-badge-warning',
  danger: 'ui-badge-danger',
  copper: 'ui-badge-copper',
};

export function Badge({ tone = 'neutral', className, children, ...rest }: BadgeProps) {
  return (
    <span className={cn('badge', TONE_CLASS[tone], className)} {...rest}>
      {children}
    </span>
  );
}
