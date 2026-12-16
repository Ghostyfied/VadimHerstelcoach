import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import styles from './navigation-rail.module.css';

const practitionerEntries = [
  { to: '/clients', label: 'rail.clients' },
  { to: '/library', label: 'rail.library' },
] as const;
const ownerEntries = [
  { to: '/practitioners', label: 'rail.practitioners' },
  { to: '/team-overview', label: 'rail.teamOverview' },
] as const;

/**
 * The practitioner's navigation: the client list and the exercise library, and for the owner also
 * the practitioners and the team overview. The entry of the page shown, or of a page under it, is marked as the current one.
 */
export function NavigationRail({ isOwner }: { isOwner: boolean }) {
  const { t } = useTranslation();
  const entries = isOwner ? [...practitionerEntries, ...ownerEntries] : practitionerEntries;

  return (
    <nav className={styles.rail} aria-label={t('rail.label')}>
      {entries.map(({ to, label }) => (
        <NavLink key={to} to={to} className={styles.entry}>
          {t(label)}
        </NavLink>
      ))}
    </nav>
  );
}
