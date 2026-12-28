import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

export function OrbitMark(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <circle cx="16" cy="16" r="5.2" stroke="currentColor" strokeWidth="1.1" />
      <ellipse cx="16" cy="16" rx="13.2" ry="4.6" transform="rotate(-24 16 16)" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="16" cy="16" r="1.9" fill="currentColor" />
      <circle cx="27.2" cy="10.2" r="1.25" fill="currentColor" />
    </svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path d="M3 6h8.2M14.8 6H17M3 14h2.2M8.8 14H17" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="13" cy="6" r="1.8" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7" cy="14" r="1.8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M10 9.1v4.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="10" cy="6.5" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M12 3v17M5.5 13.8 12 20.3l6.5-6.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RestartIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
      <path d="M4.2 4.6v4.6h4.6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M5.2 3.2 12.6 8l-7.4 4.8V3.2Z" fill="currentColor" />
    </svg>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor" />
    </svg>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="5" cy="10" r="2.1" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="15" cy="4.6" r="2.1" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="15" cy="15.4" r="2.1" stroke="currentColor" strokeWidth="1.2" />
      <path d="m6.9 9 6.2-3.4M6.9 11l6.2 3.4" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function CameraIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path d="M3 6.8h2.6l1.1-1.7h6.6l1.1 1.7H17v8.4H3V6.8Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="10" cy="10.9" r="2.6" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

export function CompassIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="m12.9 7.1-1.4 4.4-4.4 1.4 1.4-4.4 4.4-1.4Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

export function QuestionIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <circle cx="10" cy="10" r="7.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7.8 7.9a2.3 2.3 0 1 1 3.4 2c-.8.5-1.2 1-1.2 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="10" cy="14.1" r="0.8" fill="currentColor" />
    </svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" {...props}>
      <path d="M8.4 11.6a3.2 3.2 0 0 0 4.5 0l2.4-2.4a3.2 3.2 0 0 0-4.5-4.5l-1 1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M11.6 8.4a3.2 3.2 0 0 0-4.5 0l-2.4 2.4a3.2 3.2 0 0 0 4.5 4.5l1-1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
