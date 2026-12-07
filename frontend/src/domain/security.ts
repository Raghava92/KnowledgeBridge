import { z } from 'zod';

const id = z.string().min(1).max(512);
const encoded = z
  .string()
  .min(1)
  .max(200000)
  .regex(/^[A-Za-z0-9_-]+$/);
const descriptor = z.object({
  id: encoded,
  type: z.literal('public-key'),
  transports: z.array(z.enum(['usb', 'nfc', 'ble', 'internal', 'hybrid'])).optional(),
});
const requestOptionsSchema = z.object({
  challenge: encoded,
  rpId: z.string().min(1).max(253),
  timeout: z.number().positive().max(120000),
  allowCredentials: z.array(descriptor).max(100),
  userVerification: z.enum(['required', 'preferred', 'discouraged']),
});
const creationOptionsSchema = z.object({
  challenge: encoded,
  rp: z.object({ id: z.string().min(1).max(253), name: z.string().min(1).max(120) }),
  user: z.object({
    id: encoded,
    name: z.string().min(1).max(254),
    displayName: z.string().min(1).max(120),
  }),
  pubKeyCredParams: z
    .array(z.object({ type: z.literal('public-key'), alg: z.number().int() }))
    .min(1)
    .max(20),
  timeout: z.number().positive().max(120000),
  excludeCredentials: z.array(descriptor).max(100),
  authenticatorSelection: z.object({
    residentKey: z.enum(['required', 'preferred', 'discouraged']),
    requireResidentKey: z.boolean().optional(),
    userVerification: z.enum(['required', 'preferred', 'discouraged']),
    authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  }),
  attestation: z.enum(['none', 'direct', 'enterprise']),
});
const policySchema = z.object({
  revision: id,
  forceEmailMfa: z.boolean(),
  allowSyncedPasskeys: z.boolean(),
  allowHardwareKeys: z.boolean(),
});
export const securityProfileSchema = z.object({
  ownerId: id,
  revision: id,
  passwordEnabled: z.boolean(),
  emailCodeEnabled: z.boolean(),
  mfa: z.enum(['off', 'sms', 'totp', 'passkey']),
  phone: z.string().max(100).nullable(),
  recoveryEmail: z.string().max(254).nullable(),
  totpEnabled: z.boolean(),
  backupCodes: z.number().int().min(0).max(100).default(0),
  secondFactors: z
    .array(z.enum(['totp', 'passkey', 'sms']))
    .max(3)
    .default([]),
  secondFactorRequired: z.boolean().default(false),
  /** False while the server has second factors switched off (kb.security.second-factor-enabled). */
  secondFactorEnabled: z.boolean().default(true),
  smsAvailable: z.boolean().default(false),
  emailAvailable: z.boolean().default(false),
  /** Development only: codes are written to the backend console instead of being sent. */
  devDelivery: z.boolean().default(false),
  /** What is still missing before password sign-in may be switched off. */
  passwordOffMissing: z
    .array(z.enum(['passkey', 'recovery-email', 'phone', 'totp']))
    .max(4)
    .default([]),
  /** Whether the second factor follows each way of signing in, and whether the workspace forbids switching it off. */
  secondFactorLocked: z.boolean().default(false),
  secondFactorPassword: z.boolean().default(true),
  secondFactorPasskey: z.boolean().default(true),
  secondFactorEmail: z.boolean().default(true),
  /** Security setup that is still open (items this server cannot offer are not listed) and the reminder preference. */
  setupMissing: z
    .array(z.enum(['totp', 'passkey', 'recovery-email', 'phone', 'backup-codes']))
    .max(5)
    .default([]),
  setupComplete: z.boolean().default(false),
  remindersEnabled: z.boolean().default(true),
  passkeyRpId: z.string().max(253).optional(),
  passkeyOrigins: z.array(z.string().max(300)).max(20).default([]),
  passkeys: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(80),
        storage: z.enum(['synced', 'hardware']),
        createdAt: z.string().datetime(),
      }),
    )
    .max(100)
    .refine(
      (keys) => new Set(keys.map((key) => key.id)).size === keys.length,
      'Passkey identifiers must be unique.',
    ),
  policy: policySchema,
});
/** What a fresh or open workspace offers before sign-in: the first administrator, one-click demo accounts, sign-up. */
export const startOptionsSchema = z.object({
  firstAdmin: z.boolean().default(false),
  setupTokenRequired: z.boolean().default(false),
  /** Demo installations: a lost administrator can be replaced on the sign-in page with the setup token. */
  adminRecovery: z.boolean().default(false),
  signUp: z.boolean().default(false),
  demo: z
    .array(z.object({ role: z.enum(['ADMIN', 'USER']), label: z.string().min(1).max(60) }))
    .max(2)
    .default([]),
});
export type StartOptions = z.infer<typeof startOptionsSchema>;
export const publicAuthSchema = z.object({
  methods: z
    .array(z.enum(['password', 'email-code', 'passkey']))
    .min(1)
    .max(3)
    .refine((methods) => new Set(methods).size === methods.length, 'Methods must be unique.'),
  /** Methods that are listed but cannot work on this server (for example e-mail codes without an e-mail server). */
  unavailable: z
    .array(z.enum(['password', 'email-code', 'passkey']))
    .max(3)
    .default([]),
  recovery: z
    .array(z.enum(['backup-code', 'recovery-email']))
    .max(2)
    .default([]),
  secondFactorRequired: z.boolean().default(true),
  /** Single sign-on providers an administrator has switched on. */
  sso: z
    .array(
      z.object({ id: z.enum(['google', 'microsoft', 'okta']), name: z.string().min(1).max(40) }),
    )
    .max(3)
    .default([]),
});
export const securityCommandSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('login'),
    email: z.string().trim().email().max(254),
    method: z.enum([
      'password',
      'email-code',
      'passkey',
      'backup-code',
      'recovery-email',
      'password-reset',
    ]),
    password: z.string().min(1).max(128).optional(),
  }),
  z.object({
    action: z.literal('phone'),
    revision: id,
    value: z.string().regex(/^\+[1-9]\d{7,14}$/),
  }),
  z.object({
    action: z.literal('recovery-email'),
    revision: id,
    value: z.string().trim().email().max(254),
  }),
  z.object({ action: z.literal('totp'), revision: id }),
  z.object({
    action: z.literal('preferences'),
    revision: id,
    passwordEnabled: z.boolean(),
    emailCodeEnabled: z.boolean(),
    mfa: z.enum(['off', 'sms', 'totp', 'passkey']),
    secondFactorPassword: z.boolean().optional(),
    secondFactorPasskey: z.boolean().optional(),
    secondFactorEmail: z.boolean().optional(),
    remindersEnabled: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('register-passkey'),
    revision: id,
    name: z.string().trim().min(1).max(80),
    storage: z.enum(['synced', 'hardware']),
  }),
  z.object({
    action: z.literal('remove-method'),
    revision: id,
    method: z.enum(['phone', 'recovery-email', 'totp', 'passkey']),
    credentialId: id.optional(),
  }),
  z.object({ action: z.literal('workspace-policy'), policy: policySchema }),
  // Proving who you are again before sensitive actions (deleting for good, changing models, people or privacy rules).
  z.object({ action: z.literal('confirm-identity') }),
  z.object({ action: z.literal('backup-codes'), revision: id }),
  z.object({ action: z.literal('delete-backup-codes'), revision: id }),
  z.object({ action: z.literal('new-password'), value: z.string().min(12).max(75) }),
  z.object({ action: z.literal('password-by-email') }),
]);
const alternativesSchema = z
  .array(z.enum(['totp', 'sms', 'password', 'passkey', 'email-code']))
  .max(5);
const challengeBase = { flowId: id, expiresAt: z.string().datetime() };
export const securityFlowSchema = z
  .discriminatedUnion('step', [
    z.object({
      step: z.literal('code'),
      ...challengeBase,
      method: z.enum(['email', 'sms', 'totp', 'backup']),
      purpose: z.enum([
        'sign-in',
        'verify-contact',
        'verify-authenticator',
        'confirm-change',
        'recover',
        'reset',
      ]),
      destination: z.string().max(254).optional(),
      alternatives: alternativesSchema.optional(),
      devDelivery: z.boolean().optional(),
      qrImage: z
        .string()
        .max(200000)
        .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
        .optional(),
      setupKey: z
        .string()
        .max(128)
        .regex(/^[A-Z2-7]+$/)
        .optional(),
    }),
    z.object({
      step: z.literal('password'),
      ...challengeBase,
      alternatives: alternativesSchema.optional(),
    }),
    z.object({ step: z.literal('new-password'), ...challengeBase }),
    z.object({
      step: z.literal('passkey'),
      ...challengeBase,
      options: requestOptionsSchema,
      alternatives: alternativesSchema.optional(),
    }),
    z.object({
      step: z.literal('register-passkey'),
      ...challengeBase,
      options: creationOptionsSchema,
    }),
    z.object({
      step: z.literal('complete'),
      result: z.enum(['signed-in', 'updated', 'recovery']),
      backupCodes: z.array(z.string().min(6).max(40)).max(20).optional(),
    }),
  ])
  .superRefine((flow, context) => {
    if (
      flow.step === 'code' &&
      (flow.qrImage || flow.setupKey) &&
      (flow.method !== 'totp' || flow.purpose !== 'verify-authenticator')
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Setup material is only allowed during authenticator enrollment.',
      });
  });
export const securityProofSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('code'), value: z.string().regex(/^[A-Za-z0-9 -]{6,24}$/) }),
    z.object({
      kind: z.literal('switch'),
      to: z.enum(['totp', 'sms', 'password', 'passkey', 'email-code']),
    }),
    z.object({ kind: z.literal('resend') }),
    z.object({ kind: z.literal('new-password'), value: z.string().min(12).max(75) }),
    z.object({ kind: z.literal('password'), value: z.string().min(1).max(128) }),
    z.object({
      kind: z.literal('credential'),
      id: encoded,
      rawId: encoded,
      type: z.literal('public-key'),
      clientDataJSON: encoded,
      authenticatorData: encoded.optional(),
      signature: encoded.optional(),
      userHandle: encoded.nullable().optional(),
      attestationObject: encoded.optional(),
    }),
  ])
  .superRefine((proof, context) => {
    if (proof.kind !== 'credential') return;
    const assertion = Boolean(proof.authenticatorData && proof.signature);
    const registration = Boolean(proof.attestationObject);
    if (
      assertion === registration ||
      (registration && (proof.authenticatorData || proof.signature || proof.userHandle))
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Supply either a registration or a complete assertion.',
      });
  });
export type SecurityProfile = z.infer<typeof securityProfileSchema>;
export type SecurityCommand = z.infer<typeof securityCommandSchema>;
export type SecurityFlow = z.infer<typeof securityFlowSchema>;
export type SecurityProof = z.infer<typeof securityProofSchema>;
export type WorkspaceSecurityPolicy = z.infer<typeof policySchema>;
