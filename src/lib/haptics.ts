export function triggerHaptic(ms = 15): void {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore silently on unsupported devices or restricted browsers
  }
}
