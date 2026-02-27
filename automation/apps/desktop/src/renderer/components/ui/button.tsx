import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@renderer/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[4px] border border-transparent text-[12.5px] font-semibold transition-[background-color,border-color,color,box-shadow] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-tint-2)] focus-visible:ring-offset-0",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--brand)] text-white border-[rgba(0,0,0,0.10)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]",
        destructive:
          "bg-[var(--danger)] text-white border-[rgba(0,0,0,0.10)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:brightness-[1.05] active:brightness-[0.96]",
        outline:
          "border-[var(--border-strong)] bg-white text-[var(--text)] shadow-[0_1px_0_rgba(255,255,255,0.6)] hover:bg-[var(--surface-alt)] active:bg-[var(--surface-hover)]",
        secondary:
          "bg-[var(--surface-alt)] text-[var(--text)] border-[var(--border-subtle)] hover:bg-[var(--surface-hover)]",
        ghost:
          "text-[var(--text-2)] hover:bg-black/[0.04] hover:text-[var(--text)]",
        link: "text-[var(--brand)] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3 has-[>svg]:px-2.5",
        xs: "h-6 gap-1 rounded-[4px] px-2 text-[11px] has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 rounded-[4px] gap-1 px-2.5 text-[12px] has-[>svg]:px-2",
        lg: "h-9 rounded-[4px] px-5 text-[13px] has-[>svg]:px-3.5",
        icon: "size-9",
        "icon-xs": "size-6 rounded-[4px] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7 rounded-[4px]",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
