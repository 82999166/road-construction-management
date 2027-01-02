import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { startLogin } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import { DisplayPreferencesPanel } from "@/components/DisplayPreferencesPanel";
import {
  isDashboardMenuActive,
  requestDashboardNavigation,
} from "@/lib/dashboardNavigation";
import {
  ChevronDown,
  ChevronsUpDown,
  Compass,
  HardHat,
  Layers3,
  LayoutDashboard,
  LogOut,
  PanelLeft,
  SlidersHorizontal,
  Truck,
  Users,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { CSSProperties, useEffect, useId, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { Button } from "./ui/button";

const defaultMenuItems = [
  { icon: LayoutDashboard, label: "首页", path: "/" },
  { icon: Users, label: "功能页", path: "/some-path" },
];

/** 侧边栏菜单由上层页面传入，便于独立的超级管理后台复用预置布局。 */
export type DashboardMenuItem = {
  icon: LucideIcon;
  label: string;
  path: string;
  /** 侧栏分区标题；未提供时归入“工作台”。 */
  section?: string;
};

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const MENU_GROUPS_KEY = "dashboard-menu-groups";
const DEFAULT_WIDTH = 280;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

function readSidebarWidth() {
  try {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    const width = saved ? Number(saved) : DEFAULT_WIDTH;
    return Number.isFinite(width) && width >= MIN_WIDTH && width <= MAX_WIDTH
      ? width
      : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function readMenuGroupPreferences(): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(MENU_GROUPS_KEY) ?? "{}"
    );
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter(([, value]) => typeof value === "boolean")
    );
  } catch {
    return {};
  }
}

function saveSidebarPreference(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 禁用存储或配额不足时仍使用内存状态，不能阻断菜单导航。
  }
}

function getSectionVisual(label: string): {
  icon: LucideIcon;
  badgeTone: string;
} {
  switch (label) {
    case "总览工作台":
    case "我的工作台":
    case "工作台":
      return {
        icon: Compass,
        badgeTone: "bg-sky-400/15 text-sky-300 ring-1 ring-sky-300/25",
      };
    case "项目与人员":
      return {
        icon: HardHat,
        badgeTone: "bg-amber-400/15 text-amber-300 ring-1 ring-amber-300/25",
      };
    case "设备与运输":
      return {
        icon: Truck,
        badgeTone: "bg-cyan-400/15 text-cyan-300 ring-1 ring-cyan-300/25",
      };
    case "采购与结算":
      return {
        icon: WalletCards,
        badgeTone:
          "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-300/25",
      };
    case "系统与工具":
      return {
        icon: SlidersHorizontal,
        badgeTone:
          "bg-violet-400/15 text-violet-300 ring-1 ring-violet-300/25",
      };
    default:
      return {
        icon: Layers3,
        badgeTone: "bg-teal-400/15 text-teal-300 ring-1 ring-teal-300/25",
      };
  }
}

export default function DashboardLayout({
  children,
  title = "管理工作台",
  menuItems = defaultMenuItems,
  accessLabel = "PC 超级治理 · 已授权",
  fallbackSectionLabel = "系统治理",
  onBeforeNavigate,
}: {
  children: React.ReactNode;
  title?: string;
  menuItems?: DashboardMenuItem[];
  accessLabel?: string;
  fallbackSectionLabel?: string;
  onBeforeNavigate?: (path: string) => boolean;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
  const { loading, user } = useAuth();

  useEffect(() => {
    saveSidebarPreference(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />;
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="flex flex-col items-center gap-6">
            <h1 className="text-2xl font-semibold tracking-tight text-center">
              请登录后继续
            </h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              访问此管理工作台需要完成身份验证。
            </p>
          </div>
          <Button
            onClick={() => startLogin()}
            size="lg"
            className="w-full shadow-lg hover:shadow-xl transition-all"
          >
            登录
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent
        setSidebarWidth={setSidebarWidth}
        title={title}
        menuItems={menuItems}
        accessLabel={accessLabel}
        fallbackSectionLabel={fallbackSectionLabel}
        onBeforeNavigate={onBeforeNavigate}
      >
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
  title: string;
  menuItems: DashboardMenuItem[];
  accessLabel: string;
  fallbackSectionLabel: string;
  onBeforeNavigate?: (path: string) => boolean;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
  title,
  menuItems,
  accessLabel,
  fallbackSectionLabel,
  onBeforeNavigate,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isMobile = useIsMobile();
  const isCollapsed = state === "collapsed" && !isMobile;
  const [expandedGroups, setExpandedGroups] = useState(
    readMenuGroupPreferences
  );
  const menuId = useId();
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const activeMenuItem = menuItems.find(item =>
    isDashboardMenuActive(location, item.path)
  );
  const activeGroup = activeMenuItem
    ? (activeMenuItem.section ?? "工作台")
    : undefined;
  const menuGroups = menuItems.reduce<
    Array<{ label: string; items: DashboardMenuItem[] }>
  >((groups, item) => {
    const label = item.section ?? "工作台";
    const existing = groups.find(group => group.label === label);
    if (existing) existing.items.push(item);
    else groups.push({ label, items: [item] });
    return groups;
  }, []);

  useEffect(() => {
    if (!activeGroup) return;
    setExpandedGroups(current =>
      current[activeGroup] === true
        ? current
        : { ...current, [activeGroup]: true }
    );
  }, [location, activeGroup]);

  useEffect(() => {
    saveSidebarPreference(MENU_GROUPS_KEY, JSON.stringify(expandedGroups));
  }, [expandedGroups]);

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r border-white/10 !bg-[#14242c] !text-[#e8efec]"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-auto border-b border-white/10 bg-gradient-to-b from-[#1a303a] to-[#14242c] px-3.5 py-4 group-data-[collapsible=icon]:px-2">
            <div className="flex w-full items-center gap-3 transition-all group-data-[collapsible=icon]:justify-center">
              <button
                onClick={toggleSidebar}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-white/20 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c64e]"
                aria-label="展开或收起导航"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              {!isCollapsed ? (
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold tracking-wide text-white">
                    {title}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[0.6875rem] font-medium tracking-[0.14em] text-[#9fb1ad]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#f3c64e]"
                    />
                    <span className="truncate">悦信 · 智慧工程管理</span>
                  </span>
                </div>
              ) : null}
            </div>
          </SidebarHeader>

          <SidebarContent className="admin-sidebar-scroll gap-0 overflow-x-hidden !overflow-y-auto px-2.5 py-3 group-data-[collapsible=icon]:!overflow-y-auto group-data-[collapsible=icon]:px-1.5">
            {menuGroups.map((group, index) => {
              const isExpanded =
                expandedGroups[group.label] ??
                (group.label === activeGroup || index === 0);
              const isGroupActive = group.label === activeGroup;
              const showItems = isCollapsed || isExpanded;
              const groupId = `${menuId}-group-${index}`;
              const { icon: SectionIcon, badgeTone } = getSectionVisual(
                group.label
              );
              return (
                <div
                  className={
                    isCollapsed
                      ? "mb-1.5 shrink-0 last:mb-0"
                      : `mb-2.5 shrink-0 overflow-hidden rounded-xl border transition-colors last:mb-0 ${
                          isGroupActive
                            ? "border-[#f3c64e]/35 bg-gradient-to-b from-[#1d343f] to-[#152831] shadow-[0_6px_18px_rgba(0,0,0,0.2)]"
                            : isExpanded
                              ? "border-white/10 bg-[#182c35]/90 shadow-[0_4px_12px_rgba(0,0,0,0.14)]"
                              : "border-white/[0.07] bg-white/[0.025] hover:border-white/15 hover:bg-white/[0.05]"
                        }`
                  }
                  key={group.label}
                >
                  {isCollapsed && index > 0 ? (
                    <div
                      aria-hidden="true"
                      className="mx-2 mb-1.5 h-px bg-white/10"
                    />
                  ) : null}
                  {!isCollapsed ? (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={groupId}
                      onClick={() =>
                        setExpandedGroups(current => ({
                          ...current,
                          [group.label]: !isExpanded,
                        }))
                      }
                      className="flex min-h-[2.625rem] w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3c64e]"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                          isGroupActive
                            ? "bg-[#f3c64e]/20 text-[#f3c64e] ring-1 ring-[#f3c64e]/45 shadow-[0_0_12px_rgba(243,198,78,0.16)]"
                            : badgeTone
                        }`}
                      >
                        <SectionIcon className="h-4 w-4" />
                      </span>
                      <span
                        className={`flex-1 truncate text-[0.875rem] font-semibold tracking-wide ${
                          isGroupActive
                            ? "text-white"
                            : isExpanded
                              ? "text-[#eef5f3]"
                              : "text-[#cad8d4]"
                        }`}
                      >
                        {group.label}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[0.6875rem] font-medium tabular-nums ${
                          isGroupActive
                            ? "bg-[#f3c64e]/18 text-[#f7d574]"
                            : "bg-white/[0.07] text-[#94a8a4]"
                        }`}
                      >
                        {group.items.length}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                          isGroupActive ? "text-[#f3c64e]" : "text-[#8ea39f]"
                        } ${isExpanded ? "rotate-0" : "-rotate-90"}`}
                      />
                    </button>
                  ) : null}
                  <div
                    id={groupId}
                    hidden={!showItems}
                    className={
                      isCollapsed
                        ? ""
                        : "border-t border-white/[0.07] bg-[#0f1d24]/70 px-2.5 py-2"
                    }
                  >
                    <SidebarMenu
                      className={
                        isCollapsed
                          ? "gap-1 px-0.5"
                          : "ml-3.5 gap-1 border-l border-[#2f4b57] pl-3"
                      }
                    >
                      {group.items.map(item => {
                        const isActive = isDashboardMenuActive(
                          location,
                          item.path
                        );
                        return (
                          <SidebarMenuItem key={item.path}>
                            {!isCollapsed ? (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute top-1/2 -left-3 h-px w-2.5 -translate-y-1/2 transition-colors ${
                                  isActive
                                    ? "bg-[#f3c64e]"
                                    : "bg-[#2f4b57] group-hover/menu-item:bg-[#5b7b88]"
                                }`}
                              />
                            ) : null}
                            <SidebarMenuButton
                              isActive={isActive}
                              aria-label={item.label}
                              aria-current={isActive ? "page" : undefined}
                              onClick={() =>
                                requestDashboardNavigation(
                                  location,
                                  item.path,
                                  setLocation,
                                  onBeforeNavigate
                                )
                              }
                              tooltip={item.label}
                              className="relative min-h-[2.125rem] h-auto rounded-lg px-2.5 py-1.5 text-[0.8125rem] font-normal text-[#adc0bd] transition-all hover:bg-white/[0.08] hover:text-white data-[active=true]:bg-gradient-to-r data-[active=true]:from-[#f3c64e]/20 data-[active=true]:via-[#f3c64e]/10 data-[active=true]:to-white/[0.02] data-[active=true]:font-semibold data-[active=true]:text-[#fff9ea] data-[active=true]:shadow-[inset_0_0_0_1px_rgba(243,198,78,0.32)] data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:left-0 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-full data-[active=true]:before:bg-[#f3c64e]"
                            >
                              <item.icon
                                aria-hidden="true"
                                className={`!h-3.5 !w-3.5 transition-colors group-data-[collapsible=icon]:!h-4 group-data-[collapsible=icon]:!w-4 ${
                                  isActive
                                    ? "text-[#f3c64e]"
                                    : "text-[#7d9592] group-hover/menu-item:text-[#d5e4e2]"
                                }`}
                              />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </div>
                </div>
              );
            })}
          </SidebarContent>

          <SidebarFooter className="border-t border-white/10 bg-[#101e25]/80 p-2.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-2.5 py-2 text-left transition-colors hover:border-white/15 hover:bg-white/[0.08] group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:border-transparent group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f3c64e]">
                  <Avatar className="h-9 w-9 shrink-0 border border-[#f3c64e]/35 shadow-sm">
                    <AvatarFallback className="bg-[#243d46] text-xs font-semibold text-[#f6d36c]">
                      {user?.name?.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="truncate text-sm font-semibold leading-none text-white">
                      {user?.name || "-"}
                    </p>
                    <p className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-[#9fb1ad]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                      />
                      <span className="truncate">
                        {user?.email || "已登录用户"}
                      </span>
                    </p>
                  </div>
                  <ChevronsUpDown
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#7f9692] group-data-[collapsible=icon]:hidden"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  <span>退出登录</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        <div
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset className="bg-[#f5f5f0]">
        {!isMobile && (
          <div className="sticky top-0 z-30 hidden h-16 items-center justify-between border-b border-[#dce3de] bg-[#f8f8f4]/95 px-6 backdrop-blur md:flex lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="text-xs font-semibold tracking-[0.14em] text-[#70827b]">
                项目指挥台
              </span>
              {activeGroup ? (
                <>
                  <span className="text-[#c5cfca]">/</span>
                  <span className="truncate text-xs font-medium text-[#5c7069]">
                    {activeGroup}
                  </span>
                </>
              ) : null}
              <span className="text-[#c5cfca]">/</span>
              <span className="truncate text-sm font-semibold text-[#1b2d34]">
                {activeMenuItem?.label ?? fallbackSectionLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#60736c]">
              <DisplayPreferencesPanel className="h-9 border-[#cbd7d5] bg-white text-[#284651] hover:bg-[#eff6f4]" />
              <span className="ml-1 h-2 w-2 rounded-full bg-[#f3c64e]" />
              {accessLabel}
            </div>
          </div>
        )}
        {isMobile && (
          <div className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-[#dce3de] bg-[#f8f8f4]/95 px-2 backdrop-blur supports-[backdrop-filter]:backdrop-blur">
            <div className="flex items-center gap-2">
              <SidebarTrigger className="h-9 w-9 rounded-lg border border-[#dce3de] bg-white" />
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                  <span className="tracking-tight text-[#1b2d34]">
                    {activeMenuItem?.label ?? "菜单"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
        <main className="admin-command-canvas flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </SidebarInset>
    </>
  );
}
