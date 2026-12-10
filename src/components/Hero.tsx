import { useEffect, useState, type ReactNode } from "react";
import { DataraLogo } from "./DataraLogo";

// Background: MotionSites "Emerald Grid" (free tier, id 064f9c3e-058f-43b5-a247-fb8de23aa4e5).
const HERO_VIDEO =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261022_235442_c62146c2-3f2f-46c0-ab51-649a4aa26cf5.mp4";

// Illustrative chart values only. These are NOT Datara customer data.
const BAR_HEIGHTS = [
  23, 40, 53, 40, 33, 14, 7, 17, 75, 65, 88, 75, 65, 47, 33, 88, 4, 7, 9, 14, 95, 65, 79, 37, 7, 40, 17,
  20, 62, 47, 92, 72,
];
const PROJECTED_FROM = 28; // bars from this index are dimmed (projected)
const MAX_BAR = Math.max(...BAR_HEIGHTS);
const AXIS_LABELS = ["10:00", "12:00", "14:00", "16:00", "18:00"];

export interface HeroProps {
  onOpenWorkspace?: () => void;
  onOpenLogin?: () => void;
  onNavigateSection?: (sectionId: string) => void;
}

type Direction = "up" | "down" | "left" | "right" | "scale";

const DIRECTION_CLASS: Record<Direction, string> = {
  up: "animate-fade-up",
  down: "animate-fade-down",
  left: "animate-fade-left",
  right: "animate-fade-right",
  scale: "animate-fade-scale",
};

function Animate({
  children,
  delay = 0,
  className = "",
  direction = "up",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  direction?: Direction;
}) {
  return (
    <div
      className={`opacity-0 ${DIRECTION_CLASS[direction]} ${className}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function MenuIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M4 12h16M4 6h16M4 18h16" />
    </svg>
  );
}

function CloseIcon({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

const NAV_ITEMS = [
  { label: "Platform", sectionId: "capabilities" },
  { label: "Workflow", sectionId: "workflow" },
  { label: "Pricing", sectionId: "pricing" },
  { label: "Sign In", sectionId: "access" },
] as const;

function Nav({
  onOpenWorkspace,
  onOpenLogin,
  onNavigateSection,
}: HeroProps) {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  const handleSection = (sectionId: string) => {
    setIsOpen(false);
    onNavigateSection?.(sectionId);
  };

  const handleLogin = () => {
    setIsOpen(false);
    onOpenLogin?.();
  };

  const handleWorkspace = () => {
    setIsOpen(false);
    onOpenWorkspace?.();
  };

  return (
    <>
      <nav className="relative z-50 mx-auto flex w-full max-w-[1800px] items-center justify-between px-5 pt-5 sm:px-8 sm:pt-[30px] md:px-[82px]">
        <Animate direction="down">
          <a href="#top" aria-label="Datara Home" className="inline-flex items-center">
            <DataraLogo variant="dark" />
          </a>
        </Animate>

        {/* Desktop centre pill */}
        <Animate delay={100} direction="down" className="hidden lg:block">
          <div className="flex h-[52px] items-center gap-[30px] rounded-[11px] bg-[rgba(10,7,7,0.35)] px-6 backdrop-blur-[17px]">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleSection(item.sectionId)}
                className="cursor-pointer text-[14px] font-[450] leading-[14px] text-white/80 transition-colors hover:text-white"
              >
                {item.label}
              </button>
            ))}
          </div>
        </Animate>

        {/* Desktop auth pill */}
        <Animate delay={200} direction="down" className="hidden lg:block">
          <div className="flex h-[52px] items-center gap-[5px] rounded-[13px] bg-[rgba(0,0,0,0.35)] p-[3px] backdrop-blur-[17px]">
            <button
              type="button"
              onClick={handleLogin}
              className="h-[46px] rounded-[11px] px-6 text-[14px] font-[450] leading-[14px] text-white transition-colors hover:bg-white/5 cursor-pointer"
            >
              Login
            </button>
            <button
              type="button"
              onClick={handleWorkspace}
              className="h-[46px] rounded-[11px] bg-[#E9E9E9] px-6 text-[14px] font-[450] leading-[14px] text-[#0A0707] transition-colors hover:bg-white cursor-pointer"
            >
              Open Workspace
            </button>
          </div>
        </Animate>

        {/* Mobile hamburger */}
        <Animate delay={100} direction="down" className="lg:hidden">
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            aria-label="Toggle menu"
            aria-expanded={isOpen}
            className="flex h-11 w-11 items-center justify-center rounded-[11px] bg-[rgba(10,7,7,0.35)] backdrop-blur-[17px] transition-colors hover:bg-white/10"
          >
            <div className="relative h-5 w-5">
              <MenuIcon
                className={`absolute inset-0 h-5 w-5 text-white transition-all duration-300 ease-out ${
                  isOpen ? "scale-75 rotate-90 opacity-0" : "scale-100 rotate-0 opacity-100"
                }`}
              />
              <CloseIcon
                className={`absolute inset-0 h-5 w-5 text-white transition-all duration-300 ease-out ${
                  isOpen ? "scale-100 rotate-0 opacity-100" : "scale-75 -rotate-90 opacity-0"
                }`}
              />
            </div>
          </button>
        </Animate>
      </nav>

      {/* Mobile overlay: always mounted so it animates both ways */}
      <div
        className={`fixed inset-0 z-40 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] lg:hidden ${
          isOpen ? "visible" : "invisible"
        }`}
      >
        <div
          onClick={() => setIsOpen(false)}
          className={`absolute inset-0 bg-[#080A19]/90 backdrop-blur-[24px] transition-opacity duration-500 ${
            isOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <div
          className={`absolute top-[76px] left-4 right-4 origin-top rounded-[20px] border border-white/[0.06] bg-[rgba(17,16,15,0.6)] p-6 backdrop-blur-[30px] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] sm:top-[86px] sm:left-6 sm:right-6 sm:p-8 ${
            isOpen ? "translate-y-0 scale-100 opacity-100" : "-translate-y-4 scale-[0.97] opacity-0"
          }`}
        >
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item, i) => (
              <a
                key={item.label}
                href={`#${item.sectionId}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleSection(item.sectionId);
                }}
                className={`flex items-center justify-between rounded-[12px] px-4 py-4 text-[18px] font-[450] text-white/90 transition-all duration-300 hover:bg-white/[0.06] ${
                  isOpen ? "translate-x-0 opacity-100" : "-translate-x-3 opacity-0"
                }`}
                style={{ transitionDelay: isOpen ? `${100 + i * 50}ms` : "0ms" }}
              >
                {item.label}
              </a>
            ))}
          </div>
          <div className="my-5 h-px bg-white/10" />
          <div
            className={`flex flex-col gap-3 transition-all duration-300 ${
              isOpen ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
            }`}
            style={{ transitionDelay: isOpen ? "350ms" : "0ms" }}
          >
            <button
              type="button"
              onClick={handleWorkspace}
              className="h-[50px] w-full rounded-[12px] bg-[#E9E9E9] text-[15px] font-[450] text-[#0A0707] transition-colors hover:bg-white"
            >
              Open Workspace
            </button>
            <button
              type="button"
              onClick={handleLogin}
              className="h-[50px] w-full rounded-[12px] border border-white/30 text-[15px] font-[450] text-white transition-colors hover:bg-white/5"
            >
              Login
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function SampleCard() {
  return (
    <Animate delay={900} direction="scale" className="mx-auto w-full max-w-[405px] lg:mx-0">
      <div className="rounded-[24px] bg-[rgba(17,16,15,0.35)] p-5 pb-5 backdrop-blur-[20px] sm:rounded-[33px] sm:p-8 sm:pb-6">
        <div className="mb-3 flex items-center justify-between sm:mb-4">
          <p className="text-[16px] font-[450] leading-[20px] text-white sm:text-[20px]">Dataset growth</p>
          <span className="text-[11px] uppercase tracking-wide text-white/50">Sample data</span>
        </div>
        <p className="mb-2 sm:mb-3">
          <span className="text-[28px] font-[450] leading-none text-white sm:text-[46px]">14,205,890</span>
          <span className="text-[28px] font-[450] leading-none text-white/20 sm:text-[46px]">.00</span>
        </p>
        <div className="mb-6 flex items-center gap-[10px] sm:mb-8">
          <span className="rounded-[6px] bg-white/20 px-[6px] py-[7px] text-[12px] font-[450] leading-[14px] text-white sm:text-[14px]">
            +32.4%
          </span>
          <span className="text-[12px] font-[450] leading-[14px] text-white/80 opacity-70 sm:text-[14px]">
            vs. previous period
          </span>
        </div>
        <div className="relative">
          <div className="flex h-[80px] items-end gap-[1.5px] sm:h-[100px]">
            {BAR_HEIGHTS.map((h, i) => {
              const isProjected = i >= PROJECTED_FROM;
              return (
                <i
                  key={i}
                  className="flex-1 origin-bottom animate-bar-grow rounded-[0.5px]"
                  style={{
                    height: `${(h / MAX_BAR) * 100}%`,
                    backgroundColor: isProjected ? "rgba(255,255,255,0.1)" : "white",
                    animationDelay: `${1100 + i * 30}ms`,
                  }}
                />
              );
            })}
          </div>
          <div className="pointer-events-none absolute inset-0">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="absolute top-0 bottom-0 w-px bg-white/10"
                style={{ left: `${((i + 1) / 5) * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-3 flex justify-between">
            {AXIS_LABELS.map((t, i) => (
              <span
                key={t}
                className="text-[9px] font-[450] leading-[10px] text-white/80 sm:text-[10px]"
                style={{ opacity: i >= 3 ? 0.4 : 1 }}
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Animate>
  );
}

export default function Hero({
  onOpenWorkspace,
  onOpenLogin,
  onNavigateSection,
}: HeroProps) {
  const [videoFailed, setVideoFailed] = useState(false);

  return (
    <section className="relative min-h-screen w-full overflow-hidden bg-[#080A19]">
      {!videoFailed && (
        <video
          className="absolute inset-0 h-full w-full object-cover"
          src={HERO_VIDEO}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setVideoFailed(true)}
        />
      )}
      <div className="relative z-10 flex min-h-screen flex-col">
        <Nav
          onOpenWorkspace={onOpenWorkspace}
          onOpenLogin={onOpenLogin}
          onNavigateSection={onNavigateSection}
        />
        <div className="flex flex-1 items-center py-8">
          <div className="mx-auto flex w-full max-w-[1800px] flex-col gap-10 px-5 sm:px-8 md:px-[82px] lg:flex-row lg:items-center lg:justify-between lg:gap-12">
            <div className="max-w-[593px]">
              <Animate delay={300} direction="up">
                <h1 className="mb-5 text-[36px] font-normal leading-[0.95] text-white sm:mb-8 sm:text-[52px] md:text-[64px] lg:text-[72px]">
                  Turn your data into decisions
                </h1>
              </Animate>
              <Animate delay={500} direction="up">
                <p className="mb-7 max-w-[370px] text-[16px] font-[450] leading-[1.3] text-white/80 sm:mb-10 sm:text-[18px] md:text-[20px]">
                  AI-assisted analytics for the datasets you already have.
                </p>
              </Animate>
              <Animate delay={700} direction="up">
                <div className="flex flex-wrap gap-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => onOpenWorkspace?.()}
                    className="h-[46px] rounded-[12px] bg-[#E9E9E9] px-5 text-[14px] font-[450] leading-[15.5px] text-[#0A0707] transition-opacity hover:opacity-90 sm:h-[51px] sm:px-[27px] sm:text-[15.5px] cursor-pointer"
                  >
                    Open Live Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateSection?.("access")}
                    className="h-[46px] rounded-[12px] border border-white px-5 text-[14px] font-[450] leading-[15.5px] text-white transition-opacity hover:opacity-80 sm:h-[51px] sm:px-[27px] sm:text-[15.5px] cursor-pointer"
                  >
                    Sign In / Create Account
                  </button>
                </div>
              </Animate>
            </div>
            <SampleCard />
          </div>
        </div>
      </div>
    </section>
  );
}
