import { Button } from './Button';
import { cn } from './cn';

export interface PaginationLabels {
  readonly navigation: string;
  readonly previous: string;
  readonly next: string;
  readonly page: (page: number, totalPages: number) => string;
}

export interface PaginationProps {
  readonly page: number;
  readonly totalPages: number;
  readonly onPageChange: (page: number) => void;
  readonly labels: PaginationLabels;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
  labels,
  disabled = false,
  className,
}: PaginationProps) {
  if (!Number.isFinite(totalPages) || totalPages < 1) {
    return null;
  }
  const total = Math.floor(totalPages);
  const current = Math.min(Math.max(1, Math.floor(page)), total);
  const onFirst = current <= 1;
  const onLast = current >= total;

  return (
    <nav className={cn('ui-pagination', className)} aria-label={labels.navigation}>
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || onFirst}
        onClick={() => onPageChange(current - 1)}
      >
        <span aria-hidden="true">←</span>
        {labels.previous}
      </Button>
      <span className="ui-pagination-status" aria-live="polite">
        {labels.page(current, total)}
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={disabled || onLast}
        onClick={() => onPageChange(current + 1)}
      >
        {labels.next}
        <span aria-hidden="true">→</span>
      </Button>
    </nav>
  );
}
