import type { SecurityFlow, SecurityProof } from '../../domain/security';
import { ServiceError } from '../../services/errors';

function decode(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)).buffer;
}
/** Password managers hand back ArrayBuffers, typed arrays or Node-style buffers; all of them are read as bytes. */
function bytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  return value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}
function encode(value: ArrayBuffer | ArrayBufferView): string {
  return btoa(Array.from(bytes(value), (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** True when the page's host may use this relying-party id (the host equals it or is a subdomain of it). */
export function hostMatches(rpId: string, hostname: string = window.location.hostname): boolean {
  return hostname === rpId || hostname.endsWith('.' + rpId);
}

/** Turns what the browser or password manager threw into a message that says what to do. Never includes key material. */
export function explainPasskeyFailure(
  error: unknown,
  creating: boolean,
  rpId: string,
): ServiceError {
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name: unknown }).name)
      : 'Error';
  if (name === 'AbortError') return new ServiceError('cancelled');
  if (name === 'NotAllowedError') {
    return new ServiceError(
      'cancelled',
      creating
        ? 'The passkey was not created: the request was cancelled, timed out or declined. Click Continue with passkey again and approve it in your password manager or browser window.'
        : 'The passkey was not used: the request was cancelled, timed out or declined. Try again and approve it in your password manager or browser window.',
    );
  }
  if (name === 'InvalidStateError') {
    return new ServiceError(
      'validation',
      creating
        ? 'A passkey for this account already exists on that device or password manager. Choose another password manager or remove the old passkey first.'
        : 'No passkey for this site was found there. Choose the passkey you registered, or use another sign-in method.',
    );
  }
  if (name === 'SecurityError') {
    return new ServiceError(
      'validation',
      'This page is at "' +
        window.location.hostname +
        '" but the workspace passkeys belong to "' +
        rpId +
        '". Open KnowledgeBridge at its configured address (https://' +
        rpId +
        ' or http://localhost for local use).',
    );
  }
  if (name === 'NotSupportedError' || name === 'ConstraintError') {
    return new ServiceError(
      'unavailable',
      "Your browser or password manager cannot create this kind of passkey. Try another password manager, a security key, or this device's own passkeys.",
    );
  }
  return new ServiceError(
    'unexpected',
    'The passkey window failed (' +
      name +
      '). Check that your password manager extension is unlocked and allowed on this site, then try again.',
  );
}

export async function completePasskey(
  flow: Extract<SecurityFlow, { step: 'passkey' | 'register-passkey' }>,
  signal: AbortSignal,
): Promise<SecurityProof> {
  if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials)
    throw new ServiceError(
      'unavailable',
      'Passkeys need a secure connection (https, or http://localhost) and a supported browser.',
    );
  const creating = flow.step === 'register-passkey';
  const rpId = flow.step === 'passkey' ? flow.options.rpId : flow.options.rp.id;
  if (!hostMatches(rpId)) throw explainPasskeyFailure({ name: 'SecurityError' }, creating, rpId);
  const descriptor = (item: {
    id: string;
    type: 'public-key';
    transports?: AuthenticatorTransport[] | undefined;
  }): PublicKeyCredentialDescriptor => ({
    id: decode(item.id),
    type: item.type,
    ...(item.transports ? { transports: item.transports } : {}),
  });
  let credential: Credential | null;
  try {
    credential =
      flow.step === 'passkey'
        ? await navigator.credentials.get({
            signal,
            publicKey: {
              challenge: decode(flow.options.challenge),
              rpId: flow.options.rpId,
              timeout: flow.options.timeout,
              userVerification: flow.options.userVerification,
              allowCredentials: flow.options.allowCredentials.map(descriptor),
            },
          })
        : await navigator.credentials.create({
            signal,
            publicKey: {
              challenge: decode(flow.options.challenge),
              rp: flow.options.rp,
              user: {
                id: decode(flow.options.user.id),
                name: flow.options.user.name,
                displayName: flow.options.user.displayName,
              },
              pubKeyCredParams: flow.options.pubKeyCredParams,
              timeout: flow.options.timeout,
              attestation: flow.options.attestation,
              excludeCredentials: flow.options.excludeCredentials.map(descriptor),
              authenticatorSelection: {
                residentKey: flow.options.authenticatorSelection.residentKey,
                ...(flow.options.authenticatorSelection.requireResidentKey !== undefined
                  ? { requireResidentKey: flow.options.authenticatorSelection.requireResidentKey }
                  : {}),
                userVerification: flow.options.authenticatorSelection.userVerification,
                ...(flow.options.authenticatorSelection.authenticatorAttachment
                  ? {
                      authenticatorAttachment:
                        flow.options.authenticatorSelection.authenticatorAttachment,
                    }
                  : {}),
              },
            },
          });
  } catch (error) {
    throw explainPasskeyFailure(error, creating, rpId);
  }
  // Password-manager extensions return their own objects, so shapes are checked instead of using instanceof.
  const result = credential as
    | (Credential & { rawId?: ArrayBuffer | ArrayBufferView; response?: Record<string, unknown> })
    | null;
  const response = result?.response;
  if (
    !result ||
    !response ||
    !result.rawId ||
    !(response.clientDataJSON instanceof ArrayBuffer || ArrayBuffer.isView(response.clientDataJSON))
  )
    throw new ServiceError('cancelled');
  const base = {
    kind: 'credential' as const,
    id: result.id,
    rawId: encode(result.rawId),
    type: 'public-key' as const,
    clientDataJSON: encode(response.clientDataJSON as ArrayBuffer),
  };
  if (response.attestationObject)
    return { ...base, attestationObject: encode(response.attestationObject as ArrayBuffer) };
  if (response.authenticatorData && response.signature) {
    return {
      ...base,
      authenticatorData: encode(response.authenticatorData as ArrayBuffer),
      signature: encode(response.signature as ArrayBuffer),
      userHandle: response.userHandle ? encode(response.userHandle as ArrayBuffer) : null,
    };
  }
  throw new ServiceError('invalid-response');
}
