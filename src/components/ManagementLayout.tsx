import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Anchor, ArrowDownUp, Building2, Database, FileSpreadsheet, LayoutDashboard,
  LogOut, Menu, PanelLeftClose, PanelLeftOpen, Repeat2, Users, X,
} from 'lucide-react';
import { getStoredTheme } from '../lib/theme';
import ThemePicker from './ThemePicker';
import './management.css';

export const MANAGEMENT_PAGES = {
  overview: { label: 'Tổng quan', path: '/accountant/tong-quan', icon: LayoutDashboard },
  dashboard: { label: 'Danh sách sản lượng', path: '/accountant/danh-sach-san-luong', icon: FileSpreadsheet },
  // Báo cáo kế toán có URL riêng và không xuất hiện trong menu.
  report: { label: 'Báo cáo kế toán', path: '/accountant/report', icon: FileSpreadsheet },
  driver: { label: 'Theo tài xế', path: '/accountant/theo-tai-xe', icon: Users },
  nang_ha: { label: 'Nâng / Hạ', path: '/accountant/nang-ha', icon: ArrowDownUp },
  dao_chuyen: { label: 'Đảo chuyển', path: '/accountant/dao-chuyen', icon: Repeat2 },
  settings_users: { label: 'Người dùng', path: '/accountant/settings/nguoi-dung', icon: Users },
  settings_master: { label: 'Dữ liệu danh mục', path: '/accountant/settings/master-data', icon: Database },
};

export type ManagementPage = keyof typeof MANAGEMENT_PAGES;

const NAV_GROUPS: { label: string; pages: ManagementPage[]; adminOnly?: boolean }[] = [
  { label: 'Vận hành', pages: ['overview', 'dashboard'] },
  { label: 'Báo cáo', pages: ['driver', 'nang_ha', 'dao_chuyen'] },
  { label: 'Thiết lập hệ thống', pages: ['settings_users', 'settings_master'], adminOnly: true },
];

interface ManagementLayoutProps {
  activePage: ManagementPage;
  fullName: string;
  isAdmin: boolean;
  onLogout: () => void;
  children: ReactNode;
}

export default function ManagementLayout({ activePage, fullName, isAdmin, onLogout, children }: ManagementLayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState(getStoredTheme);
  const openMenuRef = useRef<HTMLButtonElement>(null);
  const closeMenuRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  const roleLabel = isAdmin ? 'Quản trị viên' : 'Kế toán';
  const name = fullName.trim() || roleLabel;
  const initials = name.split(/\s+/).slice(-2).map((word) => Array.from(word)[0]).join('').toUpperCase();

  function closeMenu() {
    setMobileOpen(false);
    requestAnimationFrame(() => openMenuRef.current?.focus());
  }

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (mobileOpen) closeMenuRef.current?.focus();
  }, [mobileOpen]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const handleResize = () => {
      if (desktop.matches) setMobileOpen(false);
    };
    desktop.addEventListener('change', handleResize);
    return () => desktop.removeEventListener('change', handleResize);
  }, []);

  return (
    <div className="management" data-sidebar-collapsed={collapsed}>
      {mobileOpen && <div className="management-backdrop no-print" onClick={closeMenu} />}

      <aside
        id="management-sidebar"
        className="management-sidebar no-print"
        data-mobile-open={mobileOpen}
        onKeyDown={(event) => {
          if (mobileOpen && event.key === 'Escape' && !event.defaultPrevented) closeMenu();
        }}
      >
        <div className="management-brand">
          <Link to={MANAGEMENT_PAGES.overview.path} className="management-brand-link" onClick={() => mobileOpen && closeMenu()} aria-label="Vận tải Pro, trang tổng quan">
            <span className="management-brand-mark"><Anchor size={21} aria-hidden="true" /></span>
            <span className="management-brand-name">Vận tải Pro</span>
          </Link>
          <button type="button" ref={closeMenuRef} className="management-icon-button management-sidebar-close" onClick={closeMenu} aria-label="Đóng menu">
            <X size={19} />
          </button>
        </div>

        <nav className="management-nav" aria-label="Điều hướng khu vực quản lý">
          {NAV_GROUPS.filter((group) => !group.adminOnly || isAdmin).map((group) => (
            <div key={group.label} className="management-nav-group">
              <p className="management-nav-label">{group.label}</p>
              {group.pages.map((page) => {
                const { label, path, icon: Icon } = MANAGEMENT_PAGES[page];
                return (
                  <Link
                    key={page}
                    to={path}
                    title={label}
                    aria-label={label}
                    aria-current={page === activePage ? 'page' : undefined}
                    className="management-nav-link"
                    onClick={() => mobileOpen && closeMenu()}
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span className="management-nav-text">{label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="management-sidebar-footer">
          <ThemePicker currentTheme={theme} onChange={setTheme} />
        </div>
      </aside>

      <div className="management-workspace" inert={mobileOpen}>
        <header className="management-topbar no-print">
          <div className="management-topbar-start">
            <button
              type="button"
              className="management-icon-button management-desktop-toggle"
              onClick={() => setCollapsed((current) => !current)}
              aria-controls="management-sidebar"
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
              title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            >
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
            </button>
            <button
              ref={openMenuRef}
              type="button"
              className="management-icon-button management-mobile-toggle"
              onClick={() => setMobileOpen(true)}
              aria-controls="management-sidebar"
              aria-expanded={mobileOpen}
              aria-label="Mở menu"
            >
              <Menu size={20} />
            </button>
            <div className="management-site"><Building2 size={17} aria-hidden="true" /><span>ICD An Gia</span></div>
          </div>
          <div className="management-profile">
            <span className="management-avatar" aria-hidden="true">{initials}</span>
            <div className="management-profile-text">
              <span className="management-profile-name" title={name}>{name}</span>
              <span className="management-profile-role">{roleLabel}</span>
            </div>
            <button type="button" onClick={onLogout} className="management-icon-button management-logout" aria-label="Đăng xuất" title="Đăng xuất">
              <LogOut size={18} />
            </button>
          </div>
        </header>

        <main className="management-content">
          {children}
        </main>
      </div>
    </div>
  );
}

export function ManagementPageHeading({ title, section, actions, description }: {
  title: string;
  section: string;
  actions?: ReactNode;
  description?: ReactNode;
}) {
  return (
    <div className="management-page-heading no-print">
      <div>
        <p className="management-section-label">{section}</p>
        <h1>{title}</h1>
        {description && <p className="management-page-description">{description}</p>}
      </div>
      {actions && <div className="management-page-actions">{actions}</div>}
    </div>
  );
}
