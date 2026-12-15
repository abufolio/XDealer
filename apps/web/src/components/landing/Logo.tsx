interface LogoProps {
  className?: string;
}

export function Logo({ className }: LogoProps) {
  return (
    <span className={className ? `logo ${className}` : 'logo'}>
      <svg
        className="logo-mark"
        width="34"
        height="34"
        viewBox="0 0 32 32"
        aria-hidden="true"
        focusable="false"
      >
        <rect width="32" height="32" rx="4" fill="#0f3a37" />
        <path
          d="M8 7l6.4 8.2L8 24h3.9l4.1-5.5 4.1 5.5H24l-6.4-8.8L24 7h-3.9l-4.1 5.5L11.9 7H8z"
          fill="#f6f1e7"
        />
        <circle cx="25.5" cy="7" r="3" fill="#c05e31" />
      </svg>
      <span className="logo-word">
        X<span className="logo-word-accent">Dealer</span>
      </span>
    </span>
  );
}
