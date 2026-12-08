/**
 * 提案を待つ間のシェフ（D-89）。淡い色のフラットな SVG。
 * 動きは index.css の @keyframes だけで作る（JavaScript のタイマーは使わない）。
 * 飾りなので読み上げない
 */
export function ThinkingChef() {
  return (
    <svg
      className="thinking-chef"
      data-testid="thinking-chef"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 160 150"
      width="160"
      height="150"
    >
      {/* 体（エプロン）と腕組み */}
      <path
        d="M48 150c0-26 12-42 32-42s32 16 32 42Z"
        fill="#f4f1ea"
        stroke="#c9c2ae"
        strokeWidth="1.5"
      />
      <path d="M62 124h36v26H62Z" fill="#fff" stroke="#c9c2ae" strokeWidth="1.2" />
      <path
        d="M54 128c10 8 42 8 52 0"
        fill="none"
        stroke="#f2a7b5"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M54 128c10 8 42 8 52 0"
        fill="none"
        stroke="#fbd3db"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="56" cy="128" r="5" fill="#f9d9c0" stroke="#d9b48f" strokeWidth="1" />
      <circle cx="104" cy="128" r="5" fill="#f9d9c0" stroke="#d9b48f" strokeWidth="1" />
      {/* 頭（首の付け根を軸に首をかしげる） */}
      <g className="thinking-chef-head">
        <ellipse
          cx="80"
          cy="76"
          rx="26"
          ry="25"
          fill="#fbe3cf"
          stroke="#d9b48f"
          strokeWidth="1.5"
        />
        <path
          d="M56 56c-8-2-12-10-8-17 3-6 10-7 15-4 3-9 14-12 21-6 4-5 14-4 17 3 6-3 14 0 15 7 1 6-3 10-8 11-1 4-6 6-10 6H66c-5 0-9-2-10-6Z"
          fill="#fff"
          stroke="#c9c2ae"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M58 56h44v8c-10 4-34 4-44 0Z" fill="#fff" stroke="#c9c2ae" strokeWidth="1.5" />
        <circle cx="70" cy="78" r="2.4" fill="#6b5a4a" />
        <circle cx="90" cy="78" r="2.4" fill="#6b5a4a" />
        <ellipse cx="63" cy="85" rx="4.5" ry="3" fill="#f6b8b8" opacity=".7" />
        <ellipse cx="97" cy="85" rx="4.5" ry="3" fill="#f6b8b8" opacity=".7" />
        <path
          d="M76 88c2 2 6 2 8 0"
          fill="none"
          stroke="#8a6a55"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M65 71l8-2M87 69l8 2"
          fill="none"
          stroke="#8a6a55"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>
      {/* 考え事の吹き出し（雲。小さな丸 2 つでシェフとつなぐ） */}
      <circle cx="112" cy="56" r="2.6" fill="#fff" stroke="#c7d3e6" strokeWidth="1.2" />
      <circle cx="120" cy="47" r="4" fill="#fff" stroke="#c7d3e6" strokeWidth="1.2" />
      <g className="thinking-bubble">
        <path
          d="M104 36c-6-1-9-7-6-12 2-4 7-5 10-3 1-5 7-8 13-6 3-4 11-4 14 1 6-1 11 4 9 9 4 3 4 9-1 12-1 4-6 6-10 4-4 4-11 3-14-1-3 2-8 2-10-1-3 0-4-2-5-3Z"
          fill="#fff"
          stroke="#c7d3e6"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <g transform="translate(112 12) scale(.7)">
          <Rice className="thinking-dish thinking-dish-1" />
          <Soup className="thinking-dish thinking-dish-2" />
          <Main className="thinking-dish thinking-dish-3" />
          <Kobachi className="thinking-dish thinking-dish-4" />
        </g>
      </g>
    </svg>
  )
}

type DishProps = { className: string }

/** 4 つの料理は 40×40 の枠に描く */
function Rice({ className }: DishProps) {
  return (
    <g className={className}>
      <path d="M6 18c1-10 27-10 28 0Z" fill="#fff" stroke="#c9c2ae" strokeWidth="1.2" />
      <path
        d="M4 18h32c-1 9-7 14-16 14S5 27 4 18Z"
        fill="#f2a7b5"
        stroke="#c96f80"
        strokeWidth="1.2"
      />
    </g>
  )
}

function Soup({ className }: DishProps) {
  return (
    <g className={className}>
      <path
        d="M5 16h30c-1 10-7 16-15 16S6 26 5 16Z"
        fill="#c4553f"
        stroke="#8f3a2a"
        strokeWidth="1.2"
      />
      <ellipse cx="20" cy="16" rx="15" ry="3.5" fill="#e9b872" stroke="#8f3a2a" strokeWidth="1" />
      <circle cx="16" cy="16" r="1.4" fill="#7fb069" />
      <circle cx="24" cy="16.5" r="1.4" fill="#7fb069" />
    </g>
  )
}

function Main({ className }: DishProps) {
  return (
    <g className={className}>
      <ellipse cx="20" cy="24" rx="18" ry="8" fill="#fff" stroke="#c9c2ae" strokeWidth="1.2" />
      <path
        d="M9 22c2-7 20-8 23-1 1 4-5 7-12 7S8 26 9 22Z"
        fill="#d9894a"
        stroke="#a35f2a"
        strokeWidth="1.2"
      />
      <path
        d="M13 20c4-2 9-2 14 0"
        fill="none"
        stroke="#f1b57c"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </g>
  )
}

function Kobachi({ className }: DishProps) {
  return (
    <g className={className}>
      <path
        d="M8 18h24c-1 8-5 13-12 13S9 26 8 18Z"
        fill="#dceefc"
        stroke="#7a9cc6"
        strokeWidth="1.2"
      />
      <ellipse cx="20" cy="18" rx="12" ry="3" fill="#9ed36a" stroke="#6aa63b" strokeWidth="1" />
      <circle cx="16" cy="17" r="1.3" fill="#e74c3c" />
      <circle cx="23" cy="18" r="1.3" fill="#f6d365" />
    </g>
  )
}
