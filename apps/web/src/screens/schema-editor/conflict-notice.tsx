import type { SchemaView } from '@herstelcoach/shared';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../language/language-provider.tsx';
import { Button } from '../../ui/button.tsx';
import { Notice } from '../../ui/error-notice.tsx';
import { momentOf } from '../client-home/when.ts';
import styles from './schema-editor.module.css';

type Version = NonNullable<SchemaView['version']>;

/**
 * A save that met a version saved since the draft's own: who saved it and when, and the two
 * choices — the draft sent again on top of it, or put aside for it.
 */
export function NewerVersionNotice({
  version,
  onSaveOver,
  onDiscard,
}: {
  version: Version;
  onSaveOver: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const { language } = useLanguage();

  return (
    <>
      <Notice>
        {t('schemaEditor.conflictNewer', {
          name: version.savedBy.name,
          when: momentOf(version.savedAt, language),
        })}
      </Notice>
      <div className={styles.actions}>
        <Button variant="primary" size="large" onClick={onSaveOver}>
          {t('schemaEditor.saveMineOver')}
        </Button>
        <Button variant="secondary" size="large" onClick={onDiscard}>
          {t('schemaEditor.discardMine')}
        </Button>
      </div>
    </>
  );
}

/** A save that met no newer version: an exercise it adds was archived since it was picked. */
export function ArchivedNotice() {
  const { t } = useTranslation();

  return <Notice>{t('schemaEditor.conflictArchived')}</Notice>;
}
