import { useState } from "react";

interface ClientAvatarProps {
  name: string;
  company?: string | null;
  profilePicUrl?: string | null;
  /** xs=24px  sm=32px  md=56px  lg=96px */
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  /** Highlight ring used in selection lists */
  selected?: boolean;
}

const SIZE_CLASSES = {
  xs: "w-6 h-6 text-[10px]",
  sm: "w-8 h-8 text-sm",
  md: "w-14 h-14 text-2xl",
  lg: "w-24 h-24 text-3xl",
} as const;

/**
 * Returns the first non-digit character of company (preferred) or name.
 * Falls back to "#" for pure-phone entries so we never show "5" for 549...
 */
function smartInitial(name: string, company?: string | null): string {
  for (const s of [company, name]) {
    if (!s) continue;
    const first = s.trim()[0];
    if (first && !/\d/.test(first)) return first.toUpperCase();
  }
  return "#";
}

/**
 * Shows a WhatsApp profile photo when available, falling back to smart
 * initials. Never shows a phone-number digit as the initial.
 */
export function ClientAvatar({
  name,
  company,
  profilePicUrl,
  size = "sm",
  className = "",
  selected = false,
}: ClientAvatarProps) {
  const [imgError, setImgError] = useState(false);

  const sizeClass = SIZE_CLASSES[size];
  const initial = smartInitial(name, company);
  const hasPhoto = !!profilePicUrl && !imgError;

  const colorClass = selected
    ? "bg-primary text-primary-foreground"
    : "bg-primary/10 text-primary";

  return (
    <div
      className={`relative ${sizeClass} rounded-full flex-shrink-0 flex items-center justify-center font-bold ${colorClass} ${className}`}
    >
      {hasPhoto ? (
        <img
          src={profilePicUrl!}
          alt={name}
          className="absolute inset-0 w-full h-full object-cover rounded-full"
          onError={() => setImgError(true)}
        />
      ) : (
        <span className="relative z-10 leading-none">{initial}</span>
      )}
    </div>
  );
}
