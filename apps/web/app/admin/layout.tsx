import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AdminApp } from '../../src/features/admin';
import '../../src/styles/admin.css';

export const metadata: Metadata = {
  title: 'Boshqaruv paneli — XDealer',
  description: 'XDealer administrator paneli.',
};

export default function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <AdminApp>{children}</AdminApp>;
}
