import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/**
 * tailwind-merge knows only Tailwind's default font sizes, so it read the project's sizes (`text-small`,
 * `text-heading` and so on, from the `--text-*` tokens in index.css) as text colours and dropped them next to
 * a colour class such as `text-ink-muted`. Registering them as the `text` theme scale keeps both.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["display", "title", "heading", "body", "data", "small", "mono"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
