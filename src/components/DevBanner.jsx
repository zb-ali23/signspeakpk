import { useSettings } from "../contexts/SettingsContext.jsx";
import { DEV_MOCKS } from "../config/api.js";

// Always visible while development mocks are enabled, so mock data is never mistaken for real results.
export default function DevBanner() {
  const { t } = useSettings();
  if (!DEV_MOCKS) return null;
  return (
    <div className="dev-banner" role="note">
      <strong>{t("Development mock mode")}</strong> {t("Sign-in, history and feedback are simulated in this browser. AI services are unavailable in mock mode.")}
    </div>
  );
}
