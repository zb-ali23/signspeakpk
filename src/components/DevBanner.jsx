import { DEV_MOCKS } from "../config/api.js";

// Always visible while development mocks are enabled, so mock data is never mistaken for real results.
export default function DevBanner() {
  if (!DEV_MOCKS) return null;
  return (
    <div className="dev-banner" role="note">
      <strong>DEV MOCK MODE.</strong> Sign in, history and feedback use this browser's storage only. This is not real authentication and no AI results are produced.
    </div>
  );
}
