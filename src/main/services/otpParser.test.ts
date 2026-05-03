import { describe, expect, it } from 'vitest';
import { parseOtpFromHtml } from './otpParser';

describe('parseOtpFromHtml', () => {
  it('returns the first plausible OTP from page text', () => {
    const html = `
      <html>
        <body>
          <main>
            <p>Email: user@example.com</p>
            <div>Verification code: 482913</div>
          </main>
        </body>
      </html>
    `;

    expect(parseOtpFromHtml(html)).toBe('482913');
  });

  it('prefers OpenAI OTP cards over timestamps', () => {
    const html = `
      <html>
        <body>
          <section>
            <p>04 May 2026, 03:48</p>
            <article>
              <div>089729</div>
              <p>OpenAI</p>
              <p>otp@tm1.openai.com</p>
              <p>04 May 2026, 03:48</p>
            </article>
          </section>
        </body>
      </html>
    `;

    expect(parseOtpFromHtml(html)).toBe('089729');
  });

  it('extracts OpenAI OTP from NissanSerena-style result cards', () => {
    const html = `
      <html>
        <body>
          <h3>Hasil Pencarian untuk Email: user@example.com</h3>
          <div class="result-card">
            <div class="code-box">089729</div>
            <span>OpenAI</span>
            <span>otp@tm1.openai.com</span>
            <span>04 May 2026, 03:48</span>
          </div>
          <div class="result-card">
            <div class="code-box">123456</div>
            <span>Other</span>
          </div>
        </body>
      </html>
    `;

    expect(parseOtpFromHtml(html)).toBe('089729');
  });

  it('ignores common non-OTP footer years', () => {
    const html = '<html><body><footer>Copyright 2026</footer></body></html>';

    expect(parseOtpFromHtml(html)).toBeNull();
  });

  it('does not parse numbers inside scripts', () => {
    const html = '<html><body><script>const otp = 123456;</script></body></html>';

    expect(parseOtpFromHtml(html)).toBeNull();
  });
});
