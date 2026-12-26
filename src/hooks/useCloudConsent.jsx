import { useCallback, useEffect, useRef, useState } from "react";
import ConsentDialog from "../components/ConsentDialog.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";

export function useCloudConsent(service = "browserStt", { once = false } = {}) {
  const { consents, setConsent, t } = useSettings();
  const { notify } = useToast();
  const [purpose, setPurpose] = useState("");
  const resolver = useRef(null);
  const consent = once ? null : consents[service] ?? null;

  useEffect(() => () => resolver.current?.(false), []);

  const requestConsent = useCallback((why) => {
    if (consent !== null) return Promise.resolve(consent);
    if (resolver.current) return Promise.resolve(false);
    setPurpose(why);
    return new Promise((resolve) => { resolver.current = resolve; });
  }, [consent]);

  const finish = async (allowed) => {
    const resolve = resolver.current;
    if (!resolve) return;
    setPurpose("");
    try {
      if (!once) await setConsent(service, allowed);
      resolve(allowed);
    } catch (err) {
      notify(t(err.message), "error");
      resolve(false);
    } finally {
      resolver.current = null;
    }
  };

  const dialog = <ConsentDialog open={Boolean(purpose)} purpose={purpose} once={once}
    onAccept={() => finish(true)} onDecline={() => finish(false)} />;
  return { requestConsent, consentDialog: dialog, consent };
}

