import type { OtpLookupResult } from '../../shared/types';
import { parseOtpFromHtml } from './otpParser';

const OTP_SEARCH_URL = 'https://nissanserena.my.id/otp/search';

export type OtpLookupOptions = {
  email: string;
  signal?: AbortSignal;
  maxWaitMs?: number;
  intervalMs?: number;
  onAttempt?: (attempt: number) => void;
  onAttemptResult?: (event: { attempt: number; otpFound: boolean }) => void;
};

export class OtpService {
  async lookupWithRetry(options: OtpLookupOptions): Promise<OtpLookupResult> {
    const maxWaitMs = options.maxWaitMs ?? 90_000;
    const intervalMs = options.intervalMs ?? 10_000;
    const startedAt = Date.now();
    let attempts = 0;

    while (Date.now() - startedAt <= maxWaitMs) {
      if (options.signal?.aborted) {
        throw new Error('OTP lookup cancelled.');
      }

      attempts += 1;
      options.onAttempt?.(attempts);
      const otp = await this.lookupOnce(options.email, options.signal);
      options.onAttemptResult?.({ attempt: attempts, otpFound: Boolean(otp) });

      if (otp) {
        return { otp, attempts };
      }

      await sleep(intervalMs, options.signal);
    }

    return { otp: null, attempts };
  }

  async lookupOnce(email: string, signal?: AbortSignal): Promise<string | null> {
    const url = new URL(OTP_SEARCH_URL);
    url.searchParams.set('email', email);

    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal
    });

    if (!response.ok) {
      throw new Error(`OTP lookup failed with HTTP ${response.status}.`);
    }

    return parseOtpFromHtml(await response.text());
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('OTP lookup cancelled.'));
      return;
    }

    const timer = setTimeout(resolve, ms);

    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new Error('OTP lookup cancelled.'));
      },
      { once: true }
    );
  });
}
