import { cn } from './cn';

export type LoadingIndicatorSize = 'sm' | 'md' | 'lg';

export interface LoadingIndicatorProps {
  readonly label: string;
  readonly size?: LoadingIndicatorSize | undefined;
  readonly inline?: boolean | undefined;
  readonly className?: string | undefined;
}

export function LoadingIndicator({
  label,
  size = 'md',
  inline = false,
  className,
}: LoadingIndicatorProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn('ui-loading', inline && 'ui-loading-inline', className)}
    >
      <span
        className={cn('ui-spinner', size === 'sm' && 'ui-spinner-sm', size === 'lg' && 'ui-spinner-lg')}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
