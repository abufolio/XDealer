import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from './cn';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  readonly invalid?: boolean | undefined;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, invalid = false, 'aria-invalid': ariaInvalid, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn('ui-select', invalid && 'is-invalid', className)}
      aria-invalid={invalid ? true : ariaInvalid}
      {...rest}
    >
      {children}
    </select>
  );
});
