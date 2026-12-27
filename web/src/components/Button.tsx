import type { ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { useDesktop } from "../lib/hooks";
import { useInBar } from "../lib/surface";
import { Spinner } from "./Progress";

type Variant = "primary" | "secondary" | "danger" | "plain";
type Size = "sm" | "md" | "lg";

interface Props {
  children?: ReactNode;
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  isDisabled?: boolean;
  /** Busy looks busy: a spinner in place of the icon, and no second press. */
  isPending?: boolean;
  onPress?: () => unknown;
  type?: "button" | "submit";
  className?: string;
  "aria-label"?: string;
}

/** Every button of the dashboard: glass in the page's bar, a flat capsule in the page. */
export function Button(props: Props) {
  return useInBar() ? <BarButton {...props} /> : <FlatButton {...props} />;
}

const press = (onPress?: () => unknown) => onPress ? () => void onPress() : undefined;

function FlatButton({ children, variant = "primary", size = "sm", icon, isDisabled, isPending, onPress, type = "button", className = "", ...rest }: Props) {
  return (
    <button type={type} disabled={isDisabled || isPending} aria-busy={isPending || undefined} onClick={press(onPress)}
      className={`flat flat--${size} flat--${variant} ${children ? "" : "flat--icon"} ${className}`} {...rest}>
      {isPending ? <Spinner size={15} /> : icon}
      {children}
    </button>
  );
}

const tinted: Partial<Record<Variant, string>> = { primary: "bg-accent text-white", danger: "bg-danger text-white" };

/** A phone's bar has room for an icon, so there a button's words are only read out. */
function BarButton({ children, variant = "primary", icon, isDisabled, isPending, onPress, type = "button", className = "", ...rest }: Props) {
  const desktop = useDesktop();
  const round = !children || (!desktop && !!icon);
  const color = tinted[variant];
  return (
    <GlassButton type={type} size="md" material={color ? "tinted" : "clear"} disabled={isDisabled || isPending} aria-busy={isPending || undefined} onClick={press(onPress)}
      aria-label={round && typeof children === "string" ? children : undefined}
      className={`${color ?? ""} !h-11 !text-[15px] lg:!h-9 lg:!text-[13px] ${round ? "w-11 !px-0 lg:w-9" : "!px-4"} [&_svg]:!size-[19px] lg:[&_svg]:!size-4 ${className}`} {...rest}>
      <span className="inline-flex items-center gap-1.5">{isPending ? <Spinner size={16} /> : icon}{round ? null : children}</span>
    </GlassButton>
  );
}
