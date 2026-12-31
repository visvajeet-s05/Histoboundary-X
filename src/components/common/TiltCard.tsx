import React, { useState } from 'react';
import { cn } from './UI';

/**
 * Interactive 3D perspective tilt + cursor-tracking specular teal spotlight card.
 * Pure GPU transform (`perspective` + `rotateX/Y`) with zero layout thrash.
 */
export function TiltCard({
  children,
  className,
  intensity = 5,
}: {
  children: React.ReactNode;
  className?: string;
  intensity?: number;
}) {
  const [style, setStyle] = useState<{
    transform: string;
    gx: number;
    gy: number;
    hover: boolean;
  }>({ transform: 'perspective(1100px) rotateX(0deg) rotateY(0deg)', gx: 50, gy: 50, hover: false });

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width);
    const py = (e.clientY - rect.top) / Math.max(1, rect.height);
    const rotY = (px - 0.5) * intensity * 2;
    const rotX = (0.5 - py) * intensity * 2;
    setStyle({
      transform: `perspective(1100px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(0)`,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      hover: true,
    });
  };

  const handleLeave = () => {
    setStyle({
      transform: 'perspective(1100px) rotateX(0deg) rotateY(0deg) translateZ(0)',
      gx: 50,
      gy: 50,
      hover: false,
    });
  };

  return (
    <div
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        transform: style.transform,
        transition: style.hover ? 'transform 80ms ease-out' : 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      }}
      className={cn(
        'hbx-glass relative overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-teal-300/[0.13] dark:bg-[#061116]/85',
        className
      )}
    >
      {/* Dynamic cursor-tracking specular teal sheen (dark mode only) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 hidden opacity-0 transition-opacity duration-300 dark:block"
        style={{
          opacity: style.hover ? 1 : 0,
          background: `radial-gradient(280px circle at ${style.gx}% ${style.gy}%, rgba(94, 234, 212, 0.14), transparent 65%)`,
        }}
      />
      {children}
    </div>
  );
}
