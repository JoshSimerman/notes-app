import { useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";
import { Modal } from "./Primitives";

export function EmptyTrashDialog({
  count,
  onEmpty,
  onClose,
}: {
  count: number;
  onEmpty: () => Promise<void>;
  onClose: () => void;
}) {
  const [emptying, setEmptying] = useState(false);
  async function empty() {
    setEmptying(true);
    await onEmpty();
    onClose();
  }
  return (
    <Modal
      title="Empty trash"
      onClose={() => !emptying && onClose()}
      className="confirm-modal"
    >
      <h2>Empty the trash?</h2>
      <p>
        {count} {count === 1 ? "note" : "notes"} will be permanently deleted.
        This can't be undone.
      </p>
      <div className="confirm-actions">
        <button className="text-button" disabled={emptying} onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary danger"
          disabled={emptying}
          onClick={() => void empty()}
        >
          {emptying ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Trash2 size={17} />
          )}
          Delete forever
        </button>
      </div>
    </Modal>
  );
}
