// Notice before text or audio is sent to an external speech or AI service (SRS FR 47, BR 14, SEC 15).
import { ShieldCheck } from "lucide-react";
import Modal from "./Modal.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function ConsentDialog({ open, onAccept, onDecline, purpose, once = false }) {
  const { t } = useSettings();
  return (
    <Modal open={open} title={t("externalServiceTitle")} onClose={onDecline}
      actions={<>
        <button className="btn btn-secondary" onClick={onDecline}>{t("decline")}</button>
        <button className="btn btn-primary" onClick={onAccept}><ShieldCheck size={18} />{t("continue")}</button>
      </>}>
      <p>{purpose}</p>
      <p className="muted" style={{ marginBottom: 0 }}>{t(once ? "This choice applies only to this session." : "externalServiceChoice")}</p>
    </Modal>
  );
}
