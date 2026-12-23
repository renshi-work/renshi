"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"

// `hue`: the track is see-through, with no range, over a strip the page draws behind it (a colour picker's hues).
const sliderTrackVariants = cva("relative grow overflow-hidden rounded-full data-horizontal:w-full data-vertical:h-full", {
  variants: {
    variant: {
      default: "bg-muted data-horizontal:h-1 data-vertical:w-1",
      hue: "bg-transparent data-horizontal:h-3 data-vertical:w-3",
    },
  },
  defaultVariants: { variant: "default" },
})

const sliderThumbVariants = cva(
  "relative block shrink-0 rounded-full ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 focus-visible:ring-3 focus-visible:outline-hidden active:ring-3 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "size-3 border border-ring bg-white",
        // Filled with `--slider-thumb`, set by the page (the hue under it).
        hue: "size-3.5 border-2 border-background bg-(--slider-thumb) shadow-sm",
      },
    },
    defaultVariants: { variant: "default" },
  }
)

function Slider({
  className,
  variant = "default",
  defaultValue,
  value,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> &
  VariantProps<typeof sliderTrackVariants>) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max]
  )

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        "relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={sliderTrackVariants({ variant })}
      >
        {variant === "default" && (
          <SliderPrimitive.Range
            data-slot="slider-range"
            className="absolute bg-primary select-none data-horizontal:h-full data-vertical:w-full"
          />
        )}
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          className={sliderThumbVariants({ variant })}
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
