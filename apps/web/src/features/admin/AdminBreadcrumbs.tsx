'use client';

import Link from 'next/link';

import { useLocale } from '../../providers/LocaleProvider';
import { buildAdminBreadcrumbs } from './navigation';

export interface AdminBreadcrumbsProps {
  readonly pathname: string;
  readonly leafLabel?: string | null | undefined;
}

export function AdminBreadcrumbs({ pathname, leafLabel }: AdminBreadcrumbsProps) {
  const { dict } = useLocale();
  const crumbs = buildAdminBreadcrumbs(pathname, dict, leafLabel);

  return (
    <nav className="admin-breadcrumbs" aria-label={dict.admin.breadcrumbsLabel}>
      <ol className="admin-breadcrumb-list">
        {crumbs.map((crumb, index) => {
          const current = index === crumbs.length - 1;
          return (
            <li key={`${crumb.label}-${index}`} className="admin-breadcrumb-item">
              {index > 0 && (
                <span className="admin-breadcrumb-sep" aria-hidden="true">
                  /
                </span>
              )}
              {crumb.href !== null && !current ? (
                <Link href={crumb.href} className="admin-breadcrumb-link">
                  {crumb.label}
                </Link>
              ) : (
                <span
                  className="admin-breadcrumb-current"
                  aria-current={current ? 'page' : undefined}
                  title={crumb.label}
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
