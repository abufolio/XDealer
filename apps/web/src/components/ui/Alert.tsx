import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  readonly tone?: AlertTone | undefined;
  readonly title?: ReactNode | undefined;
}

export function Alert({
  tone = 'info',
  title,
  role,
  className,
  children,
  ...rest
}: AlertProps) {
  const resolvedRole = role ?? (tone === 'danger' || tone === 'warning' ? 'alert' : 'status');
  return (
    <div role={resolvedRole} className={cn('ui-alert', `ui-alert-${tone}`, className)} {...rest}>
      {title !== undefined && title !== null && <p className="ui-alert-title">{title}</p>}
      {children !== undefined && children !== null && (
        <div className="ui-alert-body">{children}</div>
      )}
    </div>
  );
}
