import { describe, expect, it } from 'vitest';
import { generateStrongPassword } from './passwordGenerator';

describe('generateStrongPassword', () => {
  it('generates a password with required character classes', () => {
    const password = generateStrongPassword();

    expect(password).toHaveLength(20);
    expect(password).toMatch(/[a-z]/);
    expect(password).toMatch(/[A-Z]/);
    expect(password).toMatch(/\d/);
    expect(password).toMatch(/[!@#$%^&*_\-+=?]/);
  });

  it('rejects weak lengths', () => {
    expect(() => generateStrongPassword(12)).toThrow('at least 16');
  });
});
