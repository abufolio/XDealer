'use client';

import { useLocale } from '../../providers/LocaleProvider';
import { buildAdminBreadcrumbs } from './navigation';

export interface AdminBreadcrumbsProps {
  readonly pathname: string;
}

export function AdminBreadcrumbs({ pathname }: AdminBreadcrumbsProps) {
  const { dict } = useLocale();
  const crumbs = buildAdminBreadcrumbs(pathname, dict);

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
                <a href={crumb.href} className="admin-breadcrumb-link">
                  {crumb.label}
                </a>
              ) : (
                <span
                  className="admin-breadcrumb-current"
                  aria-current={current ? 'page' : undefined}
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
