import type { ReactNode } from 'react';

export type IconName =
  | 'menu'
  | 'close'
  | 'search'
  | 'mapPin'
  | 'check'
  | 'arrowRight'
  | 'phone'
  | 'send'
  | 'clock'
  | 'shield'
  | 'store'
  | 'compare'
  | 'tag'
  | 'map'
  | 'message'
  | 'users'
  | 'chart'
  | 'megaphone'
  | 'layers'
  | 'refresh'
  | 'basket'
  | 'cup'
  | 'candy'
  | 'snack'
  | 'spray'
  | 'droplet'
  | 'baby';

const PATHS: Record<IconName, ReactNode> = {
  menu: (
    <>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </>
  ),
  close: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  mapPin: (
    <>
      <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  arrowRight: (
    <>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  phone: (
    <path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A17 17 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" />
  ),
  send: (
    <>
      <path d="M21 3L10 14" />
      <path d="M21 3l-7 18-4-7-7-4 18-7z" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  store: (
    <>
      <path d="M4 9l1.5-5h13L20 9" />
      <path d="M4 9h16v11H4V9z" />
      <path d="M9 20v-5h6v5" />
    </>
  ),
  compare: (
    <>
      <path d="M12 4v16" />
      <path d="M5 7h14" />
      <path d="M5 7l-2.5 6h5L5 7z" />
      <path d="M19 7l-2.5 6h5L19 7z" />
      <path d="M8 20h8" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12l9-9h7v7l-9 9-7-7z" />
      <circle cx="16" cy="8" r="1.4" />
    </>
  ),
  map: (
    <>
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z" />
      <path d="M9 4v14" />
      <path d="M15 6v14" />
    </>
  ),
  message: <path d="M4 5h16v11H9l-5 4V5z" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16 5.5a3 3 0 0 1 0 5.8" />
      <path d="M17 14a5 5 0 0 1 4 5" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20h16" />
      <path d="M7 16v-5" />
      <path d="M12 16V8" />
      <path d="M17 16v-8" />
    </>
  ),
  megaphone: (
    <>
      <path d="M4 10v4l3 1 9 4V5L7 9l-3 1z" />
      <path d="M16 8a4 4 0 0 1 0 8" />
      <path d="M7 15v4h3" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
      <path d="M3 17l9 5 9-5" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" />
      <path d="M20 20v-4h-4" />
    </>
  ),
  basket: (
    <>
      <path d="M5 9h14l-1.5 10h-11L5 9z" />
      <path d="M9 9l2-5" />
      <path d="M15 9l-2-5" />
      <path d="M9.5 13v3" />
      <path d="M14.5 13v3" />
    </>
  ),
  cup: (
    <>
      <path d="M7 8h10l-1.2 12H8.2L7 8z" />
      <path d="M9 8l1-5h4l1 5" />
    </>
  ),
  candy: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M7.8 12L3.5 8.5v7L7.8 12z" />
      <path d="M16.2 12l4.3-3.5v7L16.2 12z" />
    </>
  ),
  snack: (
    <>
      <path d="M6 4h12v16l-3-2-3 2-3-2-3 2V4z" />
      <path d="M9 9h6" />
      <path d="M9 13h4" />
    </>
  ),
  spray: (
    <>
      <path d="M9 8h6v12H9z" />
      <path d="M10 4h4v4h-4z" />
      <path d="M15 6h3" />
      <path d="M17 3l1 1" />
      <path d="M17 9l1 1" />
    </>
  ),
  droplet: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  baby: (
    <>
      <circle cx="12" cy="8" r="4" />
      <circle cx="9.5" cy="7.5" r="0.6" fill="currentColor" />
      <circle cx="14.5" cy="7.5" r="0.6" fill="currentColor" />
      <path d="M9 12c.8 1.2 5.2 1.2 6 0" />
      <path d="M6 21c0-3 2-5 6-5s6 2 6 5" />
    </>
  ),
};

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
}

export function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
