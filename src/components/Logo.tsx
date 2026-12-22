interface LogoProps {
  size?: number;
  className?: string;
}

export function Logo({ size = 32, className }: LogoProps) {
  return (
    <svg
      width={Math.round(size * 1.3)}
      height={size}
      viewBox="0 0 40 30"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M2.5 16H5C9 16 9 4 13 4S17 26 21 26S25 10 29 10S32 16 35 16H37.5" />
    </svg>
  );
}
