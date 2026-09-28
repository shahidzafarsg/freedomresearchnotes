import icon from '../../../public/favicon.svg?raw'

/** The FreedomResearchNotes mark, the same drawing as the window and installer icon. */
export default function Logo({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block shrink-0 [&>svg]:h-full [&>svg]:w-full ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: icon }}
    />
  )
}
