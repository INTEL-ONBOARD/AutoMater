import { randomInt } from 'node:crypto';

const LOWERCASE = 'abcdefghijkmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*_-+=?';
const ALL_CHARACTERS = `${LOWERCASE}${UPPERCASE}${DIGITS}${SYMBOLS}`;

export function generateStrongPassword(length = 20): string {
  if (length < 16) {
    throw new Error('Generated password length must be at least 16 characters.');
  }

  const requiredCharacters = [
    pick(LOWERCASE),
    pick(UPPERCASE),
    pick(DIGITS),
    pick(SYMBOLS)
  ];
  const remainingCharacters = Array.from({ length: length - requiredCharacters.length }, () =>
    pick(ALL_CHARACTERS)
  );

  return shuffle([...requiredCharacters, ...remainingCharacters]).join('');
}

function pick(characters: string): string {
  return characters[randomInt(0, characters.length)];
}

function shuffle(characters: string[]): string[] {
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(0, index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }

  return characters;
}
