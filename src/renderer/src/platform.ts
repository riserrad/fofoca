/**
 * Synchronous platform check for the Renderer. Available on first paint,
 * unlike `capabilities.platform`, which arrives after hydration.
 */
export const IS_MAC = navigator.platform.toUpperCase().includes('MAC')
export const IS_WINDOWS = navigator.platform.toUpperCase().startsWith('WIN')
