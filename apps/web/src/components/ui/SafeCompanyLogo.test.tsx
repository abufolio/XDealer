import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SafeCompanyLogo } from './index';
import { logoInitialsTone } from './SafeCompanyLogo';

describe('SafeCompanyLogo', () => {
  it('renders an approved URL with fixed sizing and no-referrer policy', () => {
    const { container } = render(
      <SafeCompanyLogo
        src="https://cdn.example.test/logos/dealer.png"
        label="Sintetik diler logotipi"
        size="lg"
      />,
    );

    const image = screen.getByRole('img', { name: 'Sintetik diler logotipi' });
    expect(image).toHaveAttribute('src', 'https://cdn.example.test/logos/dealer.png');
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(container.querySelector('.ui-company-logo-lg')).not.toBeNull();
    expect(container.querySelector('.ui-company-logo')).toHaveAttribute('data-state', 'image');
  });

  it('renders a neutral placeholder for null and missing logos', () => {
    const { rerender, container } = render(
      <SafeCompanyLogo src={null} label="Logotip yo‘q" />,
    );
    expect(screen.getByRole('img', { name: 'Logotip yo‘q' })).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.ui-company-logo')).toHaveAttribute('data-state', 'placeholder');

    rerender(<SafeCompanyLogo src={undefined} label="Logotip yo‘q" />);
    expect(container.querySelector('img')).toBeNull();
  });

  it('rejects unsafe URL schemes without making an image request', () => {
    for (const src of [
      'javascript:alert(1)',
      'data:image/svg+xml,<svg></svg>',
      'file:///etc/passwd',
      'blob:https://xdealer.test/1',
      '//evil.example.test/logo.png',
    ]) {
      const { container, unmount } = render(
        <SafeCompanyLogo src={src} label="Xavfsiz logotip" />,
      );
      expect(container.querySelector('img')).toBeNull();
      expect(screen.getByRole('img', { name: 'Xavfsiz logotip' })).toBeInTheDocument();
      unmount();
    }
  });

  it('falls back once after a broken image load and does not retry in a loop', () => {
    const { container } = render(
      <SafeCompanyLogo
        src="https://cdn.example.test/logos/broken.png"
        label="Buzilgan logotip"
      />,
    );
    const image = screen.getByRole('img', { name: 'Buzilgan logotip' });
    fireEvent.error(image);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Buzilgan logotip' })).toBeInTheDocument();
    expect(container.querySelector('.ui-company-logo')).toHaveAttribute('data-state', 'placeholder');
  });

  it('renders company initials for missing, empty and broken logos', () => {
    const { container, rerender } = render(
      <SafeCompanyLogo src={null} label="Alpha Dealer logotipi" initials="AD" />,
    );
    expect(screen.getByText('AD')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();

    rerender(<SafeCompanyLogo src="" label="Alpha Dealer logotipi" initials="AD" />);
    expect(screen.getByText('AD')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();

    rerender(
      <SafeCompanyLogo
        src="https://cdn.example.test/logos/broken.png"
        label="Alpha Dealer logotipi"
        initials="AD"
      />,
    );
    const image = screen.getByRole('img', { name: 'Alpha Dealer logotipi' });
    fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('AD')).toBeInTheDocument();
  });

  it('shows initials while a slow logo is still loading and reveals the image on load', () => {
    const { container } = render(
      <SafeCompanyLogo
        src="https://cdn.example.test/logos/slow.png"
        label="Beta Savdo logotipi"
        initials="BS"
      />,
    );
    expect(screen.getByText('BS')).toBeInTheDocument();
    const image = screen.getByRole('img', { name: 'Beta Savdo logotipi' });
    expect(image).toHaveClass('is-loading');
    fireEvent.load(image);
    expect(container.querySelector('.ui-company-logo-image')).not.toHaveClass('is-loading');
    expect(screen.queryByText('BS')).not.toBeInTheDocument();
  });

  it('still rejects unsafe schemes when initials are provided', () => {
    const { container } = render(
      <SafeCompanyLogo src="javascript:alert(1)" label="Xavfsiz" initials="ХД" />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('ХД')).toBeInTheDocument();
  });

  it('assigns a deterministic pastel tone from the initials', () => {
    expect(logoInitialsTone('AD')).toBe(logoInitialsTone('AD'));
    expect(logoInitialsTone('AD')).toBeGreaterThanOrEqual(0);
    expect(logoInitialsTone('AD')).toBeLessThan(6);
    const { container, rerender } = render(
      <SafeCompanyLogo src={null} label="Alpha Dealer logotipi" initials="AD" />,
    );
    const firstClass = container.querySelector('.ui-company-logo')?.className;
    expect(firstClass).toContain(`ui-company-logo-tone-${logoInitialsTone('AD')}`);
    rerender(<SafeCompanyLogo src={null} label="Yangi" initials="AD" />);
    expect(container.querySelector('.ui-company-logo')?.className).toBe(firstClass);
    rerender(<SafeCompanyLogo src={null} label="Logotip yo‘q" />);
    expect(container.querySelector('.ui-company-logo')?.className).not.toContain(
      'ui-company-logo-tone-',
    );
  });
});
