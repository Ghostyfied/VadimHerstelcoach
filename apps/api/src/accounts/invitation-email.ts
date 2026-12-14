import type { Mailer } from '../mail/mailer.ts';
import type { NewInvitation } from './invitations.service.ts';
import { linkTo } from './links.ts';

/**
 * Sends an invitation's link to its recipient, in the recipient's language: the link is built
 * from the public base address and the token, which goes no further than the email. Answers
 * whether the mailer handed it on. A caller sends once the transaction that stored the link has
 * committed, so that a failed send leaves the link stored and a new one can be sent.
 */
export function sendInvitationEmail(
  { mailer, publicBaseUrl }: { readonly mailer: Mailer; readonly publicBaseUrl: string },
  { token, recipient }: NewInvitation,
): Promise<boolean> {
  return mailer.send({
    to: recipient.email,
    toName: recipient.name,
    template: 'invitation',
    language: recipient.language,
    link: linkTo(publicBaseUrl, 'invitation', token),
  });
}
