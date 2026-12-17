import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const inputVariants = cva(
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
  {
    variants: {
      variant: {
        default: "",
        // Code-like text: ids, paths, commands, Markdown.
        mono: "font-mono",
        // The page title, edited in place (with `textSize`).
        title: "font-semibold tracking-tight",
      },
      // The `md:` twins keep the size at every window width: the base text shrinks from 16 to 14 px there.
      textSize: {
        default: "",
        xs: "text-xs md:text-xs",
        sm: "text-2sm md:text-2sm",
        xl: "text-xl md:text-xl",
        "2xl": "text-2xl md:text-2xl",
      },
    },
    defaultVariants: {
      variant: "default",
      textSize: "default",
    },
  }
)

function Input({
  className,
  type,
  variant,
  textSize,
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputVariants({ variant, textSize }), className)}
      {...props}
    />
  )
}

export { Input }
