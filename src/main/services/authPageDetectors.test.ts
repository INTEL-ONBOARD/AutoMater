import { describe, expect, it } from 'vitest';
import {
  isDeviceApprovalScreenText,
  isEmailVerificationRouteErrorText,
  isOtpChallengeText,
  isPasswordResetFormText,
  isPasswordResetIntroText,
  isWrongPasswordMessageText
} from './authPageDetectors';

describe('auth page detectors', () => {
  it('detects the ChatGPT device approval screen', () => {
    expect(
      isDeviceApprovalScreenText(
        "Approve on your iPhone We've sent a notification to your device. Open the ChatGPT app on it to continue. Resend prompt Try with email"
      )
    ).toBe(true);
  });

  it('detects wrong password messages', () => {
    expect(isWrongPasswordMessageText('The email or password you entered is incorrect.')).toBe(true);
  });

  it('detects generic incorrect email and password messages', () => {
    expect(isWrongPasswordMessageText('Incorrect email and password. Please try again.')).toBe(true);
    expect(isWrongPasswordMessageText('Incorrect email or password')).toBe(true);
    expect(isWrongPasswordMessageText("Couldn't sign you in")).toBe(true);
  });

  it('detects password reset forms', () => {
    expect(isPasswordResetFormText('Create a new password Confirm password Continue')).toBe(true);
  });

  it('detects the reset password intro page', () => {
    expect(
      isPasswordResetIntroText('Reset password Click “Continue” to reset your password for user@example.com Continue')
    ).toBe(true);
  });

  it('detects email OTP challenge pages', () => {
    expect(
      isOtpChallengeText('Check your inbox Enter the verification code we just sent to user@example.com Code Continue')
    ).toBe(true);
  });

  it('does not treat email OTP resend pages as device approval screens', () => {
    const bodyText =
      'Check your inbox Enter the verification code we just sent to user@example.com Code Continue Resend email';

    expect(isOtpChallengeText(bodyText)).toBe(true);
    expect(isDeviceApprovalScreenText(bodyText)).toBe(false);
  });

  it('detects OpenAI email verification route errors', () => {
    expect(
      isEmailVerificationRouteErrorText(
        'Route Error (405 Method Not Allowed): You made a POST request to /email-verification but did not provide an action for route EMAIL_VERIFICATION'
      )
    ).toBe(true);
  });

  it('detects OpenAI invalid auth step errors', () => {
    expect(
      isEmailVerificationRouteErrorText(
        'Oops, an error occurred! An error occurred during authentication (invalid_auth_step). Please try again.'
      )
    ).toBe(true);
  });
});
