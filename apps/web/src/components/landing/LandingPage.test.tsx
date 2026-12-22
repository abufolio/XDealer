import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOCALE_STORAGE_KEY } from '../../lib/locale/types';
import { getDictionary } from '../../messages';
import { LocaleProvider } from '../../providers/LocaleProvider';
import LandingPage from './LandingPage';

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.lang = 'uz-Latn';
  vi.restoreAllMocks();
});

describe('landing page preservation', () => {
  it('keeps all sections, language switching, and demo-only contact behavior', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Landing must not call the production API in this milestone.'));

    render(
      <LocaleProvider>
        <LandingPage />
      </LocaleProvider>,
    );

    const sectionIds = [
      'home',
      'kategoriyalar',
      'katalog',
      'solishtirish',
      'aksiyalar',
      'dilerlar',
      'haqida',
      'afzalliklar',
      'dilerlar-uchun',
      'aloqa',
    ];
    for (const id of sectionIds) {
      expect(document.getElementById(id), `section #${id}`).not.toBeNull();
    }
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      getDictionary('uz').hero.title,
    );

    const ruButton = screen.getAllByRole('button', { name: 'RU' })[0];
    expect(ruButton).toBeDefined();
    await user.click(ruButton as HTMLElement);
    await waitFor(() => expect(document.documentElement.lang).toBe('ru'));
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      getDictionary('ru').hero.title,
    );

    const dealersSection = document.getElementById('dilerlar');
    expect(dealersSection).not.toBeNull();
    const ruDict = getDictionary('ru');
    const contactButton = within(dealersSection as HTMLElement).getAllByRole('button', {
      name: new RegExp(ruDict.dealers.contactCta),
    })[0];
    expect(contactButton).toBeDefined();
    await user.click(contactButton as HTMLElement);

    expect(await screen.findByText(ruDict.common.contactToast)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
