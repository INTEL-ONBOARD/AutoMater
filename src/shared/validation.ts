import type { ProfileInput, ProfileUpdateInput } from './types';

const ALLOWED_LOGIN_HOSTS = new Set([
  'auth.openai.com',
  'chatgpt.com',
  'chat.openai.com',
  'platform.openai.com',
  'codex.openai.com',
  'openai.com'
]);

export function isAllowedCodexLoginUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());

    if (parsed.protocol !== 'https:') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();

    return [...ALLOWED_LOGIN_HOSTS].some((allowedHost) => {
      return hostname === allowedHost || hostname.endsWith(`.${allowedHost}`);
    });
  } catch {
    return false;
  }
}

export function validateProfileInput(input: ProfileInput): string | null {
  const label = input.label.trim();
  const email = input.email.trim();

  if (label.length < 2) {
    return 'Profile label must be at least 2 characters.';
  }

  if (!isValidEmail(email)) {
    return 'Enter a valid profile email address.';
  }

  if (!input.password || input.password.length < 8) {
    return 'Password must be at least 8 characters.';
  }

  return null;
}

export function validateProfileUpdateInput(input: ProfileUpdateInput): string | null {
  const label = input.label.trim();
  const email = input.email.trim();

  if (!input.id) {
    return 'Missing profile id.';
  }

  if (label.length < 2) {
    return 'Profile label must be at least 2 characters.';
  }

  if (!isValidEmail(email)) {
    return 'Enter a valid profile email address.';
  }

  if (input.password && input.password.length < 8) {
    return 'Password must be at least 8 characters.';
  }

  return null;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
