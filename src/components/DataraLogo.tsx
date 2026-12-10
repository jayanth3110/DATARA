import React from 'react';

interface DataraLogoProps {
  compact?: boolean;
  variant?: 'light' | 'dark';
  className?: string;
}

export const DataraLogo: React.FC<DataraLogoProps> = ({
  compact = false,
  variant = 'light',
  className = '',
}) => {
  const isDark = variant === 'dark';

  return (
    <div className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="30"
        height="30"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1.5"
          y="1.5"
          width="33"
          height="33"
          rx="8"
          fill={isDark ? '#080A19' : '#0F172A'}
          stroke={isDark ? '#4DD9B0' : '#059669'}
          strokeWidth="1.4"
        />
        <text
          x="10.5"
          y="24.5"
          fill="#FFFFFF"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontSize="19"
          fontWeight="600"
        >
          D
        </text>
        <path
          d="M27.5 7.5L28.3 9.7L30.5 10.5L28.3 11.3L27.5 13.5L26.7 11.3L24.5 10.5L26.7 9.7L27.5 7.5Z"
          fill="#34D399"
        />
      </svg>
      {!compact && (
        <span
          className={`inline-flex items-center gap-0.5 text-[20px] leading-none tracking-tight font-semibold ${
            isDark ? 'text-white' : 'text-[#0F172A]'
          }`}
        >
          <span>datar</span>
          <svg
            width="16"
            height="17"
            viewBox="0 0 18 18"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="a"
            className="inline-block -ml-0.5 -mt-0.5"
          >
            <path
              d="M3.2 8.2C3.8 6.8 5.2 6.2 7.0 6.2C9.1 6.2 10.4 7.3 10.4 9.2V14.2M10.4 10.2C9.5 9.7 8.1 9.5 6.7 9.7C4.7 9.9 3.2 10.9 3.2 12.4C3.2 13.9 4.5 14.8 6.4 14.8C8.3 14.8 9.6 13.9 10.4 12.5L14.5 4.2M14.5 4.2H11.5M14.5 4.2V7.2"
              stroke={isDark ? '#4DD9B0' : '#059669'}
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
    </div>
  );
};
