import { useToast } from "../contexts/ToastContext.jsx";
import { Suspense, useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import Sidebar, { NAV } from "../components/Sidebar.jsx";
import Navbar from "../components/Navbar.jsx";
import DevBanner from "../components/DevBanner.jsx";
import { PageLoader } from "../components/Feedback.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import "../styles/dashboard.css";
import "../styles/workspace.css";

export default function AppLayout() {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef(null);
  const main = useRef(null);
  const { logout } = useAuth();
  const { t } = useSettings();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const pagePath = pathname.replace(/\/$/, "");
  const recognition = pagePath === "/app/recognition";
  const videoCall = pagePath === "/app/video-call";
  const history = pagePath === "/app/history";
  const signTranslation = pagePath === "/app/text-to-sign" || pagePath === "/app/voice-to-sign";
  const supportingPage = pagePath !== "/app" && !recognition && !signTranslation && !videoCall && !history;
  const previousPath = useRef(pathname);
  const current = [...NAV, { to: "/app/profile", key: "profile" }, { to: "/app/settings", key: "settings" },
    { to: "/app/admin/accounts", key: "accounts" }, { to: "/app/change-password", key: "changePassword" },
    { to: "/app/m6-review", key: "Private M6 prototype" }].find((item) => item.to === pagePath);
  const title = t(current?.key || "Page not found");
  const { notify } = useToast();
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    drawer.current?.close();
    main.current?.focus();
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 960px)");
    const closeOnResize = (event) => { if (!event.matches) drawer.current?.close(); };
    mobile.addEventListener("change", closeOnResize);
    return () => mobile.removeEventListener("change", closeOnResize);
  }, []);

  const closeDrawer = () => drawer.current?.close();
  const openDrawer = () => {
    drawer.current.showModal();
    drawer.current.querySelector(".drawer-close").focus();
    setOpen(true);
  };

  const handleDrawerKeys = (event) => {
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll("a[href], button:not(:disabled)")];
    const first = controls[0];
    const last = controls.at(-1);
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

  const doLogout = async () => {
    try { await logout(); nav("/login", { replace: true }); }
    catch (error) { notify(t(error.message), "error"); }
  };
  return (
    <>
      <a className="skip-link" href="#main">{t("Skip to content")}</a>
      <DevBanner />
      <div className={`app-shell dashboard-shell${collapsed ? " sidebar-collapsed" : ""}`}>
        <Sidebar id="desktop-navigation" dashboard onLogout={doLogout} />
        <dialog ref={drawer} id="mobile-navigation" className="menu-drawer" aria-label={t("mainMenu")}
          onClose={() => setOpen(false)} onKeyDown={handleDrawerKeys}
          onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
          <Sidebar dashboard onClose={closeDrawer} onNavigate={closeDrawer} onLogout={doLogout} />
        </dialog>
        <div className="main">
          <Navbar onMenu={openDrawer} menuOpen={open} workspaceTitle={title}
            sidebarCollapsed={collapsed} onSidebarToggle={() => setCollapsed(value => !value)} onLogout={doLogout} />
          <main id="main" className={`content${recognition ? " recognition-content" : signTranslation || videoCall ? " text-sign-content" : history ? " history-content" : supportingPage ? " workspace-content" : ""}`} ref={main} tabIndex={-1} aria-label={title}>
            <Suspense fallback={<PageLoader label={t("loading")} />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </>
  );
}
