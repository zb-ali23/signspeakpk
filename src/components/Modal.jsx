import { useEffect, useId, useRef } from "react";

const focusable = "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

function tabStops(dialog) {
  return [...dialog.querySelectorAll(focusable)].filter((element) => element.getClientRects().length);
}

export default function Modal({ open, title, children, actions, onClose, labelledBy }) {
  const ref = useRef(null);
  const autoId = useId();
  const id = labelledBy || autoId;
  useEffect(() => {
    if (!open) return undefined;
    const dialog = ref.current;
    dialog.showModal();
    (tabStops(dialog)[0] || dialog).focus();
    return () => dialog.close();
  }, [open]);

  function handleTab(event) {
    if (event.key !== "Tab") return;
    const dialog = event.currentTarget;
    const items = tabStops(dialog);
    const first = items[0];
    const last = items.at(-1);
    if (!first || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      ((event.shiftKey ? last : first) || dialog).focus();
    }
  }

  function closeFromBackdrop(event) {
    const dialog = event.currentTarget;
    if (dialog !== event.target) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      onClose?.();
    }
  }

  return (
    <dialog className="modal" aria-labelledby={id} ref={ref} onKeyDown={handleTab}
      onCancel={(event) => { event.preventDefault(); onClose?.(); }}
      onClick={closeFromBackdrop}>
      <h2 id={id}>{title}</h2>
      {open && children}
      {open && actions && <div className="modal-actions">{actions}</div>}
    </dialog>
  );
}
