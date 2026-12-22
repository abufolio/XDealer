import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingIndicator,
  Pagination,
  Select,
  Skeleton,
} from './index';

describe('shared UI primitives', () => {
  it('renders Button with safe default type, disabled loading state, and spinner', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<Button onClick={onClick}>Saqlash</Button>);
    const button = screen.getByRole('button', { name: 'Saqlash' });
    expect(button).toHaveAttribute('type', 'button');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} loading loadingLabel="Saqlanmoqda">
        Saqlash
      </Button>,
    );
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Saqlanmoqda')).toHaveClass('sr-only');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('connects Field label, hint, and error to a single input', () => {
    render(
      <Field id="price" label="Narx" hint="O‘nlik son" error="Narx noto‘g‘ri" required>
        <Input placeholder="12500.00" />
      </Field>,
    );

    const input = screen.getByLabelText(/Narx/);
    expect(input).toHaveAttribute('id', 'price');
    expect(input).toHaveAttribute('aria-describedby', 'price-hint price-error');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toBeRequired();
    expect(input).toHaveAccessibleDescription('O‘nlik son Narx noto‘g‘ri');
    expect(screen.getByText('Narx noto‘g‘ri')).toHaveAttribute('role', 'alert');
  });

  it('supports Select validation state and label association', () => {
    render(
      <Field id="unit" label="Birlik" error="Birlikni tanlang">
        <Select defaultValue="">
          <option value="">Tanlang</option>
          <option value="piece">dona</option>
        </Select>
      </Field>,
    );

    const select = screen.getByLabelText('Birlik');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAccessibleDescription('Birlikni tanlang');
  });

  it('renders Badge tones, alerts with appropriate live roles, and skeleton hidden from assistive tech', () => {
    const { container } = render(
      <>
        <Badge tone="warning">Yangilash kerak</Badge>
        <Alert tone="danger" title="Xatolik">
          Qayta urinib ko‘ring
        </Alert>
        <Alert tone="info">Ma’lumot</Alert>
        <Skeleton width={120} height={20} />
      </>,
    );

    expect(screen.getByText('Yangilash kerak')).toHaveClass('badge', 'ui-badge-warning');
    expect(screen.getByText('Qayta urinib ko‘ring').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Ma’lumot');
    const skeleton = container.querySelector('.ui-skeleton');
    expect(skeleton).not.toBeNull();
    expect(skeleton).toHaveAttribute('aria-hidden', 'true');
    expect(skeleton).toHaveStyle({ width: '120px', height: '20px' });
  });

  it('renders empty, error, and loading states with localized labels', () => {
    render(
      <>
        <EmptyState title="Takliflar yo‘q" description="Hozircha bo‘sh" />
        <ErrorState title="Xatolik" description="Qayta urinib ko‘ring" />
        <LoadingIndicator label="Yuklanmoqda…" />
      </>,
    );

    expect(screen.getByText('Takliflar yo‘q')).toHaveClass('ui-state-title');
    expect(screen.getByText('Xatolik').closest('[role="alert"]')).not.toBeNull();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Yuklanmoqda…');
    expect(status.querySelector('.ui-spinner')).not.toBeNull();
  });

  it('moves through pages with disabled boundary controls and localized status', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const labels = {
      navigation: 'Sahifalar',
      previous: 'Oldingi',
      next: 'Keyingi',
      page: (page: number, totalPages: number) => `${page} / ${totalPages}`,
    };
    const { rerender } = render(
      <Pagination page={2} totalPages={3} onPageChange={onPageChange} labels={labels} />,
    );
    expect(screen.getByRole('navigation', { name: 'Sahifalar' })).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Oldingi/ }));
    await user.click(screen.getByRole('button', { name: /Keyingi/ }));
    expect(onPageChange).toHaveBeenNthCalledWith(1, 1);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 3);

    rerender(
      <Pagination page={1} totalPages={3} onPageChange={onPageChange} labels={labels} disabled />,
    );
    expect(screen.getByRole('button', { name: /Oldingi/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Keyingi/ })).toBeDisabled();

    rerender(<Pagination page={1} totalPages={0} onPageChange={onPageChange} labels={labels} />);
    expect(screen.queryByRole('navigation', { name: 'Sahifalar' })).not.toBeInTheDocument();
  });
});

describe('Dialog focus and keyboard behavior', () => {
  function DialogHarness({ onClose }: { readonly onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Ochish
        </button>
        <Dialog
          open={open}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          title="Taklifni tasdiqlash"
          description="Narx haqiqatan ham dolzarbmi?"
          closeLabel="Yopish"
          initialFocusRef={inputRef}
          footer={<button type="button">Saqlash</button>}
        >
          <label htmlFor="dialog-name">Izoh</label>
          <input id="dialog-name" ref={inputRef} />
        </Dialog>
      </>
    );
  }

  it('sets initial focus, handles Escape, and restores focus to the opener', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);

    const opener = screen.getByRole('button', { name: 'Ochish' });
    await user.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Taklifni tasdiqlash' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Narx haqiqatan ham dolzarbmi?');
    await waitFor(() => expect(screen.getByLabelText('Izoh')).toHaveFocus());
    expect(document.body.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('traps Tab and Shift+Tab within the dialog', async () => {
    const user = userEvent.setup();
    function TrapHarness() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Fokus"
          closeLabel="Yopish"
          footer={<button type="button">Saqlash</button>}
        >
          <p>Kontent</p>
        </Dialog>
      );
    }
    render(<TrapHarness />);

    const closeButton = screen.getByRole('button', { name: 'Yopish' });
    const footerButton = screen.getByRole('button', { name: 'Saqlash' });
    expect(closeButton).toHaveFocus();

    await user.tab({ shift: true });
    expect(footerButton).toHaveFocus();

    await user.tab();
    expect(closeButton).toHaveFocus();

    await user.click(closeButton);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('closes when the backdrop is clicked but not when the panel is clicked', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Oyna" closeLabel="Yopish">
        <p>Panel kontenti</p>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    await user.click(dialog);
    expect(onClose).not.toHaveBeenCalled();

    const backdrop = dialog.parentElement;
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
