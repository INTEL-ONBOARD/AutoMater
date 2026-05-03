import { Browser, chromium, Locator, Page } from 'playwright';
import type { AuthEvent, AuthRequest, AuthResult, AuthRuntimeState } from '../../shared/types';
import { isAllowedCodexLoginUrl } from '../../shared/validation';
import { verifyCodexLogin } from './codexVerifier';
import { OtpService } from './otpService';
import { generateStrongPassword } from './passwordGenerator';
import { ProfileStore } from './profileStore';
import { redactSensitiveText } from './redact';
import {
  isDeviceApprovalScreenText,
  isEmailVerificationRouteErrorText,
  isOtpChallengeText,
  isPasswordResetFormText,
  isPasswordResetIntroText,
  isWrongPasswordMessageText
} from './authPageDetectors';

type AuthEventEmitter = (event: AuthEvent) => void;

type ActiveRun = {
  controller: AbortController;
  browser?: Browser;
};

type LoginFlowResult = {
  newPassword?: string;
};

type OtpInputTargets = {
  singleInput: Locator | null;
  splitInputs: Locator[];
};

const AUTOMATION_ENGINE_VERSION = 'otp-state-order-2026-05-04';

class AuthCancelledError extends Error {
  constructor() {
    super('Authentication run cancelled.');
  }
}

export class AuthAutomationService {
  private activeRun: ActiveRun | null = null;
  private manualOtpWaiter: ((otp: string) => void) | null = null;
  private manualOtpRejecter: ((error: Error) => void) | null = null;
  private state: AuthRuntimeState = {
    status: 'idle'
  };

  constructor(
    private readonly profileStore: ProfileStore,
    private readonly otpService: OtpService,
    private readonly emitToRenderer: AuthEventEmitter
  ) {}

  getState(): AuthRuntimeState {
    return this.state;
  }

  async start(request: AuthRequest): Promise<AuthResult> {
    if (this.activeRun) {
      return this.fail('Another authorization run is already active.');
    }

    const startedAt = new Date().toISOString();
    this.state = {
      status: 'running',
      currentProfileId: request.profileId,
      startedAt,
      lastResult: this.state.lastResult
    };

    const controller = new AbortController();
    this.activeRun = { controller };

    try {
      this.validateRequest(request);
      const profile = this.profileStore.getProfile(request.profileId);

      if (!profile) {
        throw new Error('Selected profile was not found.');
      }

      const password = await this.profileStore.getPassword(profile.id);
      this.emit('running', `Automation engine ${AUTOMATION_ENGINE_VERSION} loaded.`);
      this.emit('running', 'Starting browser login automation.');

      const browser = await chromium.launch({
        headless: request.headless
      });
      this.activeRun.browser = browser;

      const context = await browser.newContext();
      const page = await context.newPage();

      await page.goto(request.loginUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000
      });

      const loginFlowResult = await this.driveLoginFlow(page, profile.email, password, request, controller.signal);

      if (loginFlowResult.newPassword) {
        await this.profileStore.updatePassword(profile.id, loginFlowResult.newPassword);
        this.emit('password_reset', 'Password reset completed. Stored profile password was updated.');
      }

      this.emit('verifying', 'Verifying local Codex login status.');

      const verification = await verifyCodexLogin();

      if (!verification.ok) {
        throw new Error(`Codex verification failed: ${verification.output}`);
      }

      return this.succeed('Codex login authorized and verified locally.', Boolean(loginFlowResult.newPassword));
    } catch (error) {
      const reason =
        error instanceof AuthCancelledError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unknown authorization failure.';

      return this.fail(reason);
    } finally {
      await this.cleanupActiveRun();
    }
  }

  async cancel(): Promise<void> {
    if (!this.activeRun) {
      return;
    }

    this.activeRun.controller.abort();
    this.manualOtpRejecter?.(new AuthCancelledError());
    await this.activeRun.browser?.close().catch(() => undefined);
    this.emit('failed', 'Authorization run cancelled.');
  }

  submitManualOtp(otp: string): void {
    if (!this.manualOtpWaiter) {
      throw new Error('No manual OTP is currently requested.');
    }

    const normalized = otp.trim();

    if (!/^\d{4,8}$/.test(normalized)) {
      throw new Error('Manual OTP must be 4 to 8 digits.');
    }

    this.manualOtpWaiter(normalized);
    this.manualOtpWaiter = null;
    this.manualOtpRejecter = null;
  }

  private validateRequest(request: AuthRequest): void {
    if (!request.profileId) {
      throw new Error('Select a saved profile first.');
    }

    if (!isAllowedCodexLoginUrl(request.loginUrl)) {
      throw new Error('Login URL is not an allowed OpenAI/Codex HTTPS URL.');
    }
  }

  private async driveLoginFlow(
    page: Page,
    email: string,
    password: string,
    request: AuthRequest,
    signal: AbortSignal
  ): Promise<LoginFlowResult> {
    const deadline = Date.now() + 180_000;
    let activePassword = password;
    let generatedPassword: string | null = null;
    let passwordResetAttempted = false;
    let passwordWasReset = false;

    while (Date.now() < deadline) {
      this.throwIfCancelled(signal);

      if (this.isLikelyComplete(page)) {
        return {
          newPassword: passwordWasReset && generatedPassword ? generatedPassword : undefined
        };
      }

      const bodyText = await this.readBodyText(page);

      if (this.requiresManualSecurityStep(bodyText)) {
        throw new Error('Login requires CAPTCHA, passkey, authenticator MFA, or another manual security step.');
      }

      if (this.isEmailVerificationRouteError(bodyText)) {
        this.emit('otp_waiting', 'OpenAI email verification step is invalid. Clicking Try again to restart that step.');
        await this.clickFirstMatchingButton(page, /^try again$/i);
        await this.shortPause(signal);
        continue;
      }

      if (this.isOtpChallenge(page, bodyText)) {
        if (await this.fillOtpIfPresent(page, email, signal, true)) {
          this.emit('running', 'OTP submitted.');
        } else {
          this.emit('otp_waiting', 'Email verification page detected. Waiting for OTP input.');
        }

        await this.shortPause(signal);
        continue;
      }

      if (this.isDeviceApprovalScreen(bodyText)) {
        if (await this.tryApprovalByEmail(page)) {
          this.emit('approval_email', 'Device approval screen detected. Switched to email verification.');
        } else {
          this.emit('approval_email', 'Device approval screen detected. Waiting for email verification option.');
        }

        await this.shortPause(signal);
        continue;
      }

      if (this.isWrongPasswordMessage(bodyText)) {
        if (!request.autoResetPassword) {
          throw new Error('The stored profile password was rejected.');
        }

        if (passwordResetAttempted) {
          throw new Error('Password reset was attempted, but the login page still rejected the password.');
        }

        passwordResetAttempted = true;
        this.emit('password_reset', 'Stored password was rejected. Starting email password reset.');

        if (!(await this.startPasswordResetIfPresent(page))) {
          throw new Error('Password was rejected and no password reset action was available.');
        }

        await this.shortPause(signal);
        continue;
      }

      if (this.isPasswordResetIntro(bodyText)) {
        if (await this.continuePasswordResetIntro(page)) {
          this.emit('password_reset', 'Reset password confirmation submitted. Waiting for email OTP.');
        } else {
          this.emit('password_reset', 'Reset password confirmation page detected. Waiting for Continue button.');
        }

        await this.shortPause(signal);
        continue;
      }

      if (this.isPasswordResetForm(bodyText)) {
        generatedPassword ??= generateStrongPassword();

        if (await this.completePasswordResetIfPresent(page, generatedPassword)) {
          passwordWasReset = true;
          activePassword = generatedPassword;
          this.emit('password_reset', 'New account password submitted.');
          await this.shortPause(signal);
          continue;
        }
      }

      if (await this.fillEmailIfPresent(page, email)) {
        this.emit('running', 'Email submitted.');
        await this.shortPause(signal);
        continue;
      }

      if (await this.fillPasswordIfPresent(page, activePassword)) {
        this.emit('running', 'Password submitted.');
        await this.shortPause(signal);
        continue;
      }

      if (await this.fillOtpIfPresent(page, email, signal, false)) {
        this.emit('running', 'OTP submitted.');
        await this.shortPause(signal);
        continue;
      }

      if (await this.clickGenericProgressButton(page, bodyText)) {
        await this.shortPause(signal);
        continue;
      }

      await this.shortPause(signal);
    }

    throw new Error('Login automation timed out before Codex authorization completed.');
  }

  private async fillEmailIfPresent(page: Page, email: string): Promise<boolean> {
    const input = page
      .locator(
        'input[type="email"], input[name="email"], input[id="email"], input[autocomplete="username"], input[name="username"], input[id="username"], input[placeholder*="email" i]'
      )
      .first();

    if (!(await input.isVisible({ timeout: 500 }).catch(() => false))) {
      return false;
    }

    if (!(await input.isEnabled({ timeout: 500 }).catch(() => false))) {
      return false;
    }

    const currentValue = await input.inputValue().catch(() => '');

    if (currentValue.trim() !== email) {
      const filled = await input.fill(email, { timeout: 5_000 }).then(
        () => true,
        () => false
      );

      if (!filled) {
        return false;
      }
    }

    await this.clickFirstMatchingButton(page, /continue|next|sign in|log in|send email|submit/i);
    return true;
  }

  private async fillPasswordIfPresent(page: Page, password: string): Promise<boolean> {
    const input = page.locator('input[type="password"]').first();

    if (!(await input.isVisible({ timeout: 500 }).catch(() => false))) {
      return false;
    }

    if (!(await input.isEnabled({ timeout: 500 }).catch(() => false))) {
      return false;
    }

    const filled = await input.fill(password, { timeout: 5_000 }).then(
      () => true,
      () => false
    );

    if (!filled) {
      return false;
    }

    await this.clickFirstMatchingButton(page, /continue|next|sign in|log in/i);
    return true;
  }

  private async fillOtpIfPresent(
    page: Page,
    email: string,
    signal: AbortSignal,
    forceChallenge: boolean
  ): Promise<boolean> {
    let targets: OtpInputTargets = forceChallenge
      ? { singleInput: null, splitInputs: [] }
      : await this.waitForOtpTargets(page, signal, 750);

    if (!forceChallenge && !this.hasOtpTargets(targets)) {
      return false;
    }

    this.emit(
      'otp_waiting',
      forceChallenge
        ? 'Email verification page detected. Looking up email OTP from NissanSerena before input fill.'
        : 'OTP prompt detected. Looking up email OTP from NissanSerena.'
    );

    const otp = await this.resolveOtp(email, signal);

    if (!this.hasOtpTargets(targets)) {
      this.emit('otp_waiting', 'OTP found. Waiting for OpenAI code input to become available.');
      targets = await this.waitForOtpTargets(page, signal, 60_000);
    }

    if (!this.hasOtpTargets(targets)) {
      this.emit('otp_waiting', 'OTP lookup completed, but no OpenAI code input was available to fill.');
      return false;
    }

    return this.fillOtpTargets(page, targets, otp, signal);
  }

  private async resolveOtp(email: string, signal: AbortSignal): Promise<string> {
    const lookupResult = await this.otpService.lookupWithRetry({
      email,
      signal,
      maxWaitMs: 90_000,
      intervalMs: 5_000,
      onAttempt: (attempt) => {
        this.emit('otp_waiting', `NissanSerena OTP lookup attempt ${attempt} started.`);
      },
      onAttemptResult: ({ attempt, otpFound }) => {
        if (!otpFound) {
          this.emit('otp_waiting', `NissanSerena lookup attempt ${attempt} did not return an OTP yet.`);
        }
      }
    });

    let otp = lookupResult.otp;

    if (otp) {
      this.emit('otp_waiting', `OTP found from NissanSerena after ${lookupResult.attempts} attempt(s).`);
    }

    if (!otp) {
      this.emit('manual_otp_required', 'Automatic OTP lookup timed out. Enter the code manually.');
      otp = await this.waitForManualOtp(signal);
    }

    return otp;
  }

  private async fillOtpTargets(
    page: Page,
    targets: OtpInputTargets,
    otp: string,
    signal: AbortSignal
  ): Promise<boolean> {
    this.emit('otp_waiting', 'OTP code input detected. Filling code.');

    if (targets.splitInputs.length >= 4) {
      const inputsToFill = Math.min(targets.splitInputs.length, otp.length);

      for (let index = 0; index < inputsToFill; index += 1) {
        const filled = await targets.splitInputs[index].fill(otp[index], { timeout: 2_000 }).then(
          () => true,
          () => false
        );

        if (!filled) {
          return false;
        }
      }
    } else {
      if (!targets.singleInput || !(await this.fillSingleOtpInput(targets.singleInput, otp))) {
        return false;
      }
    }

    await this.shortHydrationPause(signal);

    if (!(await this.submitOtpChallenge(page, signal))) {
      this.emit('otp_waiting', 'OTP filled. Waiting for verification form to become ready.');
      return true;
    }

    return true;
  }

  private async clickGenericProgressButton(page: Page, bodyText: string): Promise<boolean> {
    if (this.isOtpChallenge(page, bodyText) || (await this.hasVisibleOtpInput(page))) {
      this.emit('otp_waiting', 'OTP page detected. Generic Continue clicks are blocked until a code is filled.');
      return false;
    }

    return this.clickFirstMatchingButton(page, /sign in with chatgpt|continue|next|authorize|allow|approve|sign in/i);
  }

  private async waitForOtpTargets(page: Page, signal: AbortSignal, timeoutMs: number): Promise<OtpInputTargets> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() <= deadline) {
      this.throwIfCancelled(signal);

      const splitInputs = await this.findVisibleSplitOtpInputs(page);

      if (splitInputs.length >= 4) {
        return { singleInput: null, splitInputs };
      }

      const singleInput = await this.findOtpInput(page, false);

      if (singleInput) {
        return { singleInput, splitInputs: [] };
      }

      await this.shortPause(signal);
    }

    return { singleInput: null, splitInputs: [] };
  }

  private hasOtpTargets(targets: OtpInputTargets): boolean {
    return Boolean(targets.singleInput) || targets.splitInputs.length >= 4;
  }

  private async hasVisibleOtpInput(page: Page): Promise<boolean> {
    const splitInputs = await this.findVisibleSplitOtpInputs(page);

    if (splitInputs.length >= 4) {
      return true;
    }

    return Boolean(await this.findOtpInput(page, false));
  }

  private async findOtpInput(page: Page, forceChallenge: boolean): Promise<Locator | null> {
    const selectors = [
      'input[autocomplete="one-time-code"]',
      'input[name*="code" i]',
      'input[id*="code" i]',
      'input[name*="otp" i]',
      'input[id*="otp" i]',
      'input[placeholder*="code" i]',
      'input[aria-label*="code" i]',
      'input[type="tel"]',
      'input[inputmode="numeric"]',
      'input[type="text"]'
    ];

    const deadline = Date.now() + (forceChallenge ? 10_000 : 500);

    while (Date.now() <= deadline) {
      for (const selector of selectors) {
        const input = await this.firstVisibleLocator(page.locator(selector));

        if (input) {
          return input;
        }
      }

      await page.waitForTimeout(250).catch(() => undefined);
    }

    return null;
  }

  private async findVisibleSplitOtpInputs(page: Page): Promise<Locator[]> {
    const locator = page.locator('input[maxlength="1"]');
    const count = await locator.count().catch(() => 0);
    const inputs: Locator[] = [];

    for (let index = 0; index < count; index += 1) {
      const input = locator.nth(index);

      if (
        (await input.isVisible({ timeout: 100 }).catch(() => false)) &&
        (await input.isEnabled({ timeout: 100 }).catch(() => false))
      ) {
        inputs.push(input);
      }
    }

    return inputs;
  }

  private async firstVisibleLocator(locator: Locator): Promise<Locator | null> {
    const count = await locator.count().catch(() => 0);

    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);

      if (await candidate.isVisible({ timeout: 100 }).catch(() => false)) {
        return candidate;
      }
    }

    return null;
  }

  private async fillSingleOtpInput(input: Locator, otp: string): Promise<boolean> {
    if (!(await input.isEnabled({ timeout: 10_000 }).catch(() => false))) {
      return false;
    }

    const typed = await input.click({ timeout: 5_000 }).then(
      async () => {
        await input.fill('', { timeout: 2_000 });
        await input.pressSequentially(otp, { delay: 50, timeout: 8_000 });
        return true;
      },
      () => false
    );

    if (!typed) {
      return false;
    }

    const value = await input.inputValue().catch(() => '');

    if (value.replace(/\D/g, '') === otp) {
      return true;
    }

    const filled = await input.fill(otp, { timeout: 5_000 }).then(
      () => true,
      () => false
    );

    if (!filled) {
      return false;
    }

    if ((await input.inputValue().catch(() => '')).replace(/\D/g, '') === otp) {
      return true;
    }

    const domFilled = await input
      .evaluate((element, code) => {
        const inputElement = element as HTMLInputElement;
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

        valueSetter?.call(inputElement, code);
        inputElement.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            data: code,
            inputType: 'insertText'
          })
        );
        inputElement.dispatchEvent(new Event('change', { bubbles: true }));
      }, otp)
      .then(
        () => true,
        () => false
      );

    return domFilled && (await input.inputValue().catch(() => '')).replace(/\D/g, '') === otp;
  }

  private async submitOtpChallenge(page: Page, signal: AbortSignal): Promise<boolean> {
    const continueButton = page.getByRole('button', { name: /^continue$/i }).first();
    const deadline = Date.now() + 15_000;

    while (Date.now() < deadline) {
      this.throwIfCancelled(signal);

      if (await this.clickIfReady(continueButton)) {
        return true;
      }

      await this.shortPause(signal);
    }

    return this.clickFirstMatchingButton(page, /verify|submit|authorize|allow/i);
  }

  private async clickFirstMatchingButton(page: Page, labelPattern: RegExp): Promise<boolean> {
    const candidates = [
      page.getByRole('button', { name: labelPattern }).first(),
      page.getByRole('link', { name: labelPattern }).first(),
      page.locator('button, [role="button"], input[type="submit"], a').filter({ hasText: labelPattern }).first()
    ];

    for (const candidate of candidates) {
      if (await this.clickIfReady(candidate)) {
        return true;
      }
    }

    return false;
  }

  private async tryApprovalByEmail(page: Page): Promise<boolean> {
    const directButton = page
      .locator('button, [role="button"], a')
      .filter({ hasText: /^try with email$/i })
      .first();

    if (await this.clickIfReady(directButton)) {
      return true;
    }

    return this.clickFirstMatchingButton(page, /^(try with email|use email|email code|continue with email)$/i);
  }

  private async clickIfReady(locator: Locator): Promise<boolean> {
    if (!(await locator.isVisible({ timeout: 300 }).catch(() => false))) {
      return false;
    }

    if (!(await locator.isEnabled({ timeout: 300 }).catch(() => false))) {
      return false;
    }

    return locator.click({ timeout: 5_000 }).then(
      () => true,
      () => false
    );
  }

  private async startPasswordResetIfPresent(page: Page): Promise<boolean> {
    const clickedReset = await this.clickFirstMatchingButton(
      page,
      /forgot password|reset password|trouble signing in|having trouble|recover account/i
    );

    if (clickedReset) {
      return true;
    }

    const resetLink = page
      .locator('a, button')
      .filter({ hasText: /forgot|reset|recover/i })
      .first();

    if (await resetLink.isVisible({ timeout: 300 }).catch(() => false)) {
      await resetLink.click({ timeout: 5_000 });
      return true;
    }

    return false;
  }

  private async continuePasswordResetIntro(page: Page): Promise<boolean> {
    const continueButton = page.getByRole('button', { name: /^continue$/i }).first();

    if (await this.clickIfReady(continueButton)) {
      return true;
    }

    return this.clickFirstMatchingButton(page, /^continue$/i);
  }

  private async completePasswordResetIfPresent(page: Page, newPassword: string): Promise<boolean> {
    const bodyText = await this.readBodyText(page);

    if (!this.isPasswordResetForm(bodyText)) {
      return false;
    }

    const passwordInputs = page.locator('input[type="password"]');
    const passwordInputCount = await passwordInputs.count().catch(() => 0);

    if (passwordInputCount === 0) {
      return false;
    }

    for (let index = 0; index < passwordInputCount; index += 1) {
      const input = passwordInputs.nth(index);

      if (await input.isVisible({ timeout: 500 }).catch(() => false)) {
        await input.fill(newPassword, { timeout: 5_000 });
      }
    }

    await this.clickFirstMatchingButton(page, /continue|next|save|submit|reset|set password|change password/i);
    return true;
  }

  private isLikelyComplete(page: Page): boolean {
    const url = page.url().toLowerCase();
    return url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:');
  }

  private requiresManualSecurityStep(bodyText: string): boolean {
    return /captcha|verify you are human|cloudflare|passkey|authenticator app|security key|we need to verify you are human/i.test(
      bodyText
    );
  }

  private isDeviceApprovalScreen(bodyText: string): boolean {
    return isDeviceApprovalScreenText(bodyText);
  }

  private isWrongPasswordMessage(bodyText: string): boolean {
    return isWrongPasswordMessageText(bodyText);
  }

  private isPasswordResetForm(bodyText: string): boolean {
    return isPasswordResetFormText(bodyText);
  }

  private isPasswordResetIntro(bodyText: string): boolean {
    return isPasswordResetIntroText(bodyText);
  }

  private isOtpChallenge(page: Page, bodyText: string): boolean {
    return page.url().toLowerCase().includes('/email-verification') || isOtpChallengeText(bodyText);
  }

  private isEmailVerificationRouteError(bodyText: string): boolean {
    return isEmailVerificationRouteErrorText(bodyText);
  }

  private waitForManualOtp(signal: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      this.manualOtpWaiter = resolve;
      this.manualOtpRejecter = reject;

      signal.addEventListener(
        'abort',
        () => {
          this.manualOtpWaiter = null;
          this.manualOtpRejecter = null;
          reject(new AuthCancelledError());
        },
        { once: true }
      );
    });
  }

  private async readBodyText(page: Page): Promise<string> {
    return page.locator('body').innerText({ timeout: 1_000 }).catch(() => '');
  }

  private shortPause(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      this.throwIfCancelled(signal);

      const timer = setTimeout(resolve, 1_000);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new AuthCancelledError());
        },
        { once: true }
      );
    });
  }

  private shortHydrationPause(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      this.throwIfCancelled(signal);

      const timer = setTimeout(resolve, 1_500);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new AuthCancelledError());
        },
        { once: true }
      );
    });
  }

  private throwIfCancelled(signal: AbortSignal): void {
    if (signal.aborted) {
      throw new AuthCancelledError();
    }
  }

  private succeed(message: string, passwordUpdated = false): AuthResult {
    const result: AuthResult = {
      success: true,
      status: 'success',
      passwordUpdated,
      finishedAt: new Date().toISOString()
    };

    this.state = {
      status: 'success',
      lastResult: result
    };
    this.emit('success', message, result);

    return result;
  }

  private fail(reason: string): AuthResult {
    const result: AuthResult = {
      success: false,
      status: 'failed',
      reason: redactSensitiveText(reason),
      finishedAt: new Date().toISOString()
    };

    this.state = {
      status: 'failed',
      lastResult: result
    };
    this.emit('failed', result.reason ?? 'Authorization failed.', result);

    return result;
  }

  private emit(status: AuthEvent['status'], message: string, result?: AuthResult): void {
    this.state = {
      ...this.state,
      status,
      lastResult: result ?? this.state.lastResult
    };
    this.emitToRenderer({
      status,
      message: redactSensitiveText(message),
      at: new Date().toISOString(),
      result
    });
  }

  private async cleanupActiveRun(): Promise<void> {
    await this.activeRun?.browser?.close().catch(() => undefined);
    this.activeRun = null;
    this.manualOtpWaiter = null;
    this.manualOtpRejecter = null;
  }
}
