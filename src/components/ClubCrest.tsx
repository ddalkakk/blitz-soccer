import React from 'react';

interface ClubCrestProps {
  clubId: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: number;
  className?: string;
}

/**
 * Bespoke geometric SVG football club crests (zero generic lucide shields or colored dots).
 * Each preset club has an authentic silhouette & motif inspired by real-world football heraldry.
 */
export const ClubCrest: React.FC<ClubCrestProps> = ({
  clubId,
  primaryColor = '#1d4ed8',
  secondaryColor = '#f8fafc',
  size = 32,
  className = '',
}) => {
  switch (clubId) {
    case 'tottenham':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M20 3L34 8.5V19.5C34 28.4 27.6 34.4 20 37.2C12.4 34.4 6 28.4 6 19.5V8.5L20 3Z"
            fill="#f8fafc"
            stroke="#1e3a8a"
            strokeWidth="2.6"
          />
          <path
            d="M20 6.2L30.8 10.5V19.3C30.8 26.2 25.8 31.1 20 33.6C14.2 31.1 9.2 26.2 9.2 19.3V10.5L20 6.2Z"
            fill="#1e3a8a"
          />
          {/* Stylized ball + bold vertical emblem */}
          <circle cx="20" cy="24.5" r="5.5" fill="#f8fafc" />
          <path d="M20 19V30M14.8 24.5H25.2" stroke="#1e3a8a" strokeWidth="1.5" />
          <path
            d="M17.5 18.2L20 10.2L23 14.4L21.4 18.2H17.5Z"
            fill="#facc15"
          />
        </svg>
      );

    case 'mancity':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="17" fill="#38bdf8" stroke="#0c4a6e" strokeWidth="2.4" />
          <circle cx="20" cy="20" r="13.2" fill="#f8fafc" stroke="#0284c7" strokeWidth="1.5" />
          {/* Inner shield */}
          <path
            d="M20 9.5L29 12.8V20.5C29 25.8 25 29.5 20 31.3C15 29.5 11 25.8 11 20.5V12.8L20 9.5Z"
            fill="#0284c7"
          />
          {/* Golden ship sail */}
          <path d="M14.5 18.5H25.5L23.5 22.5H16.5L14.5 18.5Z" fill="#facc15" />
          <path d="M20 12.2L24.2 17.5H15.8L20 12.2Z" fill="#fde047" />
          {/* Diagonal river stripes */}
          <path d="M14.5 26.5L19 23.5M18.5 28L23 25M22.5 27.5L26 25" stroke="#e0f2fe" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case 'realmadrid':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          {/* Royal Crown */}
          <path
            d="M12.5 10.5L15 5.2L20 8.5L25 5.2L27.5 10.5H12.5Z"
            fill="#f59e0b"
            stroke="#b45309"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="23" r="13.5" fill="#ffffff" stroke="#d97706" strokeWidth="2.5" />
          {/* Royal diagonal sash */}
          <path
            d="M10.5 16.5L29.5 29.5"
            stroke="#312e81"
            strokeWidth="4.6"
            strokeLinecap="round"
          />
          <circle cx="20" cy="23" r="10.2" stroke="#f59e0b" strokeWidth="1.6" />
          <path d="M16 18.5V27.5M24 18.5V27.5M16 20L20 24.5L24 20" stroke="#b45309" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'barcelona':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M7 9.5C11 11.2 15.5 9 20 6.5C24.5 9 29 11.2 33 9.5V21C33 29 27.2 34.4 20 37C12.8 34.4 7 29 7 21V9.5Z"
            fill="#1d4ed8"
            stroke="#f59e0b"
            strokeWidth="2.4"
          />
          {/* Top-left cross & top-right stripes */}
          <path d="M9 11.2H20V19H9V11.2Z" fill="#ffffff" />
          <path d="M14.5 11.2V19M9 15.1H20" stroke="#dc2626" strokeWidth="2.6" />
          <path d="M20 11.2H31V19H20V11.2Z" fill="#facc15" />
          <path d="M22.8 11.2V19M26.5 11.2V19M29.8 11.2V19" stroke="#dc2626" strokeWidth="2" />
          {/* Center gold band */}
          <rect x="8.5" y="18.2" width="23" height="3.2" fill="#facc15" />
          {/* Bottom blaugrana stripes */}
          <path d="M12.5 21.4V31.5M20 21.4V34.5M27.5 21.4V31.5" stroke="#be123c" strokeWidth="3.6" />
          <circle cx="20" cy="27.2" r="3.2" fill="#fde047" stroke="#0f172a" strokeWidth="1.1" />
        </svg>
      );

    case 'bayern':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="17" fill="#dc2626" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="20" cy="20" r="13.5" fill="#dc2626" stroke="#ffffff" strokeWidth="1.4" />
          <circle cx="20" cy="20" r="9.8" fill="#ffffff" />
          {/* Bavarian blue/white diamond check */}
          <path d="M13 17L20 10.5L27 17L20 23.5L13 17Z" fill="#0284c7" />
          <path d="M13 23.5L20 17L27 23.5L20 29.5L13 23.5Z" fill="#38bdf8" />
          <path d="M16.5 20L20 16.5L23.5 20L20 23.5L16.5 20Z" fill="#ffffff" />
        </svg>
      );

    case 'psg':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <circle cx="20" cy="20" r="17" fill="#0f172a" stroke="#e11d48" strokeWidth="2.2" />
          <circle cx="20" cy="20" r="13.2" fill="#1e293b" stroke="#ffffff" strokeWidth="1.3" />
          {/* Stylized Crimson Eiffel Tower */}
          <path
            d="M20 8.5L23.8 25.5L27.5 30H23.2L21.8 26.2H18.2L16.8 30H12.5L16.2 25.5L20 8.5Z"
            fill="#e11d48"
          />
          <rect x="15.8" y="21.5" width="8.4" height="2" fill="#ffffff" />
          <circle cx="20" cy="28.5" r="2.2" fill="#facc15" />
        </svg>
      );

    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M20 3L34 8.5V19.5C34 28.4 27.6 34.4 20 37.2C12.4 34.4 6 28.4 6 19.5V8.5L20 3Z"
            fill={primaryColor}
            stroke={secondaryColor}
            strokeWidth="2.5"
          />
          <circle cx="20" cy="20" r="6" fill={secondaryColor} />
        </svg>
      );
  }
};
