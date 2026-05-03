export function isDeviceApprovalScreenText(bodyText: string): boolean {
  return /approve on your|notification to your device|open the chatgpt app|resend prompt|try with email/i.test(
    bodyText
  );
}

export function isWrongPasswordMessageText(bodyText: string): boolean {
  return (
    /wrong password|incorrect password|invalid password|password is incorrect/i.test(bodyText) ||
    /email\s+(or|and)\s+password.*(incorrect|invalid|wrong)/i.test(bodyText) ||
    /(incorrect|invalid|wrong).*email\s+(or|and)\s+password/i.test(bodyText) ||
    /couldn['’]?t sign you in|unable to sign you in|we couldn['’]?t log you in/i.test(bodyText)
  );
}

export function isPasswordResetFormText(bodyText: string): boolean {
  return /new password|confirm password|reset your password|create a new password|choose a new password|set a new password/i.test(
    bodyText
  );
}

export function isPasswordResetIntroText(bodyText: string): boolean {
  return /reset password/i.test(bodyText) && /click\s+["“”']?continue["“”']?\s+to reset your password/i.test(bodyText);
}

export function isOtpChallengeText(bodyText: string): boolean {
  return /check your inbox|verification code|enter the code|enter.*code|resend email|email verification/i.test(
    bodyText
  );
}

export function isEmailVerificationRouteErrorText(bodyText: string): boolean {
  return (
    /405 Method Not Allowed|did not provide an [`'"]?action[`'"]? for route|EMAIL_VERIFICATION/i.test(bodyText) ||
    /invalid_auth_step|error occurred during authentication/i.test(bodyText)
  );
}
