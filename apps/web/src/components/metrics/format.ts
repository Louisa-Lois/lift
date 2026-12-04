/** "3.2%", "45%": one decimal under 10. */
export function percent(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

/** "86 MB", "1.2 GB". */
export function megabytes(value: number): string {
  return value >= 1024 ? `${(value / 1024).toFixed(1)} GB` : `${Math.round(value)} MB`;
}

/** KB moved: "0.4 KB", "36 KB", "1.5 MB". */
export function kilobytes(value: number): string {
  if (value >= 1024) return `${(value / 1024).toFixed(1)} MB`;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} KB`;
}
