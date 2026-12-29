import toast from 'react-hot-toast';
import { leadsApi } from '../../api/leads';

/**
 * Deleting a lead is a soft delete (it goes to the trash and keeps its audit
 * history), so the confirmation toast offers a one-click Undo.
 */
export const showLeadDeletedToast = (leadId: string, onRestored: () => void) =>
  toast(
    (t) => (
      <span className="flex items-center gap-3 text-sm">
        Lead moved to trash
        <button
          type="button"
          className="font-semibold underline underline-offset-2"
          onClick={async () => {
            toast.dismiss(t.id);
            try {
              await leadsApi.restoreLead(leadId);
              onRestored();
              toast.success('Lead restored');
            } catch {
              toast.error('Could not restore lead');
            }
          }}
        >
          Undo
        </button>
      </span>
    ),
    { duration: 8000 }
  );
