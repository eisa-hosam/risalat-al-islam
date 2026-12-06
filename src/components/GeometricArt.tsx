import React from 'react';

interface GeometricArtProps {
  variant?: number;
  title?: string;
  subtitle?: string;
  className?: string;
}

export const GeometricArt: React.FC<GeometricArtProps> = ({
  variant = 1,
  title,
  subtitle,
  className = '',
}) => {
  const palettes = [
    {
      bg: 'from-[#0D3B2E] via-[#124A3A] to-[#08261E]',
      stroke: '#D4B475',
    },
    {
      bg: 'from-[#182B2A] via-[#213B38] to-[#0E1B1A]',
      stroke: '#C8A96A',
    },
    {
      bg: 'from-[#2A2218] via-[#3A2F21] to-[#1A150E]',
      stroke: '#DFC388',
    },
    {
      bg: 'from-[#102E38] via-[#173F4C] to-[#091D24]',
      stroke: '#D2B57B',
    },
  ];

  const palette = palettes[(Math.abs(variant - 1)) % palettes.length];

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br ${palette.bg} flex flex-col items-center justify-center p-6 text-center select-none ${className}`}
    >
      <svg
        viewBox="0 0 320 180"
        className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={`islamic-star-${variant}`}
            width="60"
            height="60"
            patternUnits="userSpaceOnUse"
          >
            <rect
              x="15"
              y="15"
              width="30"
              height="30"
              fill="none"
              stroke={palette.stroke}
              strokeWidth="0.7"
            />
            <rect
              x="15"
              y="15"
              width="30"
              height="30"
              fill="none"
              stroke={palette.stroke}
              strokeWidth="0.7"
              transform="rotate(45 30 30)"
            />
            <circle
              cx="30"
              cy="30"
              r="8"
              fill="none"
              stroke={palette.stroke}
              strokeWidth="0.6"
            />
          </pattern>
        </defs>
        <rect width="320" height="180" fill={`url(#islamic-star-${variant})`} />
      </svg>

      {/* Subtle central medallion */}
      <div className="relative z-10 flex flex-col items-center max-w-[85%]">
        <svg
          width="36"
          height="36"
          viewBox="0 0 48 48"
          className="mb-2.5 opacity-85"
          aria-hidden="true"
        >
          <rect
            x="10"
            y="10"
            width="28"
            height="28"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="1.25"
          />
          <rect
            x="10"
            y="10"
            width="28"
            height="28"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="1.25"
            transform="rotate(45 24 24)"
          />
          <circle cx="24" cy="24" r="4" fill={palette.stroke} fillOpacity="0.6" />
        </svg>
        {title && (
          <p className="font-editorial text-lg sm:text-xl text-[#F7F3E8] leading-snug line-clamp-2">
            {title}
          </p>
        )}
        {subtitle && (
          <p className="mt-1 text-xs text-[#DFC388]/90 truncate max-w-full">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
