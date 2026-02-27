import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@renderer/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center justify-center rounded-full border border-transparent px-2 py-0.5 text-[11px] font-semibold w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none transition-[color,box-shadow] overflow-hidden",
  {
    variants: {
      variant: {
        default: "bg-[var(--brand)] text-white [a&]:hover:bg-[var(--brand-hover)]",
        secondary:
          "bg-[var(--surface-alt)] text-[var(--text-2)] border border-[var(--border-subtle)] [a&]:hover:bg-[var(--surface-hover)]",
        destructive:
          "bg-[var(--danger-bg)] text-[var(--danger)] border border-[rgba(196,43,28,0.2)] [a&]:hover:bg-[rgba(196,43,28,0.14)]",
        outline:
          "border-[var(--border-strong)] text-[var(--text)] [a&]:hover:bg-[var(--surface-hover)]",
        ghost: "[a&]:hover:bg-[var(--surface-hover)] [a&]:hover:text-[var(--text)]",
        link: "text-[var(--brand)] underline-offset-4 [a&]:hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
