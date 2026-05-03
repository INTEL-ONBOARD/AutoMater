export type AuthStatus =
  | 'idle'
  | 'running'
  | 'approval_email'
  | 'otp_waiting'
  | 'manual_otp_required'
  | 'password_reset'
  | 'verifying'
  | 'success'
  | 'failed';

export type Profile = {
  id: string;
  label: string;
  email: string;
  createdAt: string;
  updatedAt: string;
};

export type ProfileInput = {
  label: string;
  email: string;
  password: string;
};

export type ProfileUpdateInput = {
  id: string;
  label: string;
  email: string;
  password?: string;
};

export type AuthRequest = {
  profileId: string;
  loginUrl: string;
  headless: boolean;
  autoResetPassword: boolean;
};

export type AuthResult = {
  success: boolean;
  status: AuthStatus;
  reason?: string;
  passwordUpdated?: boolean;
  finishedAt: string;
};

export type AuthEvent = {
  status: AuthStatus;
  message: string;
  at: string;
  result?: AuthResult;
};

export type AuthRuntimeState = {
  status: AuthStatus;
  currentProfileId?: string;
  startedAt?: string;
  lastResult?: AuthResult;
};

export type OtpLookupResult = {
  otp: string | null;
  attempts: number;
};

export type AutomaterApi = {
  profilesList: () => Promise<Profile[]>;
  profilesCreate: (input: ProfileInput) => Promise<Profile>;
  profilesUpdate: (input: ProfileUpdateInput) => Promise<Profile>;
  profilesDelete: (id: string) => Promise<{ ok: true }>;
  authStart: (request: AuthRequest) => Promise<AuthResult>;
  authCancel: () => Promise<{ ok: true }>;
  authStatus: () => Promise<AuthRuntimeState>;
  authSubmitManualOtp: (otp: string) => Promise<{ ok: true }>;
  onAuthEvent: (handler: (event: AuthEvent) => void) => () => void;
};
