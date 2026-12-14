import type { ApiErrorCode } from '../api/api-client.ts';
import { Button } from './button.tsx';
import { ErrorNotice } from './error-notice.tsx';
import styles from './load-failed.module.css';

interface LoadFailedProps {
  /** What the load failed with. */
  code: ApiErrorCode;
  /** The page's own words for trying again. */
  retryLabel: string;
  onRetry: () => void;
}

/** A load that failed: the text for its code, and a button that tries again. */
export function LoadFailed({ code, retryLabel, onRetry }: LoadFailedProps) {
  return (
    <div className={styles.failed}>
      <ErrorNotice code={code} />
      <div>
        <Button variant="secondary" onClick={onRetry}>
          {retryLabel}
        </Button>
      </div>
    </div>
  );
}
