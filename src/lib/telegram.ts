/**
 * Telegram WebApp Integration Layer
 *
 * Provides a typed wrapper around the Telegram Mini Apps SDK (window.Telegram.WebApp).
 * In development (outside Telegram), the wrapper degrades gracefully with no-ops
 * and mock data so the onboarding flow can be tested in a regular browser.
 *
 * Key methods:
 *   - ready()           — signal to Telegram that the WebApp is ready
 *   - sendData(data)    — send data back to the bot (closes the WebApp)
 *   - expand()          — expand the WebApp to full height
 *   - themeParams       — access Telegram's theme colors
 *   - initDataUnsafe    — access Telegram user info (read-only, unverified)
 */

/** Minimal type for the Telegram WebApp SDK. */
interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
}

interface TelegramWebApp {
  ready: () => void;
  expand: () => void;
  close: () => void;
  sendData: (data: string) => void;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  themeParams: TelegramThemeParams;
  colorScheme: 'light' | 'dark';
  initData: string;
  initDataUnsafe: {
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      language_code?: string;
    };
  };
  viewportHeight: number;
  viewportStableHeight: number;
  isExpanded: boolean;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

/**
 * Returns true if the app is running inside a Telegram Mini App.
 */
export function isTelegramWebApp(): boolean {
  return typeof window !== 'undefined' && !!window.Telegram?.WebApp;
}

/**
 * Get the Telegram WebApp instance, or null if not running in Telegram.
 */
export function getTelegramWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

/**
 * Initialize the Telegram WebApp — call this on mount of the onboarding page.
 * Signals readiness and expands to full height.
 */
export function initTelegramWebApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;

  tg.ready();
  tg.expand();
}

/**
 * Send data back to the Telegram bot and close the WebApp.
 * The bot receives this data via `message.web_app_data`.
 *
 * The data payload must be a string (typically JSON) and is limited to 4096 bytes.
 *
 * In development (outside Telegram), this logs the payload instead.
 */
export function sendToBot(data: unknown): void {
  const json = typeof data === 'string' ? data : JSON.stringify(data);

  if (json.length > 4096) {
    console.error('Telegram WebApp sendData payload exceeds 4096 bytes');
    return;
  }

  const tg = getTelegramWebApp();
  if (tg) {
    tg.sendData(json);
  } else {
    // Development mode — log what would be sent
    console.info('[DEV] Telegram.WebApp.sendData() — payload:', JSON.parse(json));
  }
}

/**
 * Get the current Telegram user, if available.
 * NOTE: initDataUnsafe is NOT cryptographically verified. For authenticated
 * actions, the bot must validate `initData` on its end.
 */
export function getTelegramUser(): TelegramWebApp['initDataUnsafe']['user'] | null {
  const tg = getTelegramWebApp();
  return tg?.initDataUnsafe?.user ?? null;
}

/**
 * Get Telegram theme params for CSS integration.
 */
export function getTelegramTheme(): TelegramThemeParams | null {
  const tg = getTelegramWebApp();
  return tg?.themeParams ?? null;
}

/**
 * Get the Telegram color scheme ('light' or 'dark').
 */
export function getTelegramColorScheme(): 'light' | 'dark' {
  const tg = getTelegramWebApp();
  return tg?.colorScheme ?? 'light';
}
