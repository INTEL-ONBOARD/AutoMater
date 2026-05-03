# AutoMater Implementation Document

## Goal

Build a local Electron app that automates the browser side of Codex CLI ChatGPT authorization using saved credential profiles, optional email OTP lookup, and final verification through `codex login status`.

## Architecture

- `src/renderer`: React UI for profile management, login URL input, run controls, manual OTP fallback, and live event log.
- `src/preload`: Secure IPC bridge exposed as `window.automater`.
- `src/main`: Electron main process, profile storage, OTP lookup, Playwright automation, and Codex verification.
- `src/shared`: Shared types and validation used by both main and renderer.

## Data Handling

- Profile metadata: stored in `electron-store` under the app data directory.
- Passwords: stored in OS credential storage via `keytar`.
- Logs: runtime-only UI events with email/code redaction.
- OTP codes: held in memory only while the current run is active.

## Auth Flow

1. Renderer sends `auth:start` with `profileId`, `loginUrl`, and `headless`.
2. Main process validates the URL against approved OpenAI/Codex HTTPS hosts.
3. Main process loads profile metadata and retrieves the password from OS keychain.
4. Playwright Chromium opens the login URL.
5. Automation fills email and password when those fields appear.
6. If OTP is requested, the OTP service polls NissanSerena for up to 90 seconds. On OpenAI `/email-verification`, lookup starts before strict code-input matching so selector drift or page hydration does not prevent OTP retrieval.
7. If a device approval screen appears, automation clicks `Try with email`. This handler is only allowed on the actual device-approval screen so it cannot click `Resend email` on OTP pages.
8. If automatic lookup fails, renderer shows manual OTP input and resumes after submission.
9. If the stored password is rejected and reset is enabled, automation starts email password recovery, confirms the reset intro page when present, fills the reset OTP, generates a strong password, submits it, and retries login with the generated password.
10. Automation waits for the local Codex OAuth callback.
11. If a reset password was used, main process updates the OS Keychain profile password after the local callback is reached.
12. Main process runs `codex login status`.
13. The final result is returned as `success` or `false`.

## IPC Surface

```ts
profiles:list
profiles:create
profiles:update
profiles:delete
auth:start
auth:cancel
auth:status
auth:submit-manual-otp
```

Renderer subscribes to `auth:event` for status and log updates.

## Failure Modes

- Invalid URL: rejected before credentials are loaded.
- Missing profile/password: rejected before browser launch.
- Wrong credential or blocked login: returns `false` after the login page fails to progress.
- Wrong password or generic incorrect email/password with reset enabled: attempts email recovery and updates the stored profile password after a successful browser callback.
- Wrong password or generic incorrect email/password with reset disabled: returns `false`.
- OTP not found: asks for manual OTP.
- OpenAI email-verification route errors or `invalid_auth_step`: clicks `Try again` and re-enters the auth flow.
- CAPTCHA/passkey/authenticator/security key: returns `false`; the app does not bypass these controls.
- Codex verification failure: returns `false` with the `codex login status` reason.

## Testing

- `src/shared/validation.test.ts`: URL and profile validation.
- `src/main/services/otpParser.test.ts`: OTP extraction from HTML without exposing codes in runtime logs.

Run:

```bash
npm run test
npm run build
```

## Operational Limitations

- Codex CLI has one active local login cache for the current OS user.
- `codex login status` verifies that Codex is logged in locally; it does not expose the active ChatGPT email.
- Real OpenAI login pages can change selectors. Debug visible mode exists to inspect those changes.
- Anti-automation protections can block headless login. In that case, use debug visible mode or complete the browser step manually.
- The packaged app currently expects Playwright Chromium to exist in the local Playwright browser cache. `npm install` downloads it; a fully portable installer should bundle Chromium as an app resource.
