import { useId } from "react";
import { Folder } from "lucide-react";

const gradients = {
  today: ["#ffcf37", "#ffae0b"],
  night: ["#a39ff5", "#7265df"],
  inbox: ["#63b9ff", "#2b86fc"],
};

const shapes = {
  today: (
    <path d="M10.65 2.35Q12 .15 13.35 2.35L16.1 8l6.2.83q2.05.36.52 2l-4.55 4.54.98 6q.29 2.22-1.66 1.11L12 19.43l-5.59 3.05q-1.95 1.1-1.66-1.11l.98-6-4.55-4.54q-1.53-1.64.52-2L7.9 8z" />
  ),
  night: (
    <>
      <path d="M19.9 15.4A9.4 9.4 0 0 1 8.8 2.8 9.6 9.6 0 1 0 21 15.1Z" />
      <path
        d="m17 3 .85 2.55L20.5 6.5l-2.65.9L17 10l-.95-2.6-2.55-.9 2.55-.95Z"
        fill="#8996f1"
      />
    </>
  ),
  inbox: (
    <>
      <path d="m2.5 12 3-7.2q.4-1.1 1.7-1.1h9.6q1.3 0 1.7 1.1l3 7.2v6.4q0 2-2 2h-15q-2 0-2-2z" />
      <path
        d="M5 11.2h4l1.3 2.7h3.4l1.3-2.7h4"
        fill="none"
        stroke="white"
        strokeWidth="1.65"
      />
    </>
  ),
  later: (
    <>
      <rect x="2" y="3.2" width="20" height="18" rx="4" fill="#f35b50" />
      <path d="M2 8h20" stroke="white" strokeOpacity=".9" strokeWidth="1.75" />
      <path d="M7 2v3m10-3v3" stroke="#df473e" strokeWidth="2.2" />
      <path
        d="M7.5 12h1m3.5 0h1m3.5 0h.1m-9.1 4h1m3.5 0h1"
        stroke="white"
        strokeWidth="2.2"
      />
    </>
  ),
  all: (
    <>
      <path
        d="M2 12.8 12 18l10-5.2M2 17l10 5 10-5"
        stroke="#7d7de7"
        strokeWidth="2"
      />
      <path
        d="M2 8 12 2.4 22 8 12 13.6z"
        fill="#8d90f4"
        stroke="#8d90f4"
        strokeWidth="1.75"
      />
    </>
  ),
  done: (
    <>
      <rect
        x="3.5"
        y="2.3"
        width="17.6"
        height="19.4"
        rx="3.2"
        fill="#41b886"
      />
      <path
        d="M7.2 3v18"
        stroke="#24795b"
        strokeOpacity=".45"
        strokeWidth="1.4"
      />
      <path d="m10.8 12 2.2 2.1 4.4-5" stroke="white" strokeWidth="1.9" />
    </>
  ),
};

export default function TodoIcon({ name, size = 20 }) {
  const id = useId();
  const colors = gradients[name];
  if (name === "folder")
    return <Folder size={size} strokeWidth={1.75} aria-hidden />;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      fill={colors ? `url(#${id})` : "none"}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {colors && (
        <defs>
          <linearGradient id={id} x2="0%" y2="100%">
            <stop stopColor={colors[0]} />
            <stop offset="1" stopColor={colors[1]} />
          </linearGradient>
        </defs>
      )}
      {shapes[name]}
    </svg>
  );
}
