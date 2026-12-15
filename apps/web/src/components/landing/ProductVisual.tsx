import type { DemoProductVisual } from '../../features/landing/types';

interface ProductVisualProps {
  visual: DemoProductVisual;
  className?: string;
}

/**
 * Lightweight inline SVG product illustration. It avoids external images and
 * keeps the landing page fast and self-contained.
 */
export function ProductVisual({ visual, className }: ProductVisualProps) {
  const { shape, accent, label } = visual;
  const labelFont = "Palatino Linotype, Georgia, 'DejaVu Serif', serif";

  return (
    <svg
      className={className}
      viewBox="0 0 200 160"
      role="img"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="0" y="0" width="200" height="160" rx="4" fill="#ede4d3" />
      <path d="M0 120h200" stroke="#1f1d18" strokeOpacity="0.08" strokeWidth="1" />
      <ellipse cx="100" cy="138" rx="52" ry="8" fill="#1f1d18" opacity="0.1" />

      {shape === 'bottle' && (
        <g>
          <rect x="89" y="18" width="22" height="12" rx="3" fill={accent} />
          <path d="M92 30h16l4 14v68a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10V44l4-14z" fill={accent} opacity="0.94" />
          <rect x="84" y="66" width="32" height="38" rx="4" fill="#fbf8f2" />
          <text
            x="100"
            y="89"
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill={accent}
            fontFamily={labelFont}
          >
            {label}
          </text>
          <path d="M91 112h18" stroke="#fbf8f2" strokeWidth="3" strokeLinecap="round" opacity="0.55" />
        </g>
      )}

      {shape === 'bag' && (
        <g>
          <path d="M68 44l6-16h52l6 16v66a8 8 0 0 1-8 8H76a8 8 0 0 1-8-8V44z" fill={accent} opacity="0.94" />
          <path d="M74 28h52" stroke="#fbf8f2" strokeWidth="3" strokeOpacity="0.5" />
          <rect x="78" y="60" width="44" height="34" rx="4" fill="#fbf8f2" />
          <text
            x="100"
            y="83"
            textAnchor="middle"
            fontSize="14"
            fontWeight="700"
            fill={accent}
            fontFamily={labelFont}
          >
            {label}
          </text>
        </g>
      )}

      {shape === 'box' && (
        <g>
          <rect x="58" y="44" width="84" height="76" rx="5" fill={accent} opacity="0.94" />
          <rect x="58" y="44" width="84" height="16" rx="5" fill="#1f1d18" opacity="0.2" />
          <rect x="72" y="76" width="56" height="30" rx="4" fill="#fbf8f2" />
          <text
            x="100"
            y="97"
            textAnchor="middle"
            fontSize="14"
            fontWeight="700"
            fill={accent}
            fontFamily={labelFont}
          >
            {label}
          </text>
        </g>
      )}

      {shape === 'bar' && (
        <g>
          <rect x="42" y="58" width="116" height="48" rx="7" fill={accent} opacity="0.94" />
          <rect x="42" y="58" width="20" height="48" rx="7" fill="#1f1d18" opacity="0.16" />
          <rect x="120" y="58" width="38" height="48" rx="7" fill="#1f1d18" opacity="0.16" />
          <text
            x="96"
            y="89"
            textAnchor="middle"
            fontSize="14"
            fontWeight="700"
            fill="#fbf8f2"
            fontFamily={labelFont}
          >
            {label}
          </text>
        </g>
      )}

      {shape === 'pack' && (
        <g>
          <path d="M62 34h76l6 82a8 8 0 0 1-8 9H64a8 8 0 0 1-8-9l6-82z" fill={accent} opacity="0.94" />
          <path d="M62 34h76" stroke="#fbf8f2" strokeWidth="3" strokeOpacity="0.5" />
          <ellipse cx="100" cy="80" rx="28" ry="18" fill="#fbf8f2" opacity="0.94" />
          <text
            x="100"
            y="86"
            textAnchor="middle"
            fontSize="13"
            fontWeight="700"
            fill={accent}
            fontFamily={labelFont}
          >
            {label}
          </text>
          <path d="M78 112h44" stroke="#fbf8f2" strokeWidth="3" strokeLinecap="round" opacity="0.45" />
        </g>
      )}
    </svg>
  );
}
