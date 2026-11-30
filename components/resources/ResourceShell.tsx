import type { ReactNode } from "react";

import { LandingHomeFooter } from "@/components/landing/landing-home-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { LandingSmoothScroll } from "@/components/landing/landing-smooth-scroll";
import { WaitlistDialogProvider } from "@/components/landing/landing-waitlist-form";

export function ResourceShell({ children }: { children: ReactNode }) {
  return (
    <WaitlistDialogProvider>
      <LandingSmoothScroll>
        <div
          className="dark min-h-dvh bg-[#230b17] text-zinc-100"
          style={{ colorScheme: "dark" }}
        >
          <LandingNav />
          <main className="px-4 pt-28 pb-16 md:px-8">{children}</main>
          <LandingHomeFooter />
        </div>
      </LandingSmoothScroll>
    </WaitlistDialogProvider>
  );
}
