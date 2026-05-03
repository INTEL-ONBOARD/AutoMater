# AutoMater

AutoMater is an Electron desktop app for authorizing a local Codex CLI login URL with saved ChatGPT credential profiles.

## Commands

```bash
npm install
npm run dev
npm run test
npm run build
npm run package
```

`npm install` also rebuilds the native keychain dependency for Electron and downloads Playwright Chromium for the automation runner.

## Workflow

1. Run `codex login` locally and copy the OpenAI/Codex browser login URL.
2. Add a ChatGPT profile in AutoMater.
3. Paste the login URL.
4. Keep `Debug visible browser` off for headless mode, or enable it for troubleshooting.
5. Keep `Auto reset wrong password` enabled if AutoMater should recover from a rejected stored password.
6. Run authorization.

AutoMater returns `success` only after the browser flow completes and `codex login status` reports a local login.

## Security Notes

- Profile passwords are stored in the OS keychain through `keytar`.
- Profile metadata is stored through `electron-store`.
- Passwords and OTP codes are not written to logs.
- The app only accepts HTTPS URLs for approved OpenAI/Codex hosts.
- CAPTCHA, passkeys, authenticator MFA, or blocked security checks are not bypassed. The run returns `false` with a reason.

## Packaging Note

The current package is intended for this local machine or developer-installed environments. Playwright Chromium is installed into the local Playwright cache during `npm install`; a fully portable DMG would need an extra packaging step to bundle the browser binary into app resources.

## OTP Behavior

If the login flow asks for an email OTP, AutoMater queries:

```text
https://nissanserena.my.id/otp/search?email=<profile-email>
```

It retries for up to 90 seconds. If no OTP is found, the app asks for manual OTP entry.

On OpenAI `/email-verification`, AutoMater starts the NissanSerena lookup before strict code-input matching. This avoids getting stuck when the OpenAI page is visible but its input is still hydrating or rendered with changed selectors.

If the login flow shows a device approval screen, AutoMater clicks `Try with email`, then uses the same OTP lookup flow.

The device-approval click handler is gated behind the real approval-screen detector. It does not run on `Check your inbox` pages, so it cannot repeatedly click `Resend email` instead of filling the OTP.

If OpenAI shows `invalid_auth_step` or the email verification route error, AutoMater clicks `Try again` and re-enters the flow instead of repeatedly waiting on the broken page.

## Password Reset Behavior

If the stored credentials are rejected with messages like `incorrect email or password`, `incorrect email and password`, or `wrong password`, and `Auto reset wrong password` is enabled, AutoMater clicks the reset/recovery action, completes the email OTP step, generates a strong replacement password, submits the reset form, and continues login with the new password.

If OpenAI shows a `Reset password` confirmation page first, AutoMater clicks its `Continue` button and then handles the inbox OTP page through NissanSerena.

The generated password is not shown in the UI or written to logs. The profile password in OS Keychain is updated only after the browser flow reaches the local Codex callback.

## Profile Model

Profiles are credential presets. Codex CLI keeps one active local login cache for the current OS user, so running a different profile replaces the active local Codex login state rather than creating isolated sessions.
