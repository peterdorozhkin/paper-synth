interface LogoProps {
  size?: number;
  className?: string;
}

/** paper synth — 4x4 step-grid mark with a short pattern "drawn" into it. */
export function Logo({ size = 26, className }: LogoProps) {
  const active = new Set([0, 6, 9, 11, 13]);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {Array.from({ length: 16 }).map((_, index) => {
        const col = index % 4;
        const row = Math.floor(index / 4);
        const isActive = active.has(index);
        return (
          <rect
            key={index}
            x={1.5 + col * 6.6}
            y={1.5 + row * 6.6}
            width={5.2}
            height={5.2}
            rx={1.2}
            fill={isActive ? "var(--lime)" : "none"}
            stroke="currentColor"
            strokeWidth={1.25}
            opacity={isActive ? 1 : 0.5}
          />
        );
      })}
    </svg>
  );
}
