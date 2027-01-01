import type { ReactNode } from 'react';

export interface AdminPageHeaderProps {
  readonly title: ReactNode;
  readonly description?: ReactNode | undefined;
}

export function AdminPageHeader({ title, description }: AdminPageHeaderProps) {
  return (
    <header className="admin-page-header">
      <h1 className="admin-page-title">{title}</h1>
      {description !== undefined && description !== null && (
        <p className="admin-page-description">{description}</p>
      )}
    </header>
  );
}
