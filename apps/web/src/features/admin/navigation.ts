import type { AdminCapability, AdminProfile } from './types';
import type { AdminIconName } from './icons';
import type { Dictionary } from '../../messages';

export interface AdminNavItem {
  readonly id: string;
  readonly href: string;
  readonly labelKey: keyof Dictionary['admin'];
  readonly icon: AdminIconName;
  /** Disabled entries are extension points only; they are never rendered. */
  readonly enabled: boolean;
  /** `null` means any authenticated admin capability can see the item. */
  readonly requiredCapability: AdminCapability | null;
}

/**
 * ADMIN-07 and ADMIN-08 add real dealer routes here and set `enabled: true`
 * only when the route exists. ADMIN-06 never renders unavailable entries.
 */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    id: 'overview',
    href: '/admin',
    labelKey: 'navOverview',
    icon: 'overview',
    enabled: true,
    requiredCapability: null,
  },
  {
    id: 'dealers',
    href: '/admin/companies',
    labelKey: 'navDealers',
    icon: 'dealers',
    enabled: true,
    requiredCapability: 'dealer:read',
  },
];

export interface VisibleAdminNavItem extends AdminNavItem {
  readonly label: string;
}

export function getVisibleAdminNavItems(
  profile: AdminProfile,
  dict: Dictionary,
): VisibleAdminNavItem[] {
  const visible: VisibleAdminNavItem[] = [];
  for (const item of ADMIN_NAV_ITEMS) {
    if (!item.enabled) {
      continue;
    }
    if (item.requiredCapability !== null && !profile.capabilities.includes(item.requiredCapability)) {
      continue;
    }
    const label = dict.admin[item.labelKey];
    if (typeof label !== 'string') {
      continue;
    }
    visible.push({ ...item, label });
  }
  return visible;
}

export function isAdminNavItemActive(item: AdminNavItem, pathname: string): boolean {
  if (item.href === '/admin') {
    return pathname === '/admin' || pathname === '/admin/';
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export interface AdminBreadcrumb {
  readonly href: string | null;
  readonly label: string;
}

/**
 * Breadcrumbs stay derived from the same route configuration as navigation.
 * Future dealer routes will be added here when ADMIN-07 creates them.
 */
export function buildAdminBreadcrumbs(
  pathname: string,
  dict: Dictionary,
  leafLabel?: string | null,
): AdminBreadcrumb[] {
  const root: AdminBreadcrumb = { href: '/admin', label: dict.admin.navOverview };
  if (pathname === '/admin' || pathname === '/admin/') {
    return [{ href: null, label: root.label }];
  }
  const crumbs: AdminBreadcrumb[] = [root];
  const normalized = pathname.replace(/\/+$/, '');
  if (normalized === '/admin/companies') {
    crumbs.push({ href: null, label: dict.admin.navDealers });
    return crumbs;
  }
  if (normalized.startsWith('/admin/companies/')) {
    crumbs.push({ href: '/admin/companies', label: dict.admin.navDealers });
    const trimmedLeaf = typeof leafLabel === 'string' ? leafLabel.trim() : '';
    crumbs.push({
      href: null,
      label: trimmedLeaf === '' ? dict.admin.breadcrumbDealerDetail : leafLabel!.trim(),
    });
    return crumbs;
  }
  crumbs.push({ href: null, label: dict.admin.navOverview });
  return crumbs;
}
