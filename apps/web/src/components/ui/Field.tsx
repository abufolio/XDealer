import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from './cn';

interface FieldControlProps {
  id?: string | undefined;
  required?: boolean | undefined;
  'aria-invalid'?: boolean | 'false' | 'true' | 'grammar' | 'spelling' | undefined;
  'aria-describedby'?: string | undefined;
}

export interface FieldProps {
  readonly id?: string | undefined;
  readonly label: ReactNode;
  readonly hint?: ReactNode | undefined;
  readonly error?: ReactNode | undefined;
  readonly required?: boolean | undefined;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}

export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: FieldProps) {
  const generatedId = useId();
  const onlyChild =
    Children.count(children) === 1 && isValidElement<FieldControlProps>(children)
      ? (children as ReactElement<FieldControlProps>)
      : null;
  const childId = onlyChild?.props.id;
  const controlId =
    typeof childId === 'string' && childId.length > 0 ? childId : (id ?? generatedId);
  const hintId = hint !== undefined && hint !== null ? `${controlId}-hint` : null;
  const errorId = error !== undefined && error !== null ? `${controlId}-error` : null;
  const describedBy =
    [hintId, errorId].filter((value): value is string => value !== null).join(' ') || undefined;

  let control: ReactNode = children;
  if (onlyChild !== null) {
    const existingDescribedBy = onlyChild.props['aria-describedby'];
    const mergedDescribedBy =
      [existingDescribedBy, describedBy]
        .filter((value): value is string => typeof value === 'string' && value.length > 0)
        .join(' ') || undefined;
    const nextProps: Partial<FieldControlProps> = {
      id: controlId,
      'aria-describedby': mergedDescribedBy,
    };
    if (required) {
      nextProps.required = true;
    }
    if (error !== undefined && error !== null) {
      nextProps['aria-invalid'] = true;
    }
    control = cloneElement(onlyChild, nextProps);
  }

  return (
    <div className={cn('ui-field', className)}>
      <label className="ui-field-label" htmlFor={controlId}>
        {label}
        {required && (
          <span className="ui-field-required" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </label>
      {control}
      {hint !== undefined && hint !== null && (
        <p id={hintId ?? undefined} className="ui-field-hint">
          {hint}
        </p>
      )}
      {error !== undefined && error !== null && (
        <p id={errorId ?? undefined} className="ui-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
