import type { SVGProps } from "react"
import {
  ICON_CORNER_RADIUS,
  ICON_MARK_OFFSET,
  ICON_MARK_SCALE,
  ICON_SIZE,
  ICON_VIEWBOX,
  MARK_PATH,
  MARK_VIEWBOX,
  WORDMARK_PATH,
  WORDMARK_VIEWBOX,
} from "./geometry.js"
import { ICON_THEME_COLORS, type IconTheme, type LogoTone, type LogoVariant, TONE_FILL } from "./tokens.js"

export interface SnortLogoBaseProps extends Omit<SVGProps<SVGSVGElement>, "viewBox"> {
  /** Color tone preset. Defaults to `"current"` (`currentColor`) so the logo inherits text color in dark and light themes. */
  tone?: LogoTone
  /** Accessible title. When omitted and no `aria-label` is supplied, the SVG defaults to decorative (`aria-hidden="true"`). */
  title?: string
}

export interface SnortLogoProps extends SnortLogoBaseProps {
  /** Logo lockup variant: full `"wordmark"` or compact `"mark"`. Defaults to `"wordmark"`. */
  variant?: LogoVariant
}

export interface SnortIconProps extends Omit<SVGProps<SVGSVGElement>, "viewBox"> {
  /** App icon tile theme. Defaults to `"dark"`. */
  theme?: IconTheme
  /** Corner radius on the 128x128 coordinate grid. Defaults to `28`. */
  radius?: number
  /** Accessible title. */
  title?: string
}

function getA11yProps(props: {
  title?: string
  "aria-label"?: string
  "aria-hidden"?: SVGProps<SVGSVGElement>["aria-hidden"]
}) {
  const hasLabel = Boolean(props.title || props["aria-label"])
  if (props["aria-hidden"] !== undefined) {
    return {
      role: hasLabel ? "img" : undefined,
      "aria-hidden": props["aria-hidden"],
    }
  }
  return hasLabel ? { role: "img" as const } : { "aria-hidden": true as const }
}

/**
 * Full "SNORT" geometric wordmark (387x89 aspect ratio).
 */
export function SnortWordmark({ tone = "current", fill, title, ...rest }: SnortLogoBaseProps) {
  const resolvedFill = fill ?? TONE_FILL[tone]
  const a11y = getA11yProps({ title, "aria-label": rest["aria-label"], "aria-hidden": rest["aria-hidden"] })

  return (
    <svg viewBox={WORDMARK_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg" {...a11y} {...rest}>
      {title && <title>{title}</title>}
      <path fillRule="evenodd" clipRule="evenodd" d={WORDMARK_PATH} fill={resolvedFill} />
    </svg>
  )
}

/**
 * Compact circular Snort snout mark (1:1 aspect ratio), derived from the "O" in the wordmark.
 */
export function SnortMark({ tone = "current", fill, title, ...rest }: SnortLogoBaseProps) {
  const resolvedFill = fill ?? TONE_FILL[tone]
  const a11y = getA11yProps({ title, "aria-label": rest["aria-label"], "aria-hidden": rest["aria-hidden"] })

  return (
    <svg viewBox={MARK_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg" {...a11y} {...rest}>
      {title && <title>{title}</title>}
      <path fillRule="evenodd" clipRule="evenodd" d={MARK_PATH} fill={resolvedFill} />
    </svg>
  )
}

/**
 * Rounded-square app icon tile containing the centered Snort snout mark.
 */
export function SnortIcon({ theme = "dark", radius = ICON_CORNER_RADIUS, title, ...rest }: SnortIconProps) {
  const palette = ICON_THEME_COLORS[theme]
  const a11y = getA11yProps({ title, "aria-label": rest["aria-label"], "aria-hidden": rest["aria-hidden"] })
  const scale = Number(ICON_MARK_SCALE.toFixed(6))

  return (
    <svg viewBox={ICON_VIEWBOX} fill="none" xmlns="http://www.w3.org/2000/svg" {...a11y} {...rest}>
      {title && <title>{title}</title>}
      {palette.border ? (
        <rect
          x={1}
          y={1}
          width={ICON_SIZE - 2}
          height={ICON_SIZE - 2}
          rx={Math.max(0, radius - 1)}
          fill={palette.background}
          stroke={palette.border}
          strokeWidth={2}
        />
      ) : (
        <rect width={ICON_SIZE} height={ICON_SIZE} rx={radius} fill={palette.background} />
      )}
      <g transform={`translate(${ICON_MARK_OFFSET} ${ICON_MARK_OFFSET}) scale(${scale})`}>
        <path fillRule="evenodd" clipRule="evenodd" d={MARK_PATH} fill={palette.foreground} />
      </g>
    </svg>
  )
}

/**
 * Unified Snort logo component supporting both `"wordmark"` and `"mark"` variants.
 */
export function SnortLogo({ variant = "wordmark", ...rest }: SnortLogoProps) {
  return variant === "mark" ? <SnortMark {...rest} /> : <SnortWordmark {...rest} />
}
