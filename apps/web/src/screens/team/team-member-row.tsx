import type { TeamMember } from '@herstelcoach/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import rowStyles from '../../ui/person-row.module.css';
import listStyles from '../../ui/separated-list.module.css';

interface TeamMemberRowProps {
  member: TeamMember;
  /** Whether the member is the person signed in. */
  own: boolean;
  /** What can be done about the member, beside them. */
  children?: ReactNode;
}

/**
 * A member of a client's treatment team as a practitioner sees them, in a separated list: name,
 * role label, and that their account is not active when it is not.
 */
export function TeamMemberRow({ member, own, children }: TeamMemberRowProps) {
  const { t } = useTranslation();

  return (
    <li className={`${listStyles.item} ${rowStyles.row}`}>
      <div className={rowStyles.who}>
        <span className={rowStyles.name}>
          <strong>{member.name}</strong>
          {own && <span>{t('teamMember.you')}</span>}
        </span>
        <span>{t(`roleLabels.${member.roleLabel}`)}</span>
        {!member.active && <span>{t('teamMember.inactive')}</span>}
      </div>
      {children}
    </li>
  );
}
