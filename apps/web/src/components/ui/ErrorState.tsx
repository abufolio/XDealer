import type { ReactNode } from 'react';
import { cn } from './cn';

export interface ErrorStateProps {
  readonly title: ReactNode;
  readonly description?: ReactNode | undefined;
  readonly action?: ReactNode | undefined;
  readonly className?: string | undefined;
}

export function ErrorState({ title, description, action, className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn('ui-state', 'ui-error-state', className)}>
      <p className="ui-state-title">{title}</p>
      {description !== undefined && description !== null && (
        <p className="ui-state-description">{description}</p>
      )}
      {action !== undefined && action !== null && <div className="ui-state-action">{action}</div>}
    </div>
  );
}
