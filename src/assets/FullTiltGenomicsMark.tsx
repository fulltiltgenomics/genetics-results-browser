import type { SVGProps } from "react";

/** the Full Tilt Genomics "/" mark, drawn in the current text colour so it follows the theme */
export const FullTiltGenomicsMark = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 32 32" width="1em" height="1em" aria-hidden="true" {...props}>
    <path d="M9 26 23 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);
