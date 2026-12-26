import { Suspense } from "react";
import { Outlet } from "react-router-dom";
import { PageLoader } from "../components/Feedback.jsx";

// The outlet's new page root owns its CSS entrance once it is ready to display.
// Leaving the outlet unkeyed preserves the active page on hash and search changes.
export default function RouteOutlet() {
  return <Suspense fallback={<PageLoader />}><Outlet /></Suspense>;
}
