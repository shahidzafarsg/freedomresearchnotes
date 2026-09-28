/** The FreedomResearchNotes mark: the FreedomSoft tile with a note and a highlighted line. */
export default function Logo({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="frn-logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14b8a6" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
        <linearGradient id="frn-logo-gl" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="240" height="240" rx="58" fill="url(#frn-logo-g)" />
      <rect x="8" y="8" width="240" height="120" rx="58" fill="url(#frn-logo-gl)" />
      <path d="M62 54h92v26H90v28h56v24H90v68H62z" fill="#fff" />
      <path d="M140 140h50l24 24v50a10 10 0 0 1-10 10h-64a10 10 0 0 1-10-10v-64a10 10 0 0 1 10-10z" fill="#fff" fillOpacity=".94" />
      <path d="M190 140v16a8 8 0 0 0 8 8h16z" fill="#c7d2fe" />
      <rect x="140" y="172" width="54" height="15" rx="4" fill="#fcd34d" />
      <path d="M146 179.5h42M146 202h56" stroke="#0f766e" strokeWidth="8" strokeLinecap="round" />
    </svg>
  )
}
