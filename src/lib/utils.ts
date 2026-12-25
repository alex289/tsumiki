import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// "Mika Sommer" becomes MS, a single name keeps its first two letters.
export function initials(name: string) {
  const words = name.trim().split(/\s+/)
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)
  return letters.toUpperCase()
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
