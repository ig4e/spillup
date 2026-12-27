import { Spinner } from "@heroui/react";
import type { ReactNode } from "react";
import { useDesktop } from "../lib/hooks";
import { GlassButton, type GlassButtonSize } from "@/components/liquid-glass/glass-button";

type Variant = "primary" | "secondary" | "tertiary" | "ghost" | "danger";

interface Props {
  children?: ReactNode;
  variant?: Variant;
  size?: GlassButtonSize;
  icon?: ReactNode;
  isIconOnly?: boolean;
  isDisabled?: boolean;
  /** Busy looks busy: a spinner in front of the label, and no second press. */
  isPending?: boolean;
  onPress?: () => unknown;
  type?: "button" | "submit";
  className?: string;
  "aria-label"?: string;
}

const tinted: Partial<Record<Variant, string>> = {
  primary: "bg-accent text-white",
  danger: "bg-danger text-white",
};
const iconOnly: Record<GlassButtonSize, string> = { sm: "w-8 !px-0", md: "w-10 !px-0", lg: "w-12 !px-0", xl: "w-16 !px-0" };

/** Every button of the dashboard: tinted glass for the main action, clear glass for the rest. */
export function Button({ children, variant = "primary", size: asked, icon, isIconOnly, isDisabled, isPending, onPress, type = "button", className = "", ...rest }: Props) {
  // A finger needs more room than a pointer.
  const size = asked ?? (useDesktop() ? "sm" : "md");
  const color = tinted[variant];
  return (
    <GlassButton
      type={type}
      size={size}
      material={color ? "tinted" : "clear"}
      icon={isPending ? undefined : icon}
      iconPosition="start"
      disabled={isDisabled || isPending}
      aria-busy={isPending || undefined}
      onClick={onPress ? () => void onPress() : undefined}
      className={`${color ?? ""} ${isIconOnly ? iconOnly[size] : ""} [&_svg]:size-4 ${className}`}
      {...rest}
    >
      {isPending ? <Spinner size="sm" color="current" className="mr-1.5" /> : null}
      {children}
    </GlassButton>
  );
}
