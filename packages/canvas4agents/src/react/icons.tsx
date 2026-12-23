import type { ReactNode, SVGProps } from 'react'

/** Small stroke icons on a 24 px grid; they take the text color. */
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { size?: number }

function icon(paths: ReactNode) {
  // biome-ignore lint/correctness/noComponentHookFactories: each icon is made once at module load, never during render.
  return function Icon({ size = 16, ...props }: IconProps) {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        height={size}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        viewBox="0 0 24 24"
        width={size}
        {...props}
      >
        {paths}
      </svg>
    )
  }
}

export const PointerIcon = icon(<path d="M5 3l14 7-6 2-2 6z" />)
export const HandIcon = icon(
  <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5v-1a1.5 1.5 0 0 1 3 0V11m0-6a1.5 1.5 0 0 1 3 0v7m0-3.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1.5a7 7 0 0 1-5.6-2.8L3.6 15a1.6 1.6 0 0 1 2.4-2.1L8 15" />,
)
export const PenIcon = icon(<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />)
export const TextIcon = icon(<path d="M5 6V4h14v2M12 4v16M9 20h6" />)
export const ButtonIcon = icon(
  <>
    <rect height="10" rx="3" width="18" x="3" y="7" />
    <path d="M8 12h8" />
  </>,
)
export const ImageIcon = icon(
  <>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="M21 16l-5-5-9 9" />
  </>,
)
export const DividerIcon = icon(<path d="M3 12h18" />)
export const SectionIcon = icon(
  <>
    <rect height="16" rx="2" width="18" x="3" y="4" />
    <path d="M3 10h18" />
  </>,
)
export const UndoIcon = icon(<path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />)
export const RedoIcon = icon(<path d="M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3" />)
export const PlayIcon = icon(<path d="M7 4l13 8-13 8z" />)
export const PauseIcon = icon(<path d="M8 5v14M16 5v14" />)
export const RestartIcon = icon(<path d="M4 4v6h6M4.5 10a8 8 0 1 1-.5 4" />)
export const SlidersIcon = icon(
  <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4" />,
)
export const ChevronDownIcon = icon(<path d="M6 9l6 6 6-6" />)
export const ChevronLeftIcon = icon(<path d="M15 6l-6 6 6 6" />)
export const ChevronRightIcon = icon(<path d="M9 6l6 6-6 6" />)
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />)
export const MinusIcon = icon(<path d="M5 12h14" />)
export const FitIcon = icon(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />)
export const CheckIcon = icon(<path d="M5 12l5 5 9-10" />)
export const MonitorIcon = icon(
  <>
    <rect height="12" rx="2" width="18" x="3" y="4" />
    <path d="M8 20h8M12 16v4" />
  </>,
)
/** A width between two edges. */
export const WidthIcon = icon(<path d="M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3" />)
export const PhoneIcon = icon(
  <>
    <rect height="18" rx="2" width="10" x="7" y="3" />
    <path d="M11 18h2" />
  </>,
)
export const ArrowLeftIcon = icon(<path d="M19 12H5M11 6l-6 6 6 6" />)
export const ArrowUpIcon = icon(<path d="M12 19V5M6 11l6-6 6 6" />)
export const ArrowDownIcon = icon(<path d="M12 5v14M6 13l6 6 6-6" />)
export const CornerUpIcon = icon(<path d="M9 10l-5-5-5 5M4 5v9a5 5 0 0 0 5 5h11" />)
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />)
export const EyeIcon = icon(
  <>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </>,
)
export const EyeOffIcon = icon(
  <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
)
export const LockIcon = icon(
  <>
    <rect height="10" rx="2" width="16" x="4" y="11" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </>,
)
export const UnlockIcon = icon(
  <>
    <rect height="10" rx="2" width="16" x="4" y="11" />
    <path d="M8 11V7a4 4 0 0 1 7.5-2" />
  </>,
)
export const TrashIcon = icon(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />)
export const CopyIcon = icon(
  <>
    <rect height="12" rx="2" width="12" x="8" y="8" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </>,
)
export const MoreIcon = icon(
  <>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </>,
)
export const CommentIcon = icon(
  <path d="M4 20V8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8z" />,
)
export const GripIcon = icon(
  <>
    <circle cx="9" cy="6" r="1" />
    <circle cx="15" cy="6" r="1" />
    <circle cx="9" cy="12" r="1" />
    <circle cx="15" cy="12" r="1" />
    <circle cx="9" cy="18" r="1" />
    <circle cx="15" cy="18" r="1" />
  </>,
)
export const LinkIcon = icon(
  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
)
export const SparkIcon = icon(<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />)
export const PinIcon = icon(<path d="M12 17v4M8 3h8l-1 6 3 4H6l3-4z" />)
export const BracesIcon = icon(
  <path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1" />,
)
export const AlignLeftIcon = icon(<path d="M4 4v16M8 8h10M8 16h6" />)
export const AlignCenterXIcon = icon(<path d="M12 4v16M6 8h12M8 16h8" />)
export const AlignRightIcon = icon(<path d="M20 4v16M6 8h10M10 16h6" />)
export const AlignTopIcon = icon(<path d="M4 4h16M8 8v10M16 8v6" />)
export const AlignCenterYIcon = icon(<path d="M4 12h16M8 6v12M16 8v8" />)
export const AlignBottomIcon = icon(<path d="M4 20h16M8 6v10M16 10v6" />)
export const TextLeftIcon = icon(<path d="M4 6h16M4 12h10M4 18h14" />)
export const TextCenterIcon = icon(<path d="M4 6h16M7 12h10M5 18h14" />)
export const TextRightIcon = icon(<path d="M4 6h16M10 12h10M6 18h14" />)
export const TextJustifyIcon = icon(<path d="M4 6h16M4 12h16M4 18h16" />)
export const UploadIcon = icon(<path d="M12 16V4M7 9l5-5 5 5M4 20h16" />)
/** Two corners pulled apart: open in a larger view. */
export const ExpandIcon = icon(<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />)
