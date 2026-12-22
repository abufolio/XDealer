import type { ReactNode } from 'react';
import { cn } from './cn';

export interface EmptyStateProps {
  readonly title: ReactNode;
  readonly description?: ReactNode | undefined;
  readonly action?: ReactNode | undefined;
  readonly icon?: ReactNode | undefined;
  readonly className?: string | undefined;
}

export function EmptyState({ title, description, action, icon, className }: EmptyStateProps) {
  return (
    <div className={cn('ui-state', 'ui-empty-state', className)}>
      {icon !== undefined && icon !== null && (
        <div className="ui-state-icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <p className="ui-state-title">{title}</p>
      {description !== undefined && description !== null && (
        <p className="ui-state-description">{description}</p>
      )}
      {action !== undefined && action !== null && <div className="ui-state-action">{action}</div>}
    </div>
  );
}
