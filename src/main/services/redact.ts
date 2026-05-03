const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const OTP_PATTERN = /\b\d{4,8}\b/g;

export function redactSensitiveText(value: string): string {
  return value.replace(EMAIL_PATTERN, '[redacted-email]').replace(OTP_PATTERN, '[redacted-code]');
}
