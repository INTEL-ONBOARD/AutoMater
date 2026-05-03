import * as cheerio from 'cheerio';

const OTP_CANDIDATE_PATTERN = /\b\d{4,8}\b/g;
const BLOCKED_VALUES = new Set(['2026']);

export function parseOtpFromHtml(html: string): string | null {
  const $ = cheerio.load(html);

  $('script, style, svg, noscript').remove();

  const openAiCandidates = $('body *')
    .toArray()
    .map((element) => $(element).text().replace(/\s+/g, ' ').trim())
    .filter((text) => /openai|otp@tm1\.openai\.com/i.test(text))
    .flatMap(extractCandidates)
    .filter(isUsableCandidate);

  const sixDigitOpenAiCandidate = openAiCandidates.find((candidate) => candidate.length === 6);

  if (sixDigitOpenAiCandidate) {
    return sixDigitOpenAiCandidate;
  }

  if (openAiCandidates[0]) {
    return openAiCandidates[0];
  }

  const text = $('body').text().replace(/\s+/g, ' ').trim();
  const candidates = extractCandidates(text).filter(isUsableCandidate);

  return candidates[0] ?? null;
}

function extractCandidates(text: string): string[] {
  return [...text.matchAll(OTP_CANDIDATE_PATTERN)].map((match) => match[0]);
}

function isUsableCandidate(candidate: string): boolean {
  return !BLOCKED_VALUES.has(candidate) && candidate.length >= 5;
}
