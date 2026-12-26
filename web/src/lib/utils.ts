import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Joins class names. When two Tailwind classes conflict (px-2 and px-4), the last one wins.
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
