"use client";

import { IconNavigation } from "@tabler/icons-react";

import { useNavigationPreference } from "@/components/dashboard/NavigationPreferenceProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openNavigation } from "@/utils/maps";

type NavigateButtonProps = {
  lat: number;
  lng: number;
  disabled?: boolean;
  className?: string;
};

export function NavigateButton({
  lat,
  lng,
  disabled = false,
  className,
}: NavigateButtonProps) {
  const { app } = useNavigationPreference();

  function handleNavigate() {
    openNavigation(app, lat, lng);
  }

  return (
    <Button
      type="button"
      size="lg"
      className={cn("min-h-11 flex-1 gap-2", className)}
      disabled={disabled}
      onClick={handleNavigate}
    >
      <IconNavigation className="size-5" />
      Navigate
    </Button>
  );
}
