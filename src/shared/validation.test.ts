import { describe, expect, it } from 'vitest';
import { isAllowedCodexLoginUrl, validateProfileInput } from './validation';

describe('isAllowedCodexLoginUrl', () => {
  it('allows OpenAI auth URLs over HTTPS', () => {
    expect(
      isAllowedCodexLoginUrl('https://auth.openai.com/oauth/authorize?client_id=codex')
    ).toBe(true);
  });

  it('allows subdomains of the approved OpenAI hosts', () => {
    expect(isAllowedCodexLoginUrl('https://auth0.openai.com/login')).toBe(true);
  });

  it('rejects non-HTTPS URLs', () => {
    expect(isAllowedCodexLoginUrl('http://auth.openai.com/oauth/authorize')).toBe(false);
  });

  it('rejects lookalike domains', () => {
    expect(isAllowedCodexLoginUrl('https://auth.openai.com.evil.example/login')).toBe(false);
  });
});

describe('validateProfileInput', () => {
  it('accepts a complete profile', () => {
    expect(
      validateProfileInput({
        label: 'Main',
        email: 'person@example.com',
        password: 'strong-password'
      })
    ).toBeNull();
  });

  it('requires a valid email', () => {
    expect(
      validateProfileInput({
        label: 'Main',
        email: 'person',
        password: 'strong-password'
      })
    ).toContain('email');
  });
});
