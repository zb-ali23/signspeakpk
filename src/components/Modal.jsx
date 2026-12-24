import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { afterMotion } from "../utils/motion.js";

const focusable = "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

function tabStops(dialog) {
  return [...dialog.querySelectorAll(focusable)].filter((element) => element.getClientRects().length);
}

export default function Modal({ open, title, children, actions, onClose, labelledBy }) {
  const ref = useRef(null);
  const lastContent = useRef(null);
  const [retainContent, setRetainContent] = useState(false);
  const autoId = useId();
  const id = labelledBy || autoId;
  useLayoutEffect(() => {
    if (open) lastContent.current = { title, children, actions };
  }, [open, title, children, actions]);

  useEffect(() => {
    const dialog = ref.current;
    if (!open) {
      if (!lastContent.current) return undefined;
      return afterMotion(dialog, () => {
        lastContent.current = null;
        setRetainContent(false);
      });
    }
    setRetainContent(true);
    dialog.showModal();
    (tabStops(dialog)[0] || dialog).focus();
    return () => dialog.close();
  }, [open]);

  const content = open ? { title, children, actions } : retainContent ? lastContent.current : null;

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
    <dialog className="modal" aria-labelledby={id} aria-hidden={open ? undefined : true}
      inert={open ? undefined : ""} ref={ref} onKeyDown={handleTab}
      onCancel={(event) => { event.preventDefault(); onClose?.(); }}
      onClick={closeFromBackdrop}>
      {content && <h2 id={id}>{content.title}</h2>}
      {content?.children}
      {content?.actions && <div className="modal-actions">{content.actions}</div>}
    </dialog>
  );
}
