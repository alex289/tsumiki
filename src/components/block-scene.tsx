const block = { width: 18, height: 18, rx: 4 }

// Columns of blocks on the ground. Each entry is [x, number of blocks].
function Skyline({ columns, opacity }: { columns: [number, number][]; opacity: number }) {
  return (
    <g fill="currentColor" opacity={opacity}>
      {columns.flatMap(([x, height]) =>
        Array.from({ length: height }, (_, i) => (
          <rect key={x + '-' + i} x={x} y={110 - i * 20} {...block} />
        )),
      )}
    </g>
  )
}

// A landscape of building blocks around the Tsumiki mark. "Tsumiki" are wooden toy blocks.
export function BlockScene() {
  return (
    <svg viewBox="0 0 400 160" aria-hidden className="w-full">
      <defs>
        <linearGradient id="block-sky" x2="0" y2="1">
          <stop className="[stop-color:#d9daf8] dark:[stop-color:#141431]" />
          <stop offset="1" className="[stop-color:#fff1dd] dark:[stop-color:#39366e]" />
        </linearGradient>
        <linearGradient id="block-ground" x2="0" y2="1">
          <stop className="[stop-color:#c9caf2] dark:[stop-color:#26254f]" />
          <stop offset="1" className="[stop-color:var(--tint)]" />
        </linearGradient>
      </defs>
      <path fill="url(#block-sky)" d="M0 0h400v130H0z" />

      <circle cx="292" cy="44" r="20" fill="#ffcc84" className="dark:hidden" />
      <g fill="#f4f1ff" className="hidden dark:block">
        <path d="M299 24a20 20 0 1 0 12 31 22 22 0 0 1-12-31Z" />
        <circle cx="96" cy="26" r="1.2" />
        <circle cx="152" cy="16" r="1" />
        <circle cx="246" cy="24" r="1.2" />
        <circle cx="342" cy="20" r="1" />
        <circle cx="376" cy="46" r="1.2" />
        <circle cx="124" cy="52" r="1" />
      </g>
      <g fill="#fff" className="opacity-70 dark:opacity-10">
        <path d="M104 40a5 5 0 0 1 5-5h9a7 7 0 0 1 13 0h8a5 5 0 0 1 0 10h-30a5 5 0 0 1-5-5Z" />
      </g>

      <g className="text-brand dark:text-[#8f8ff0]">
        <Skyline
          opacity={0.13}
          columns={[
            [2, 2],
            [22, 3],
            [42, 4],
            [62, 3],
            [82, 1],
            [252, 1],
            [272, 2],
            [292, 3],
            [352, 2],
            [372, 4],
            [392, 3],
          ]}
        />
        <Skyline
          opacity={0.2}
          columns={[
            [22, 1],
            [42, 2],
            [62, 1],
            [292, 1],
            [372, 2],
            [392, 1],
          ]}
        />
      </g>
      <path fill="url(#block-ground)" d="M0 128h400v32H0z" />

      {/* The mark */}
      <g className="fill-[#18181b] dark:fill-[#fafafa]">
        <rect x="152" y="64" width="29" height="29" rx="6.5" />
        <rect x="187" y="64" width="29" height="29" rx="6.5" />
        <rect x="222" y="64" width="29" height="29" rx="6.5" />
      </g>
      <rect x="187" y="99" width="29" height="29" rx="6.5" className="fill-brand" />

      {/* A house with an arch, and a few blocks left over */}
      <g>
        <path
          fill="#5b5bd6"
          d="M310 128v-24a4 4 0 0 1 4-4h40a4 4 0 0 1 4 4v24h-14a10 10 0 0 0-20 0Z"
        />
        <rect x="314" y="78" width="19" height="20" rx="4" fill="#ffcc84" />
        <rect x="335" y="78" width="19" height="20" rx="4" fill="#a5a6ee" />
        <path
          fill="#e58a6b"
          d="M331.6 54.5a3.5 3.5 0 0 1 4.800 0l20.5 17.5c1.800 1.600.8 4-1.500 4h-42.800c-2.300 0-3.300-2.400-1.500-4Z"
        />
        <rect x="368" y="110" width="18" height="18" rx="4" fill="#ffcc84" />
        <circle cx="277" cy="120" r="8" fill="#e58a6b" />
        <rect x="104" y="110" width="18" height="18" rx="4" fill="#a5a6ee" />
        <rect
          x="124"
          y="110"
          width="18"
          height="18"
          rx="4"
          fill="#ffcc84"
          transform="rotate(12 133 119)"
        />
      </g>
      <g
        fill="none"
        stroke="#fff"
        strokeLinecap="round"
        strokeWidth="1.5"
        className="opacity-60 dark:opacity-10"
      >
        <path d="M40 138h34m92 5h52m70-6h26m22 9h34M112 150h28" />
      </g>
    </svg>
  )
}
