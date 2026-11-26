import markAsset from "@/assets/niko-mark.png.asset.json";
interface NikoLogoProps {
  className?: string;
  size?: number;
  variant?: "horizontal" | "full" | "icon";
  showSubtitle?: boolean;
}

/**
 * Official Niko Insurance AI Platform Logo Component
 * Rendered with vector precision matching the brand shield & checkmark swoosh.
 */
export function NikoLogoIcon({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={markAsset.url}
      width={size}
      height={size}
      alt="Niko Insurance AI Platform"
      className={`rounded-md bg-white object-contain ${className}`}
    />
  );
}

export function NikoLogo({
  className = "",
  size = 36,
  variant = "horizontal",
  showSubtitle = true,
}: NikoLogoProps) {
  if (variant === "icon") {
    return <NikoLogoIcon size={size} className={className} />;
  }

  if (variant === "full") {
    return (
      <div className={`flex flex-col items-center text-center ${className}`}>
        <NikoLogoIcon size={size * 1.8} />
        <div className="mt-3">
          <span className="text-3xl font-extrabold tracking-tight text-foreground font-sans">
            Niko
          </span>
          {showSubtitle && (
            <p className="text-[11px] font-bold tracking-[0.25em] text-muted-foreground uppercase mt-0.5">
              Insurance AI Platform
            </p>
          )}
        </div>
      </div>
    );
  }

  // Default "horizontal" layout for navigation bars and headers
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <NikoLogoIcon size={size} className="shrink-0" />
      <div className="flex flex-col leading-none">
        <span className="text-lg font-extrabold tracking-tight text-foreground font-sans">
          Niko
        </span>
        {showSubtitle && (
          <span className="text-[9px] font-bold tracking-[0.18em] text-muted-foreground uppercase mt-1">
            Insurance AI Platform
          </span>
        )}
      </div>
    </div>
  );
}
