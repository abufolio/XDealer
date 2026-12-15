export interface NavItem {
  key: 'home' | 'catalog' | 'categories' | 'dealers' | 'about';
  href: string;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'home', href: '#home' },
  { key: 'catalog', href: '#katalog' },
  { key: 'categories', href: '#kategoriyalar' },
  { key: 'dealers', href: '#dilerlar' },
  { key: 'about', href: '#haqida' },
];
