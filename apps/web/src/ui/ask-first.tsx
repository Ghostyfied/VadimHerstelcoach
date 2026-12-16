import styles from './ask-first.module.css';
import { Button } from './button.tsx';
import formStyles from './form.module.css';

interface AskFirstProps {
  /** What the action does, in the screen's own words. */
  question: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A question before an action that signs someone out or makes them set up again, or that the
 * person asking cannot undo themself: what it does, a button to do it and one to leave things as
 * they are. It stands where the action's own button stood; an action that is undone as easily as
 * it is done asks nothing.
 */
export function AskFirst({
  question,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: AskFirstProps) {
  return (
    <div className={styles.ask}>
      <p className={`${styles.question} ${formStyles.narrow}`}>{question}</p>
      <div className={formStyles.actions}>
        <Button variant="secondary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}
