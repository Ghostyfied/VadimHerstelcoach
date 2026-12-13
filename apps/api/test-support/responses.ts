import { errorEnvelopeSchema } from '@herstelcoach/shared';

/** The error code of a response that carries the error envelope. */
export async function errorCodeOf(response: Response): Promise<string> {
  return errorEnvelopeSchema.parse(await response.json()).error.code;
}

/** The session token a response's cookie carries. */
export function cookieTokenOf(response: Response): string {
  const match = /^__Host-session=([^;]+);/.exec(response.headers.get('Set-Cookie') ?? '');
  if (match?.[1] === undefined) {
    throw new Error('The response sets no session cookie.');
  }
  return match[1];
}
