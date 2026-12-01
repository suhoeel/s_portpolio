"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, PenLine, Search, X } from "lucide-react";
import { profile } from "@/data/profile";
import { cn } from "@/lib/utils";
import { openSearch } from "@/components/SearchModal";

const links = [
  { href: "/", label: "소개" },
  { href: "/blog", label: "블로그" },
  { href: "/graph", label: "지식 그래프" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  const showWriteButton = false; // TODO: 로그인 기능 구현 후 인증 상태에 따라 노출

  const handleNavClick = (href: string) => {
    setMobileOpen(false);
    if (href === "/blog") {
      try {
        sessionStorage.removeItem("blog_feed_state");
      } catch {
        // Ignore storage errors
      }
    }
  };

  return (
    <header
      className={cn(
        "sticky top-0 z-40 bg-white border-b border-[#EBECF0] transition-colors",
        scrolled ? "border-[#DFE1E6]" : ""
      )}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="text-base font-bold tracking-tight text-[#172B4D] hover:text-[#0052CC] transition-colors"
          >
            {profile.blogName}
          </Link>
          <nav className="hidden items-center gap-1 sm:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => handleNavClick(l.href)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
                  isActive(l.href)
                    ? "bg-[#F4F5F7] text-[#172B4D] font-bold"
                    : "text-[#5E6C84] hover:bg-[#FAFBFC] hover:text-[#172B4D]"
                )}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => openSearch()}
            className="flex items-center gap-1.5 rounded-md border border-[#DFE1E6] bg-[#FAFBFC] px-2.5 py-1.5 text-xs text-[#5E6C84] transition-colors hover:border-[#B3D4FF] hover:text-[#0052CC] hover:bg-white"
            aria-label="검색"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden md:inline">검색</span>
          </button>

          {showWriteButton && (
            <Link
              href="/write"
              className="flex items-center gap-1.5 rounded-md bg-[#172B4D] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#091E42]"
            >
              <PenLine className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">글쓰기</span>
            </Link>
          )}

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex items-center justify-center rounded-md border border-[#DFE1E6] bg-[#FAFBFC] p-1.5 text-[#172B4D] transition-colors hover:bg-[#F4F5F7] sm:hidden"
            aria-label={mobileOpen ? "메뉴 닫기" : "메뉴 열기"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav className="border-t border-[#EBECF0] bg-white px-5 py-3 sm:hidden">
          <div className="flex flex-col gap-1">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => handleNavClick(l.href)}
                className={cn(
                  "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isActive(l.href)
                    ? "bg-[#F4F5F7] text-[#172B4D] font-bold"
                    : "text-[#5E6C84] hover:bg-[#FAFBFC] hover:text-[#172B4D]"
                )}
              >
                {l.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
