"use client";

import React, { useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useCompanyAppDispatch } from "@/hooks/company/useCompanyAuth";
import { logoutCompanyComprehensive } from "@/store/company/slices/companyAuthSlice";
import { Icons } from "@/components/ui";
import IOSLoader from "@/components/ui/IOSLoader";
import type { HeaderProps } from "@/interfaces/Header.interface";

const PAGE_TITLES: Record<string, string> = {
  "/dashboard": "Overview",
  "/ai-studio": "AI Studio",
  "/appointments": "Appointments",
  "/conversations": "Conversations",
  "/embed": "Embed Widget",
  "/settings": "Settings",
};

const LogoutButton: React.FC = () => {
  const dispatch = useCompanyAppDispatch();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await dispatch(logoutCompanyComprehensive());
      router.push("/auth");
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <button
      onClick={handleLogout}
      disabled={isLoggingOut}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-all duration-150 disabled:opacity-40"
    >
      {isLoggingOut ? (
        <IOSLoader size="sm" color="primary" />
      ) : (
        <>
          <Icons.Logout className="h-4 w-4" />
          <span>Sign out</span>
        </>
      )}
    </button>
  );
};

const Header: React.FC<HeaderProps> = ({
  className = "",
  onMenuToggle,
  showMobileMenuButton = true,
}) => {
  const title = PAGE_TITLES[usePathname()];

  return (
    <header
      className={`sticky top-0 z-20 h-14 flex items-center gap-3 px-4 sm:px-6 lg:px-8 bg-white/80 dark:bg-sidebar-bg/80 backdrop-blur-md border-b border-slate-200/60 dark:border-white/[0.06] ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        {showMobileMenuButton && (
          <button
            type="button"
            aria-label="Open navigation"
            onClick={onMenuToggle}
            className="md:hidden p-2 -ml-1 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.04] transition-colors"
          >
            <Icons.Menu className="h-5 w-5" />
          </button>
        )}
        {title && (
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h1>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <LogoutButton />
      </div>
    </header>
  );
};

export default Header;
