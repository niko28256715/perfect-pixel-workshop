import { Check } from "lucide-react";

export type AvatarChassis = "sentinel" | "apollo" | "aero";

const CHASSIS: Array<{
  id: AvatarChassis;
  label: string;
  role: string;
  description: string;
}> = [
  {
    id: "sentinel",
    label: "Sentinel",
    role: "Cybernetic Hunter",
    description: "Tactical matte chassis with precision optical visor",
  },
  {
    id: "apollo",
    label: "Apollo",
    role: "Executive Vanguard",
    description: "Obsidian matte shell with crisp sterling architectural trim",
  },
  {
    id: "aero",
    label: "Aero",
    role: "Sleek Specialist",
    description: "Streamlined acoustic pod with soft ambient wave-bar telemetry",
  },
];

export function ChassisPicker({
  value,
  onChange,
}: {
  value: AvatarChassis;
  onChange: (value: AvatarChassis) => void;
}) {
  const activeChassis = CHASSIS.find((c) => c.id === value) ?? CHASSIS[0]!;

  return (
    <div className="flex w-full flex-col gap-3" aria-label="Avatar chassis selection">
      <div className="flex flex-col items-center justify-center rounded-xl border border-[#222222] bg-[#050505] p-5 text-center">
        <div className="h-28 w-28 sm:h-32 sm:w-32">
          <ChassisArt id={activeChassis.id} />
        </div>
        <div className="mt-2 text-sm font-semibold text-white">
          {activeChassis.label} ·{" "}
          <span className="font-normal text-[#A1A1AA]">{activeChassis.role}</span>
        </div>
        <p className="mt-1 max-w-md text-xs text-[#A1A1AA]">{activeChassis.description}</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {CHASSIS.map((chassis) => {
          const selected = value === chassis.id;
          return (
            <button
              key={chassis.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(chassis.id)}
              className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                selected
                  ? "border-white bg-white text-[#050505]"
                  : "border-[#222222] bg-[#0E0E10] text-[#A1A1AA] hover:border-white/40 hover:text-white"
              }`}
            >
              <span className="truncate">{chassis.label}</span>
              {selected && (
                <Check className="h-3.5 w-3.5 shrink-0 text-[#050505]" aria-label="Selected" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Three distinct head silhouettes rendered with clean monochrome CSS design tokens. */
export function ChassisArt({ id }: { id: AvatarChassis }) {
  if (id === "sentinel") {
    return (
      <svg viewBox="0 0 120 110" className="h-full w-full" aria-hidden="true">
        <polygon
          points="20,30 40,8 80,8 100,30 104,78 84,102 36,102 16,78"
          fill="var(--foreground)"
          fillOpacity="0.92"
          stroke="var(--muted-foreground)"
          strokeWidth="2"
        />
        <polygon points="8,44 18,38 18,74 8,68" fill="var(--muted-foreground)" fillOpacity="0.45" />
        <polygon
          points="112,44 102,38 102,74 112,68"
          fill="var(--muted-foreground)"
          fillOpacity="0.45"
        />
        <polygon points="28,42 92,42 86,66 34,66" fill="var(--obsidian)" />
        <rect x="38" y="50" width="16" height="6" rx="1" fill="var(--foreground)" />
        <rect x="66" y="50" width="16" height="6" rx="1" fill="var(--foreground)" />
        <line x1="44" y1="84" x2="76" y2="84" stroke="var(--muted-foreground)" strokeWidth="3" />
        <line x1="48" y1="91" x2="72" y2="91" stroke="var(--muted-foreground)" strokeWidth="3" />
      </svg>
    );
  }
  if (id === "apollo") {
    return (
      <svg viewBox="0 0 120 110" className="h-full w-full" aria-hidden="true">
        <ellipse
          cx="60"
          cy="56"
          rx="46"
          ry="48"
          fill="var(--obsidian-surface)"
          stroke="var(--foreground)"
          strokeWidth="2.5"
        />
        <path d="M60 8 L60 30" stroke="var(--foreground)" strokeWidth="2.5" />
        <path
          d="M22 58 Q60 34 98 58 Q60 74 22 58 Z"
          fill="var(--obsidian)"
          stroke="var(--muted-foreground)"
          strokeWidth="1.5"
        />
        <path
          d="M34 58 Q60 50 86 58"
          stroke="var(--foreground)"
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="60" cy="90" r="4" fill="var(--foreground)" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 110" className="h-full w-full" aria-hidden="true">
      <g transform="rotate(-10 60 55)">
        <path
          d="M14 56 Q14 18 60 18 Q106 18 106 56 Q106 88 60 88 Q14 88 14 56 Z"
          fill="var(--foreground)"
          fillOpacity="0.95"
          stroke="var(--muted-foreground)"
          strokeWidth="2"
        />
        <path d="M4 52 L16 46 L16 62 Z" fill="var(--muted-foreground)" fillOpacity="0.4" />
        <path d="M116 52 L104 46 L104 62 Z" fill="var(--muted-foreground)" fillOpacity="0.4" />
        <rect x="24" y="44" width="72" height="20" rx="10" fill="var(--obsidian)" />
        <rect x="32" y="51" width="56" height="6" rx="3" fill="var(--foreground)" />
      </g>
      <ellipse cx="60" cy="104" rx="26" ry="4" fill="var(--muted-foreground)" opacity="0.35" />
    </svg>
  );
}
