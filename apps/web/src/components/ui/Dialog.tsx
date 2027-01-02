'use client';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';

export interface DialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: ReactNode;
  readonly description?: ReactNode | undefined;
  readonly closeLabel: string;
  readonly children?: ReactNode | undefined;
  readonly footer?: ReactNode | undefined;
  readonly initialFocusRef?: RefObject<HTMLElement | null> | undefined;
  readonly className?: string | undefined;
  readonly backdropClassName?: string | undefined;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.hasAttribute('hidden') &&
      !element.hasAttribute('disabled'),
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  closeLabel,
  children,
  footer,
  initialFocusRef,
  className,
  backdropClassName,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const preferred = initialFocusRef?.current;
    if (preferred !== null && preferred !== undefined) {
      preferred.focus();
    } else {
      const panel = panelRef.current;
      if (panel !== null) {
        const focusable = getFocusable(panel);
        const first = focusable[0];
        if (first !== undefined) {
          first.focus();
        } else {
          panel.focus();
        }
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const panel = panelRef.current;
      if (panel === null) {
        return;
      }
      const focusable = getFocusable(panel);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !(active instanceof Node && panel.contains(active))) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !(active instanceof Node && panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused !== null && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, [open, initialFocusRef]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className={cn('ui-dialog-backdrop', backdropClassName)}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          // Avoid the browser moving focus to body before the cleanup restores
          // focus to the element that opened the dialog.
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description !== undefined && description !== null ? descriptionId : undefined}
        tabIndex={-1}
        className={cn('ui-dialog', className)}
      >
        <div className="ui-dialog-header">
          <h2 id={titleId} className="ui-dialog-title">
            {title}
          </h2>
          <button
            type="button"
            className="ui-dialog-close"
            onClick={onClose}
            aria-label={closeLabel}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        {description !== undefined && description !== null && (
          <p id={descriptionId} className="ui-dialog-description">
            {description}
          </p>
        )}
        {children !== undefined && children !== null && (
          <div className="ui-dialog-body">{children}</div>
        )}
        {footer !== undefined && footer !== null && (
          <div className="ui-dialog-footer">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
