import type { LeadEmailPayload } from "./lead-notifications";
import { escapeHtml } from "./email-format";
import { PLATFORM_NAME } from "./platform-brand";
import {
  emailActionButton,
  transactionalEmailLayout,
} from "./transactional-email";

export function agencyInvitationEmailPayload({
  agencyName,
  link,
  siteOrigin,
  recipient,
  senderEmail,
}: {
  agencyName: string;
  link: string;
  siteOrigin: string;
  recipient: string;
  senderEmail: string;
}): LeadEmailPayload {
  const intro = `${agencyName} te invită să faci parte din echipa sa în Următoarea Proprietate.`;
  const instructions =
    "Deschide invitația ca să îți creezi contul sau să te conectezi la contul existent. Apoi vei ajunge direct la profilul tău de agent.";
  const subject = `Invitație în echipa ${agencyName}`;
  return {
    from: `${PLATFORM_NAME} <${senderEmail}>`,
    to: [recipient],
    reply_to: senderEmail,
    subject,
    text: `${intro}\n\n${instructions}\n\nDeschide invitația: ${link}`,
    html: transactionalEmailLayout({
      siteOrigin,
      subject,
      preheader: `${agencyName} te invită în echipa sa pe Următoarea Proprietate.`,
      kicker: "ECHIPA AGENȚIEI",
      heading: "Invitație în echipă",
      introHtml: `<p style="margin:0;font-size:15px;line-height:1.7;overflow-wrap:anywhere">${escapeHtml(intro)}</p>`,
      bodyRows: `<tr><td style="padding:0 28px 30px"><p style="margin:0 0 24px;font-size:15px;line-height:1.8;color:#59695e">${escapeHtml(instructions)}</p><table role="presentation" cellpadding="0" cellspacing="0"><tr>${emailActionButton(link, "Deschide invitația", false, { wrapLabel: true })}</tr></table></td></tr>`,
      footer:
        "Ai primit acest email deoarece o agenție te-a invitat să faci parte din echipa sa.",
    }),
  };
}
