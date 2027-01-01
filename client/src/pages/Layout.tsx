import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import {
    Archive,
    BarChart3,
    Calendar,
    CalendarDays,
    CalendarPlus,
    Check,
    ChevronsUpDown,
    ClipboardList,
    FileText,
    Home,
    Key,
    ListTodo,
    LogOut,
    MapPin,
    Megaphone,
    Menu,
    ShieldCheck,
    UserPlus,
    Users
} from 'lucide-react';
import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AddAccountDialog } from '../components/AddAccountDialog';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { GdgFooterCredit } from '../components/GdgFooterCredit';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/theme-toggle';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Sheet, SheetContent, SheetTitle } from '../components/ui/sheet';
import { getSocket } from '../lib/socket';
import { User } from '../types';
  Archive,
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronsUpDown,
  ClipboardList,
  FileText,
  Home,
  Key,
  ListTodo,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Users,
} from "lucide-react";
import React from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AddAccountDialog } from "../components/AddAccountDialog";
import { ChangePasswordModal } from "../components/ChangePasswordModal";
import { GdgFooterCredit } from "../components/GdgFooterCredit";
import { Logo } from "../components/Logo";
import { ThemeToggle } from "../components/theme-toggle";
import { Avatar, AvatarFallback, AvatarImage } from "../components/ui/avatar";
import { Button } from "../components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "../components/ui/sheet";
import { getSocket } from "../lib/socket";
import { User } from "../types";

interface LayoutProps {
  children: React.ReactNode;
  user: User;
  accounts?: User[];
  onSwitchAccount?: (userId: string) => Promise<void> | void;
  onAccountAdded?: (user: User) => void;
  onLogout: () => void;
  onLogoutAccount?: (userId: string) => void;
  onLogoutAll?: () => void;
}

const adminLinks = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: ShieldCheck, end: true },
  { to: '/admin/requests', label: 'Slot Requests', short: 'Slots', icon: ClipboardList },
  { to: '/admin/event-requests', label: 'Event Registrations', short: 'Events', icon: CalendarDays },
  { to: '/admin/event-reports', label: 'Event Reports', short: 'Reports', icon: FileText },
  { to: '/admin/clubs', label: 'Clubs', short: 'Clubs', icon: Users },
  { to: '/admin/venues', label: 'Venues', short: 'Venues', icon: MapPin },
  { to: '/members', label: 'Members', short: 'Members', icon: Users },
  { to: '/admin/analytics', label: 'Analytics', short: 'Stats', icon: BarChart3 },
  { to: '/manage-updates', label: 'Committee Updates', short: 'Updates', icon: Megaphone },
  { to: '/archives', label: 'Archives', short: 'Archives', icon: Archive },
  { to: "/", label: "Dashboard", short: "Home", icon: ShieldCheck, end: true },
  {
    to: "/admin/requests",
    label: "Slot Requests",
    short: "Slots",
    icon: ClipboardList,
  },
  {
    to: "/admin/event-requests",
    label: "Event Registrations",
    short: "Events",
    icon: CalendarDays,
  },
  {
    to: "/admin/event-reports",
    label: "Event Reports",
    short: "Reports",
    icon: FileText,
  },
  { to: "/admin/clubs", label: "Clubs", short: "Clubs", icon: Users },
  { to: "/admin/venues", label: "Venues", short: "Venues", icon: MapPin },
  {
    to: "/admin/policy",
    label: "Update Policy",
    short: "Policy",
    icon: SlidersHorizontal,
  },
  { to: "/members", label: "Members", short: "Members", icon: Users },
  {
    to: "/admin/analytics",
    label: "Analytics",
    short: "Stats",
    icon: BarChart3,
  },
  { to: "/archives", label: "Archives", short: "Archives", icon: Archive },
];

const Layout: React.FC<LayoutProps> = ({
  children,
  user,
  accounts = [],
  onSwitchAccount,
  onAccountAdded,
  onLogout,
  onLogoutAccount,
  onLogoutAll,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = React.useState(false);
  const [isAddAccountOpen, setIsAddAccountOpen] = React.useState(false);
  const [isSidebarSwitcherOpen, setIsSidebarSwitcherOpen] =
    React.useState(false);
  const [isMobileSwitcherOpen, setIsMobileSwitcherOpen] = React.useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const signedInAccounts = accounts.length > 0 ? accounts : [user];

  const handleSelectAccount = async (targetUserId?: string) => {
    if (!targetUserId || targetUserId === user.id || !onSwitchAccount) return;
    setIsSidebarSwitcherOpen(false);
    setIsMobileSwitcherOpen(false);
    setIsMobileMenuOpen(false);
    await onSwitchAccount(targetUserId);
    navigate("/");
  };

  const handleOpenAddAccount = () => {
    setIsSidebarSwitcherOpen(false);
    setIsMobileSwitcherOpen(false);
    setIsMobileMenuOpen(false);
    setIsAddAccountOpen(true);
  };

  const renderAccountMenu = () => (
    <div className="w-64 p-1.5">
      <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-textMuted">
        Signed-in Accounts ({signedInAccounts.length})
      </div>
      <div className="max-h-60 overflow-y-auto space-y-1">
        {signedInAccounts.map((acc) => {
          const isActive =
            (acc.id && user.id && acc.id === user.id) ||
            acc.email === user.email;
          return (
            <div
              key={acc.id || acc.email}
              className={cn(
                "flex items-center gap-2 rounded-lg p-1.5 transition-colors",
                isActive ? "bg-brand/10" : "hover:bg-hoverSoft",
              )}
            >
              <button
                type="button"
                onClick={() => handleSelectAccount(acc.id)}
                disabled={isActive}
                className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer disabled:cursor-default"
              >
                <Avatar
                  className={cn(
                    "h-8 w-8 border border-borderSoft shrink-0",
                    acc.logoBg === "white"
                      ? "bg-white"
                      : acc.logoBg === "dark"
                        ? "bg-slate-900"
                        : "bg-transparent",
                  )}
                >
                  <AvatarImage
                    src={acc.logoUrl || ""}
                    alt={acc.name}
                    width={32}
                    height={32}
                    className="object-contain aspect-square"
                  />
                  <AvatarFallback className="bg-brand text-white font-semibold text-xs flex items-center justify-center">
                    {acc.name.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-textPrimary truncate">
                    {acc.name}
                  </p>
                  <p className="text-[10px] text-textMuted truncate">
                    {acc.role === "club"
                      ? `Group ${acc.group || "-"}`
                      : "Administrator"}
                  </p>
                </div>
                {isActive && (
                  <Check className="h-3.5 w-3.5 text-brand shrink-0" />
                )}
              </button>
              {onLogoutAccount && acc.id && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLogoutAccount(acc.id!);
                  }}
                  title={
                    isActive ? "Sign out of this account" : "Remove account"
                  }
                  aria-label={`Sign out ${acc.name}`}
                  className="p-1 rounded-md text-textMuted hover:text-error hover:bg-error/10 transition-colors shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 border-t border-borderSoft pt-1.5 space-y-1">
        <button
          type="button"
          onClick={handleOpenAddAccount}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-brand hover:bg-brand/10 transition-colors cursor-pointer"
        >
          <UserPlus className="h-3.5 w-3.5 shrink-0" />
          <span>Add another account</span>
        </button>
        {signedInAccounts.length > 1 && onLogoutAll && (
          <button
            type="button"
            onClick={() => {
              setIsSidebarSwitcherOpen(false);
              setIsMobileSwitcherOpen(false);
              onLogoutAll();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-error hover:bg-error/10 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Sign out of all accounts</span>
          </button>
        )}
      </div>
    </div>
  );
  const clubLabel = user.organization_type
    ? user.organization_type === "other"
      ? "Club"
      : user.organization_type.charAt(0).toUpperCase() +
        user.organization_type.slice(1)
    : user.name.toLowerCase().includes("committee")
      ? "Committee"
      : "Club";

  const isCommitteeAccount =
    user.role === 'club' &&
    (user.organization_type?.toLowerCase() === 'committee' ||
      user.name.toLowerCase().includes('committee'));

  const links = user.role === 'club'
    ? [
        { to: '/', label: `${clubLabel} Portal`, short: 'Home', icon: Home, end: true },
        { to: '/book', label: 'Book Venue', short: 'Book', icon: CalendarPlus },
        { to: '/my-bookings', label: 'My Bookings', short: 'Bookings', icon: ListTodo },
        { to: '/manage-events', label: 'Manage Events', short: 'Events', icon: Calendar },
        { to: '/event-reports', label: 'Event Reports', short: 'Reports', icon: FileText },
        {
          to: isCommitteeAccount ? '/manage-updates' : '/committee-updates',
          label: 'Committee Updates',
          short: 'Updates',
          icon: Megaphone,
        },
        { to: '/members', label: 'Members', short: 'Members', icon: Users },
        { to: '/archives', label: 'Archives', short: 'Archives', icon: Archive },
        { to: '/policy', label: 'Policy', short: 'Policy', icon: FileText },
      ]
    : adminLinks;

  // Bottom bar carries the four most-used destinations; the rest stay one tap
  // away behind "More", which opens the same drawer the sidebar uses.
  const primaryLinks = links.slice(0, 4);

  React.useEffect(() => {
    if (user.role !== "club") return;

    const socket = getSocket();
    const handleStatusChanged = (payload: {
      eventName: string;
      status: "approved" | "rejected" | "deleted";
    }) => {
      if (payload.status === "approved") {
        toast.success(`Booking Approved: ${payload.eventName}`, {
          description: "Your request has been officially confirmed.",
          duration: 5000,
        });
      } else if (payload.status === "rejected") {
        toast.error(`Booking Rejected: ${payload.eventName}`, {
          description: "Your request was not approved by the admin.",
          duration: 6000,
        });
      }
    };

    if (!socket) return;
    socket.on("booking:status_changed", handleStatusChanged);
    return () => {
      socket.off("booking:status_changed", handleStatusChanged);
    };
  }, [user]);

  const navItemClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all duration-200 relative group cursor-pointer",
      isActive
        ? "text-brand bg-brand/8 font-semibold"
        : "text-textMuted dark:text-white hover:text-textPrimary dark:hover:text-white hover:bg-hoverSoft",
    );

  const mobileNavClass = (isActive: boolean) =>
    cn(
      "flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl transition-colors duration-200 relative cursor-pointer select-none",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
      isActive
        ? "text-brand"
        : "text-textMuted active:bg-hoverSoft active:text-textPrimary",
    );

  return (
    <div className="min-h-dvh flex bg-bgMain relative">
      {/* ====== Desktop Sidebar ====== */}
      <aside className="hidden lg:flex flex-col w-(--sidebar-width) fixed h-full z-10 border-r border-borderSoft bg-card/80 backdrop-blur-xl">
        <div className="flex flex-col h-full">
          {/* Logo */}
          <motion.div
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.4, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="p-5 lg:p-6 border-b border-borderSoft"
          >
            <Logo size="md" />
          </motion.div>

          {/* Nav */}
          <nav className="flex-1 flex flex-col gap-1 p-3 overflow-y-auto overscroll-contain scrollbar-hide">
            <div className="px-3 py-2 text-[10px] font-bold text-textMuted/50 uppercase tracking-[0.15em] mt-1 mb-1">
              {user.role === "club" ? "Club Menu" : "Admin Controls"}
            </div>
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={navItemClass}
                end={link.end}
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.div
                        layoutId="sidebar-active"
                        className="absolute inset-0 bg-brand/8 rounded-xl"
                        transition={{
                          type: "spring",
                          stiffness: 350,
                          damping: 30,
                        }}
                      />
                    )}
                    <link.icon size={20} className="relative z-10" />
                    <span className="relative z-10">{link.label}</span>
                  </>
                )}
              </NavLink>
            ))}
            <div className="mt-2 border-t border-borderSoft/50 pt-2">
              <button
                onClick={() => setIsPasswordModalOpen(true)}
                className={cn(
                  navItemClass({ isActive: false }),
                  "w-full text-left",
                )}
              >
                <Key size={20} className="relative z-10 text-textMuted" />
                <span className="relative z-10">Change Password</span>
              </button>
            </div>
          </nav>

          {/* User Card / Account Switcher */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="p-2 border-t border-borderSoft"
          >
            <Popover
              open={isSidebarSwitcherOpen}
              onOpenChange={setIsSidebarSwitcherOpen}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-hoverSoft transition-colors group text-left cursor-pointer"
                  aria-label="Switch account"
                >
                  <Avatar
                    className={cn(
                      "h-10 w-10 border border-borderSoft shrink-0 shadow-sm transition-all group-hover:border-brand/50 ring-2 ring-brand/10",
                      user.logoBg === "white"
                        ? "bg-white"
                        : user.logoBg === "dark"
                          ? "bg-slate-900"
                          : "bg-transparent",
                    )}
                  >
                    <AvatarImage
                      src={user.logoUrl || ""}
                      alt={user.name}
                      width={40}
                      height={40}
                      className="object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)] aspect-square"
                    />
                    <AvatarFallback className="bg-brand text-white font-semibold text-sm flex items-center justify-center">
                      {user.name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 pr-1">
                    <p className="text-sm font-semibold text-textPrimary line-clamp-2 leading-snug group-hover:text-brand transition-colors">
                      {user.name}
                    </p>
                    <p className="text-[11px] text-textMuted dark:text-white/85 truncate mt-0.5">
                      {user.role === "club"
                        ? `Group ${user.group}`
                        : "Administrator"}
                      {signedInAccounts.length > 1
                        ? ` · ${signedInAccounts.length} accounts`
                        : ""}
                    </p>
                  </div>
                  <ChevronsUpDown className="h-4 w-4 text-textMuted shrink-0 group-hover:text-brand transition-colors" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                className="p-0 w-auto rounded-xl border-borderSoft bg-popover shadow-xl"
              >
                {renderAccountMenu()}
              </PopoverContent>
            </Popover>
          </motion.div>
        </div>
      </aside>

      {/* ====== Main Content ====== */}
      <div className="flex-1 min-w-0 overflow-x-hidden lg:ml-(--sidebar-width) flex flex-col min-h-dvh">
        {/* Header */}
        <motion.header
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="sticky top-0 z-20 px-4 sm:px-6 py-3 flex items-center justify-between bg-bgMain/80 backdrop-blur-xl border-b border-borderSoft/50"
          style={{ paddingTop: "max(env(safe-area-inset-top), 12px)" }}
        >
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile: logo in the header, navigation lives in the bottom bar */}
            <div className="lg:hidden flex items-center gap-3 min-w-0">
              <Logo size="sm" />
              <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
                <SheetContent
                  side="left"
                  className="w-[280px] sm:w-[320px] flex flex-col p-0 border-r border-borderSoft bg-card/90 backdrop-blur-xl"
                >
                  <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                  <div
                    className="p-5 border-b border-borderSoft"
                    style={{
                      paddingTop: "max(env(safe-area-inset-top), 1.25rem)",
                    }}
                  >
                    <Logo size="md" />
                  </div>
                  <nav
                    aria-label="Sidebar navigation"
                    className="flex-1 flex flex-col gap-1 p-3 overflow-y-auto overscroll-contain scrollbar-hide"
                  >
                    <div className="px-3 py-2 text-[10px] font-bold text-textMuted/50 uppercase tracking-[0.15em] mt-1 mb-1">
                      {user.role === "club" ? "Club Menu" : "Admin Controls"}
                    </div>
                    {links.map((link, index) => (
                      <NavLink
                        key={link.to}
                        to={link.to}
                        className={({ isActive }) =>
                          cn(
                            navItemClass({ isActive }),
                            index < 4 ? "hidden lg:flex" : "",
                          )
                        }
                        end={link.end}
                        onClick={() => setIsMobileMenuOpen(false)}
                      >
                        {({ isActive }) => (
                          <>
                            {isActive && (
                              <motion.div
                                layoutId="mobile-sidebar-active"
                                className="absolute inset-0 bg-brand/8 rounded-xl"
                                transition={{
                                  type: "spring",
                                  stiffness: 350,
                                  damping: 30,
                                }}
                              />
                            )}
                            <link.icon size={20} className="relative z-10" />
                            <span className="relative z-10">{link.label}</span>
                          </>
                        )}
                      </NavLink>
                    ))}
                    <div className="mt-2 border-t border-borderSoft/50 pt-2">
                      <button
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          setIsPasswordModalOpen(true);
                        }}
                        className={cn(
                          navItemClass({ isActive: false }),
                          "w-full text-left",
                        )}
                      >
                        <Key
                          size={20}
                          className="relative z-10 text-textMuted"
                        />
                        <span className="relative z-10">Change Password</span>
                      </button>
                    </div>
                  </nav>

                  {/* User info / Account Switcher in mobile drawer */}
                  <div className="p-3 border-t border-borderSoft">
                    <Popover
                      open={isMobileSwitcherOpen}
                      onOpenChange={setIsMobileSwitcherOpen}
                    >
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className="w-full flex items-center gap-3 p-2 rounded-xl bg-hoverSoft/50 hover:bg-hoverSoft transition-colors text-left cursor-pointer"
                          aria-label="Switch account"
                        >
                          <Avatar
                            className={cn(
                              "h-9 w-9 border border-borderSoft shrink-0 shadow-sm",
                              user.logoBg === "white"
                                ? "bg-white"
                                : user.logoBg === "dark"
                                  ? "bg-slate-900"
                                  : "bg-transparent",
                            )}
                          >
                            <AvatarImage
                              src={user.logoUrl || ""}
                              alt={user.name}
                              width={36}
                              height={36}
                              className="object-contain aspect-square"
                            />
                            <AvatarFallback className="bg-brand text-white font-semibold text-xs flex items-center justify-center">
                              {user.name.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-textPrimary truncate">
                              {user.name}
                            </p>
                            <p className="text-[10px] text-textMuted dark:text-white/85 truncate">
                              {user.role === "club"
                                ? `Group ${user.group}`
                                : "Administrator"}
                              {signedInAccounts.length > 1
                                ? ` · ${signedInAccounts.length} accounts`
                                : ""}
                            </p>
                          </div>
                          <ChevronsUpDown className="h-4 w-4 text-textMuted shrink-0" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        side="top"
                        align="start"
                        className="p-0 w-auto rounded-xl border-borderSoft bg-popover shadow-xl z-50"
                      >
                        {renderAccountMenu()}
                      </PopoverContent>
                    </Popover>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle className="h-9 w-9" />
            <Button
              variant="ghost"
              size="sm"
              onClick={onLogout}
              className="flex items-center justify-center gap-2 text-textMuted hover:text-error hover:bg-error/10 rounded-lg h-9 w-9 sm:w-auto px-0 sm:px-3 font-medium transition-all border border-borderSoft/60 shadow-sm bg-card/80 backdrop-blur cursor-pointer"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </motion.header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 3xl:p-12 mb-bottom-nav">
          <div className="max-w-7xl 3xl:max-w-[1800px] 4k:max-w-[2400px] uhd:max-w-[3200px] mx-auto w-full flex flex-col h-full">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.25, 0.46, 0.45, 0.94] }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Footer (desktop) */}
        <footer className="hidden lg:block border-t border-borderSoft/50 py-4 px-6">
          <GdgFooterCredit compact className="max-w-none" />
        </footer>
      </div>

      {/* ====== Mobile Bottom Navigation ====== */}
      <nav
        aria-label="Primary"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-borderSoft bg-card/95 backdrop-blur-xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="grid grid-cols-5 items-stretch px-1 h-(--bottom-nav-height)">
          {primaryLinks.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => mobileNavClass(isActive)}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.div
                      layoutId="bottom-nav-active"
                      className="absolute inset-x-1.5 top-0 h-0.5 rounded-full bg-brand"
                      transition={{
                        type: "spring",
                        stiffness: 350,
                        damping: 30,
                      }}
                    />
                  )}
                  <link.icon size={21} strokeWidth={isActive ? 2.4 : 1.8} />
                  <span className="text-[10px] font-semibold leading-none truncate max-w-full">
                    {link.short}
                  </span>
                </>
              )}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="More navigation options"
            aria-expanded={isMobileMenuOpen}
            className={mobileNavClass(isMobileMenuOpen)}
          >
            <Menu size={21} strokeWidth={isMobileMenuOpen ? 2.4 : 1.8} />
            <span className="text-[10px] font-semibold leading-none">More</span>
          </button>
        </div>
      </nav>

      <ChangePasswordModal
        open={isPasswordModalOpen}
        onOpenChange={setIsPasswordModalOpen}
        userEmail={user.email}
      />

      <AddAccountDialog
        open={isAddAccountOpen}
        onOpenChange={setIsAddAccountOpen}
        onSuccess={(newUser) => {
          onAccountAdded?.(newUser);
          navigate("/");
        }}
      />
    </div>
  );
};

export default Layout;
