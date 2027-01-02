import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/confirm-dialog.tsx';

/** For LAST_CEO: a company always keeps one CEO (D37). There is nothing to send again. */
export function LastCeoDialog(props: {
  open: boolean;
  onClose: () => void;
  /** Where the focus goes when it closes. */
  onClosed: () => void;
  /** Not on the list of members itself, where the person is already (D195). */
  onGoToMembers?: (() => void) | undefined;
}): ReactNode {
  const { t } = useTranslation('companies');
  return (
    <ConfirmDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onClosed={props.onClosed}
      title={t('lastCeo.title')}
      text={t('lastCeo.text')}
      back={t('lastCeo.close')}
      confirm={props.onGoToMembers && t('lastCeo.goToMembers')}
      confirmVariant="default"
      onConfirm={() => props.onGoToMembers?.()}
    />
  );
}
