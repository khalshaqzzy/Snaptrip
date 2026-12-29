import { GoogleAuth } from 'google-auth-library';

const CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

const PERMANENT_CODES = new Set([
  'ENOENT',
  'EACCES',
  'EISDIR',
  'ERR_INVALID_ARG_TYPE',
  'MISSING_CREDENTIALS',
  'invalid_grant',
  'invalid_client',
  'unauthorized_client',
  'invalid_scope',
]);

/** True when a Google Cloud auth failure is a permanent configuration/credential error. */
export function isPermanentAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as {
    code?: string | number;
    status?: number;
    response?: { status?: number; data?: { error?: string } };
    message?: string;
  };
  const status = e.response?.status ?? (typeof e.status === 'number' ? e.status : undefined);
  if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return true;
  }
  if (
    typeof e.code === 'string' &&
    (PERMANENT_CODES.has(e.code) || e.code.startsWith('ERR_OSSL_'))
  ) {
    return true;
  }
  const oauthErr = e.response?.data?.error;
  if (typeof oauthErr === 'string' && PERMANENT_CODES.has(oauthErr)) return true;
  const msg = e.message ?? '';
  return /could not load the default credentials|unable to find credentials|invalid json key file|invalid_grant|invalid_client|ENOENT/i.test(
    msg,
  );
}

/** Safe non-secret diagnostic code for auth failures (never logs raw tokens or messages). */
export function authErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'unknown';
  const e = error as {
    code?: string | number;
    status?: number;
    response?: { status?: number; data?: { error?: string } };
    name?: string;
  };
  const status = e.response?.status ?? (typeof e.status === 'number' ? e.status : undefined);
  if (status !== undefined) return `http_${status}`;
  if (typeof e.response?.data?.error === 'string') return e.response.data.error;
  if (e.code !== undefined) return String(e.code);
  return e.name ?? 'unknown';
}

/** Obtains OAuth2 bearer tokens for Google Cloud Vertex AI. Replaced in tests. */
export abstract class CloudAuth {
  abstract token(): Promise<string>;
}

export class GoogleCloudAuth extends CloudAuth {
  private readonly auth = new GoogleAuth({ scopes: [CLOUD_SCOPE] });

  async token(): Promise<string> {
    const client = await this.auth.getClient();
    const { token } = await client.getAccessToken();
    if (!token)
      throw Object.assign(new Error('Empty Google Cloud access token'), { code: 'empty' });
    return token;
  }
}
