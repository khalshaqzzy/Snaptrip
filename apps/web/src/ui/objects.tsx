import type { ReactNode } from 'react';
import { cx } from './cx.js';

/**
 * The illustrated objects. Every stop, ride and booking type has one, drawn on a 96 unit grid with
 * flat shapes, round corners and three tones, so any of them can sit next to any other.
 */
const OBJECTS = {
  plane: (
    <>
      <path d="M40 50 22 78a4 4 0 0 0 3 6h7a6 6 0 0 0 5-2l25-30z" fill="#2f6fd6" />
      <path d="M44 40 30 18a4 4 0 0 1 4-6h6a6 6 0 0 1 5 2l22 25z" fill="#5b9bf5" />
      <path
        d="M10 34h6a5 5 0 0 1 4 2l6 8h50c8 0 13 3 13 6s-5 6-13 6H26c-7 0-12-3-13-8L8 38c-1-2 0-4 2-4z"
        fill="#fff"
      />
      <path d="M13 48c1 5 6 8 13 8h50c8 0 13-3 13-6H14z" fill="#d3e0f5" />
      <path d="M75 44h1c5 0 9 2 11 4H77a2 2 0 0 1-2-2z" fill="#2b303b" />
      <g fill="#5b9bf5">
        <circle cx="38" cy="49" r="2" />
        <circle cx="46" cy="49" r="2" />
        <circle cx="54" cy="49" r="2" />
        <circle cx="62" cy="49" r="2" />
      </g>
    </>
  ),
  car: (
    <>
      <path d="M26 40 33 25a8 8 0 0 1 7-5h20a8 8 0 0 1 7 4l9 16z" fill="#e2483d" />
      <path d="M33 40l5-11a4 4 0 0 1 4-3h5v14zM52 26h7a4 4 0 0 1 4 2l7 12H52z" fill="#cfe6ff" />
      <rect x="9" y="38" width="78" height="30" rx="12" fill="#ff6a55" />
      <path d="M9 56h78a12 12 0 0 1-12 12H21A12 12 0 0 1 9 56z" fill="#e2483d" />
      <rect x="78" y="45" width="9" height="7" rx="3.5" fill="#ffe27a" />
      <rect x="9" y="45" width="6" height="7" rx="3" fill="#b32a23" />
      <circle cx="28" cy="68" r="10" fill="#2b303b" />
      <circle cx="68" cy="68" r="10" fill="#2b303b" />
      <circle cx="28" cy="68" r="4" fill="#dfe3ea" />
      <circle cx="68" cy="68" r="4" fill="#dfe3ea" />
    </>
  ),
  scooter: (
    <>
      <circle cx="23" cy="70" r="12" fill="#2b303b" />
      <circle cx="75" cy="70" r="12" fill="#2b303b" />
      <circle cx="23" cy="70" r="5" fill="#dfe3ea" />
      <circle cx="75" cy="70" r="5" fill="#dfe3ea" />
      <path d="M61 22h9a4 4 0 0 1 4 3l9 40-8 2z" fill="#1c9c80" />
      <path d="M56 19h12a4 4 0 0 1 0 8H56z" fill="#2b303b" />
      <circle cx="75" cy="33" r="5" fill="#ffe27a" />
      <path
        d="M10 62c0-13 9-19 20-19h16c5 0 6 4 7 8l2 7h9l3-17c1-5 9-4 9 1l1 12c-7 1-12 6-14 13a4 4 0 0 1-4 3H37c0-8-6-14-14-14-5 0-10 2-13 6z"
        fill="#3cc9a5"
      />
      <path d="M37 70h22a4 4 0 0 0 4-3l1-5H34c2 2 3 5 3 8z" fill="#1c9c80" />
      <rect x="15" y="35" width="35" height="10" rx="5" fill="#8a4b2a" />
    </>
  ),
  train: (
    <>
      <path
        d="M28 80 18 90M68 80l10 10M26 88h44"
        stroke="#2b303b"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <rect x="17" y="8" width="62" height="72" rx="18" fill="#4f8df0" />
      <path d="M17 54h62v8a18 18 0 0 1-18 18H35a18 18 0 0 1-18-18z" fill="#2c64c4" />
      <rect x="25" y="22" width="46" height="25" rx="8" fill="#dcebff" />
      <path d="M46 22h4v25h-4z" fill="#4f8df0" />
      <rect x="36" y="12" width="24" height="6" rx="3" fill="#ffd452" />
      <circle cx="31" cy="66" r="5" fill="#ffe27a" />
      <circle cx="65" cy="66" r="5" fill="#ffe27a" />
    </>
  ),
  boat: (
    <>
      <path d="M46 8h4v54h-4z" fill="#8a4b2a" />
      <path d="M44 12v42H18c14-9 22-24 26-42z" fill="#ff8a66" />
      <path d="M52 16v38h28C72 38 62 24 52 16z" fill="#fff" />
      <path d="M52 38v16h28c-2-6-5-11-9-16z" fill="#ffd9cc" />
      <path
        d="M8 58h80a3 3 0 0 1 3 4c-3 11-10 18-21 18H27C16 80 9 73 6 62a3 3 0 0 1 2-4z"
        fill="#a85e35"
      />
      <path d="M8 69h80c-4 7-10 11-18 11H27c-9 0-15-4-19-11z" fill="#8a4b2a" />
      <path
        d="M4 82c6 0 6 5 12 5s6-5 12-5 6 5 12 5 6-5 12-5 6 5 12 5 6-5 12-5 6 5 12 5"
        stroke="#4fa8f5"
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
      />
    </>
  ),
  shoe: (
    <>
      <path
        d="M12 32c0-5 6-7 10-4 6 5 13 5 18-1 3-3 8-3 10 1 5 11 13 18 26 21 9 2 13 7 13 14v3H12z"
        fill="#ffb02e"
      />
      <path d="M12 32c0-5 6-7 10-4l3 2v36H12z" fill="#e58f0a" />
      <path d="M12 60h77v6a9 9 0 0 1-9 9H21a9 9 0 0 1-9-9z" fill="#fff" />
      <path d="M12 68h77c-1 4-5 7-9 7H21c-4 0-8-3-9-7z" fill="#d9dde5" />
      <path
        d="m45 39 9-5M52 46l9-5M60 52l8-5"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </>
  ),
  bike: (
    <>
      <g fill="none" stroke="#2b303b" strokeWidth="6">
        <circle cx="23" cy="62" r="16" />
        <circle cx="73" cy="62" r="16" />
      </g>
      <path
        d="M23 62 37 34h24L48 62H23m25 0L37 34m24 0 12 28"
        fill="none"
        stroke="#ff6a55"
        strokeWidth="6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M57 22h9a5 5 0 0 1 0 10"
        fill="none"
        stroke="#2b303b"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <rect x="27" y="25" width="20" height="8" rx="4" fill="#8a4b2a" />
      <circle cx="48" cy="62" r="5" fill="#ffd452" />
    </>
  ),
  bed: (
    <>
      <rect x="8" y="18" width="80" height="50" rx="14" fill="#8f6bdc" />
      <rect x="16" y="30" width="29" height="22" rx="8" fill="#fff" />
      <rect x="51" y="30" width="29" height="22" rx="8" fill="#fff" />
      <path d="M8 56a10 10 0 0 1 10-10h60a10 10 0 0 1 10 10v16H8z" fill="#c4a9ff" />
      <path d="M8 60h80v12H8z" fill="#a886f0" />
      <path
        d="M14 72h9v10a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3zM73 72h9v10a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3z"
        fill="#5b3d9e"
      />
    </>
  ),
  tumpeng: (
    <>
      <path d="M43 13c2-5 8-5 10 0l23 50H20z" fill="#ffd036" />
      <path d="M50 10c1 1 2 2 3 3l23 50H56z" fill="#f2b01e" />
      <path d="M48 4 60 14c-4 5-20 5-24 0z" fill="#3f9b4b" />
      <ellipse cx="48" cy="68" rx="42" ry="15" fill="#2f7d3b" />
      <ellipse cx="48" cy="64" rx="42" ry="14" fill="#53b45f" />
      <path d="M22 60c4-7 48-7 52 0 1 7-10 10-26 10s-27-3-26-10z" fill="#ffd036" />
      <path d="M56 70c12-1 19-4 18-10-1-2-5-4-10-5z" fill="#f2b01e" />
      <circle cx="20" cy="66" r="7" fill="#fff" />
      <circle cx="20" cy="66" r="3.5" fill="#ffab2e" />
      <circle cx="77" cy="66" r="6" fill="#e2483d" />
      <path
        d="M36 74c5-4 13-4 17 0"
        stroke="#a85e35"
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      />
    </>
  ),
  bowl: (
    <>
      <path d="m58 34 24-26M66 36l22-20" stroke="#a85e35" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="46" cy="42" rx="38" ry="13" fill="#ffcf5c" />
      <path
        d="M18 42c4-6 8 6 13 0s9 6 14 0 9 6 14 0 8 4 13 0"
        stroke="#fff0bf"
        strokeWidth="5"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="35" cy="36" r="8" fill="#fff" />
      <circle cx="35" cy="36" r="4" fill="#ff9f2e" />
      <path d="M54 32h12v8H54z" fill="#53b45f" />
      <path d="M6 44h80c0 20-12 34-29 36H35C18 78 6 64 6 44z" fill="#ff6a55" />
      <path d="M6 44h80c0 4 0 7-1 10H7c-1-3-1-6-1-10z" fill="#ff8a76" />
      <path d="M32 80h28v4a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4z" fill="#b32a23" />
    </>
  ),
  cup: (
    <>
      <path
        d="M36 18c-5-5 4-8 0-13M52 18c-5-5 4-8 0-13"
        stroke="#fff"
        strokeWidth="5"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M68 38h6a13 13 0 0 1 0 26h-8" fill="none" stroke="#e8743b" strokeWidth="8" />
      <path d="M14 28h58v30a20 20 0 0 1-20 20H34a20 20 0 0 1-20-20z" fill="#ff9156" />
      <path d="M56 28h16v30a20 20 0 0 1-20 20h-6c8-6 10-14 10-24z" fill="#e8743b" />
      <ellipse cx="43" cy="28" rx="29" ry="8" fill="#ffc19c" />
      <ellipse cx="43" cy="29" rx="23" ry="5.5" fill="#5b2f1a" />
      <ellipse cx="43" cy="84" rx="38" ry="6" fill="#fff" />
      <path d="M6 85c4 6 70 6 74 0 0 4-14 7-37 7S6 89 6 85z" fill="#d9dde5" />
    </>
  ),
  gate: (
    <>
      <path d="M38 78h20v8H38z" fill="#cfd4dd" />
      <path d="M5 86V66h5V54h5V42h5V30h5V18l6-9 6 9v68z" fill="#d9633b" />
      <path d="M91 86V66h-5V54h-5V42h-5V30h-5V18l-6-9-6 9v68z" fill="#d9633b" />
      <path d="M31 9v77h6V18zM65 9v77h-6V18z" fill="#a94424" />
      <g fill="#ffd9a8">
        <rect x="10" y="54" width="21" height="4" />
        <rect x="15" y="42" width="16" height="4" />
        <rect x="20" y="30" width="11" height="4" />
        <rect x="5" y="66" width="26" height="4" />
        <rect x="65" y="54" width="21" height="4" />
        <rect x="65" y="42" width="16" height="4" />
        <rect x="65" y="30" width="11" height="4" />
        <rect x="65" y="66" width="26" height="4" />
      </g>
      <rect x="4" y="82" width="88" height="8" rx="4" fill="#6b7280" />
    </>
  ),
  spring: (
    <>
      <path d="M12 22h72v30H12z" fill="#a9b1be" />
      <path d="M12 36h72v4H12z" fill="#8b94a3" />
      <path
        d="M8 18a6 6 0 0 1 6-6h68a6 6 0 0 1 6 6v3a5 5 0 0 1-10 0 5 5 0 0 1-10 0 5 5 0 0 1-10 0H38a5 5 0 0 1-10 0 5 5 0 0 1-10 0 5 5 0 0 1-10 0z"
        fill="#6cb33f"
      />
      <g fill="#5b6472">
        <rect x="26" y="38" width="16" height="9" rx="4.5" />
        <rect x="54" y="38" width="16" height="9" rx="4.5" />
      </g>
      <path d="M4 62h88v13a13 13 0 0 1-13 13H17A13 13 0 0 1 4 75z" fill="#2f8fe0" />
      <path d="M4 62h88v6H4z" fill="#7cc7f7" />
      <path d="M29 44h10v24H29zM57 44h10v24H57z" fill="#bfe6ff" />
      <g fill="#fff">
        <ellipse cx="34" cy="68" rx="11" ry="4" />
        <ellipse cx="62" cy="68" rx="11" ry="4" />
      </g>
    </>
  ),
  mountain: (
    <>
      <circle cx="70" cy="24" r="13" fill="#ffd036" />
      <path d="M52 44c4-7 11-7 15 0l22 37H34z" fill="#3a9d87" />
      <path d="M31 22c4-7 11-7 15 0l31 55a4 4 0 0 1-4 6H8a4 4 0 0 1-3-6z" fill="#4fc3a8" />
      <path d="M46 22 73 83H46L34 60z" fill="#3a9d87" opacity=".55" />
      <path d="M31 22c4-7 11-7 15 0l9 16-8 5-8-6-8 6-8-6z" fill="#fff" />
    </>
  ),
  beach: (
    <>
      <path d="M50 26 58 80" stroke="#8a4b2a" strokeWidth="5" strokeLinecap="round" />
      <path
        d="M12 46C10 22 30 6 52 8s36 20 34 40c-6-5-13-5-18 0-6-6-13-6-19-1-6-6-13-6-19 0-5-5-12-5-18-1z"
        fill="#ff6a55"
      />
      <path d="M30 47c0-18 8-34 20-39 12 6 19 22 18 40-6-6-13-6-19-1-6-6-13-6-19 0z" fill="#fff" />
      <path d="M49 47c-3-16-2-30 2-39h1c-2 0 3 16 1 37-2 0-3 1-4 2z" fill="#ff6a55" />
      <path d="M8 88c4-14 20-19 40-19s36 5 40 19z" fill="#ffd88a" />
      <path d="M48 69c20 0 36 5 40 19H64c0-9-6-15-16-19z" fill="#f2bd5c" />
    </>
  ),
  camera: (
    <>
      <path d="M32 26l5-10a5 5 0 0 1 4-3h14a5 5 0 0 1 4 3l5 10z" fill="#3d4250" />
      <rect x="7" y="24" width="82" height="56" rx="14" fill="#565d6e" />
      <path d="M7 40h82v26H7z" fill="#3d4250" />
      <circle cx="48" cy="53" r="22" fill="#fff" />
      <circle cx="48" cy="53" r="17" fill="#2b303b" />
      <circle cx="48" cy="53" r="10" fill="#4f8df0" />
      <circle cx="43" cy="48" r="4" fill="#fff" />
      <rect x="70" y="30" width="12" height="6" rx="3" fill="#ffd452" />
    </>
  ),
  ticket: (
    <>
      <path
        d="M8 34a8 8 0 0 1 8-8h64a8 8 0 0 1 8 8v6a8 8 0 0 0 0 16v6a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8v-6a8 8 0 0 0 0-16z"
        fill="#ff7fb4"
      />
      <path d="M62 26h18a8 8 0 0 1 8 8v6a8 8 0 0 0 0 16v6a8 8 0 0 1-8 8H62z" fill="#e2528f" />
      <path
        d="M62 31v36"
        stroke="#fff"
        strokeWidth="3"
        strokeDasharray="4 5"
        strokeLinecap="round"
      />
      <rect x="20" y="37" width="30" height="6" rx="3" fill="#fff" />
      <rect x="20" y="50" width="20" height="6" rx="3" fill="#ffd1e4" />
    </>
  ),
  wallet: (
    <>
      <rect
        x="22"
        y="10"
        width="46"
        height="34"
        rx="6"
        transform="rotate(-9 45 27)"
        fill="#5b9bf5"
      />
      <rect
        x="28"
        y="16"
        width="46"
        height="32"
        rx="6"
        transform="rotate(5 51 32)"
        fill="#ffd452"
      />
      <rect x="8" y="30" width="78" height="54" rx="14" fill="#1f8a52" />
      <path d="M8 66h78v4a14 14 0 0 1-14 14H22A14 14 0 0 1 8 70z" fill="#166b3e" />
      <path
        d="M14 40h66"
        stroke="#7fd6a4"
        strokeWidth="3"
        strokeDasharray="5 5"
        strokeLinecap="round"
      />
      <path d="M66 48h24a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H66a10 10 0 0 1 0-20z" fill="#3cb878" />
      <circle cx="68" cy="58" r="4" fill="#ffe27a" />
    </>
  ),
  bag: (
    <>
      <path
        d="M33 36V24a15 15 0 0 1 30 0v12"
        fill="none"
        stroke="#b03470"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path d="M17 32h62l6 48a8 8 0 0 1-8 9H19a8 8 0 0 1-8-9z" fill="#ff8fbd" />
      <path d="M58 32h21l6 48a8 8 0 0 1-8 9H60z" fill="#e8639c" />
      <circle cx="33" cy="42" r="4" fill="#7e1f4d" />
      <circle cx="63" cy="42" r="4" fill="#7e1f4d" />
    </>
  ),
  notes: (
    <>
      <rect x="18" y="16" width="60" height="70" rx="9" fill="#ffd55c" />
      <path d="M58 16h11a9 9 0 0 1 9 9v52a9 9 0 0 1-9 9H58z" fill="#f0b429" />
      <path d="M18 34v-9a9 9 0 0 1 9-9h42a9 9 0 0 1 9 9v9z" fill="#ff7d5c" />
      <g fill="#2b303b">
        <rect x="31" y="9" width="7" height="16" rx="3.5" />
        <rect x="58" y="9" width="7" height="16" rx="3.5" />
      </g>
      <g fill="#fff">
        <rect x="28" y="45" width="40" height="6" rx="3" />
        <rect x="28" y="57" width="32" height="6" rx="3" />
        <rect x="28" y="69" width="20" height="6" rx="3" />
      </g>
    </>
  ),
  tree: (
    <>
      <path d="M43 56h10l2 28a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3z" fill="#a85e35" />
      <circle cx="29" cy="46" r="20" fill="#3f9b4b" />
      <circle cx="67" cy="46" r="20" fill="#3f9b4b" />
      <circle cx="48" cy="31" r="24" fill="#53b45f" />
      <path
        d="M34 26c3-8 9-12 17-12"
        stroke="#8fdb96"
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M12 86c8-6 22-7 36-7s28 1 36 7a3 3 0 0 1-2 5H14a3 3 0 0 1-2-5z" fill="#8fd16f" />
    </>
  ),
  waterfall: (
    <>
      <path d="M8 30c0-9 6-16 15-16h50c9 0 15 7 15 16v44H8z" fill="#6b7a8f" />
      <path d="M8 30c0-9 6-16 15-16h9v60H8z" fill="#8695ab" />
      <path
        d="M8 26c2-10 9-15 18-14 8-5 36-5 44 0 9-1 16 4 18 14-9 5-17 2-22-3H30c-5 5-13 8-22 3z"
        fill="#53b45f"
      />
      <path d="M31 22h34v54H31z" fill="#5cc3f5" />
      <path
        d="M38 24v44M48 24v50M58 24v40"
        stroke="#d3f2ff"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d="M6 80c0-7 9-9 14-7 4-6 13-6 17-1 5-4 17-4 22 1 4-5 13-5 17 1 5-2 14 0 14 7 0 6-5 9-11 9H17c-6 0-11-3-11-9z"
        fill="#e9f8ff"
      />
    </>
  ),
  bridge: (
    <>
      <path
        d="M6 58C16 52 22 40 26 18c10 26 34 26 44 0 4 22 10 34 20 40"
        stroke="#ff9d6b"
        strokeWidth="5"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M37 37v22M48 39v20M59 37v22M16 50v9M80 50v9" stroke="#ff9d6b" strokeWidth="4" />
      <rect x="21" y="10" width="10" height="70" rx="4" fill="#e2483d" />
      <rect x="65" y="10" width="10" height="70" rx="4" fill="#e2483d" />
      <rect x="4" y="56" width="88" height="10" rx="4" fill="#b32a23" />
      <path
        d="M4 80c7-5 15-5 22 0s15 5 22 0 15-5 22 0 15 5 22 0v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"
        fill="#4fa8f5"
      />
    </>
  ),
  stall: (
    <>
      <path d="M16 38h7v48h-7zM73 38h7v48h-7z" fill="#8a4b2a" />
      <circle cx="35" cy="55" r="8" fill="#ff9f2e" />
      <circle cx="48" cy="53" r="8" fill="#e2483d" />
      <circle cx="61" cy="55" r="8" fill="#8fd16f" />
      <rect x="10" y="59" width="76" height="26" rx="5" fill="#d08a4e" />
      <rect x="10" y="59" width="76" height="8" rx="4" fill="#eab27a" />
      <path d="M18 10h60a5 5 0 0 1 5 4l7 24H6l7-24a5 5 0 0 1 5-4z" fill="#fff" />
      <path
        d="M18 10h9l-4 28H6l7-24a5 5 0 0 1 5-4zM41 10h14l1 28H40zM69 10h9a5 5 0 0 1 5 4l7 24H73z"
        fill="#ff6a55"
      />
      <path
        d="M6 37h17a8.5 8.5 0 0 1-17 0zM40 37h16a8 8 0 0 1-16 0zM73 37h17a8.5 8.5 0 0 1-17 0z"
        fill="#e2483d"
      />
      <path d="M23 37h17a8.5 8.5 0 0 1-17 0zM56 37h17a8.5 8.5 0 0 1-17 0z" fill="#dfe3ea" />
    </>
  ),
  palm: (
    <>
      <path d="M46 40c5 14 6 28 3 46h11c2-18 0-34-7-47z" fill="#a85e35" />
      <path d="M50 38C40 20 22 18 10 30c14-3 26 0 40 8z" fill="#3f9b4b" />
      <path d="M50 38C36 32 18 36 14 54c10-10 22-14 36-16z" fill="#53b45f" />
      <path d="M50 38c8-19 26-22 38-11-14-2-26 2-38 11z" fill="#53b45f" />
      <path d="M50 38c14-7 32-2 36 16-10-10-22-13-36-16z" fill="#3f9b4b" />
      <path d="M50 38C46 24 50 12 62 6c-3 12-5 21-12 32z" fill="#6fcb78" />
      <circle cx="46" cy="42" r="6" fill="#8a4b2a" />
      <circle cx="57" cy="43" r="6" fill="#6b3618" />
      <path d="M26 88c4-7 14-9 27-9s24 2 28 9z" fill="#ffd88a" />
    </>
  ),
  building: (
    <>
      <path d="M44 6a4 4 0 0 1 8 0l34 20a4 4 0 0 1-2 7H12a4 4 0 0 1-2-7z" fill="#f2b84b" />
      <path d="M16 38h12v36H16zM42 38h12v36H42zM68 38h12v36H68z" fill="#ffe3a8" />
      <path d="M28 38h14v36H28zM54 38h14v36H54z" fill="#d9942a" />
      <path d="M10 32h76v8H10z" fill="#d9942a" />
      <rect x="6" y="74" width="84" height="12" rx="5" fill="#f2b84b" />
      <circle cx="48" cy="22" r="5" fill="#fff" />
    </>
  ),
  map: (
    <>
      <path d="M8 22a5 5 0 0 1 7-4l19 8v60l-21-9a8 8 0 0 1-5-7z" fill="#9be28a" />
      <path d="M34 26l28-9v60l-28 9z" fill="#fff" />
      <path d="M62 17l21 8a8 8 0 0 1 5 7v47a5 5 0 0 1-7 5l-19-7z" fill="#8cc6ff" />
      <path
        d="M18 62c10-14 18 4 28-8s14-18 30-12"
        stroke="#ff6a55"
        strokeWidth="5"
        strokeDasharray="1 9"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M72 6c9 0 15 6 15 14 0 9-15 24-15 24S57 29 57 20C57 12 63 6 72 6z" fill="#ff6a55" />
      <circle cx="72" cy="20" r="6" fill="#fff" />
    </>
  ),
  torii: (
    <>
      <path d="M26 30h10l-3 58H22zM60 30h10l4 58H63z" fill="#e2483d" />
      <path d="M22 80h12l-.6 8H21zM62 80h12l1 8H63z" fill="#2b2f38" />
      <path d="M16 40h64v9H16z" fill="#c9372d" />
      <path d="M5 14c12 5 25 7 43 7s31-2 43-7l-4 14c-12 4-24 5-39 5S21 32 9 28z" fill="#e2483d" />
      <path d="M4 11c12 5 26 7 44 7s32-2 44-7l-1 6c-12 5-25 7-43 7S17 22 5 17z" fill="#2b2f38" />
      <path d="M42 31h12v11H42z" fill="#ffd452" />
    </>
  ),
  pagoda: (
    <>
      <path d="M46 4h4v14h-4z" fill="#e0a52b" />
      <circle cx="48" cy="6" r="4" fill="#ffd452" />
      <path d="M34 24h28v12H34zM30 44h36v13H30zM26 65h44v17H26z" fill="#fff1dc" />
      <path
        d="M34 24h5v12h-5zM57 24h5v12h-5zM30 44h5v13h-5zM61 44h5v13h-5zM26 65h6v17h-6zM64 65h6v17h-6z"
        fill="#d8503f"
      />
      <path d="M42 68h12v14H42z" fill="#8a2f24" />
      <path
        d="M48 13c5 6 12 9 24 10-2 4-6 6-10 6H34c-4 0-8-2-10-6 12-1 19-4 24-10z"
        fill="#3c4a66"
      />
      <path
        d="M48 33c7 6 16 9 30 10-2 5-7 7-12 7H30c-5 0-10-2-12-7 14-1 23-4 30-10z"
        fill="#46567a"
      />
      <path
        d="M48 54c9 6 20 9 37 10-3 5-9 7-14 7H25c-5 0-11-2-14-7 17-1 28-4 37-10z"
        fill="#3c4a66"
      />
      <rect x="16" y="81" width="64" height="8" rx="4" fill="#a9b0bd" />
    </>
  ),
  candi: (
    <>
      <path d="M45 4h6l2 12H43z" fill="#7d8595" />
      <path d="M48 12c7 5 10 12 10 22H38c0-10 3-17 10-22z" fill="#a9b1bf" />
      <path d="M48 12c7 5 10 12 10 22h-9c1-9 1-15-1-22z" fill="#868fa0" />
      <path
        d="M22 34c4 3 6 7 6 13H16c0-6 2-10 6-13zM74 34c4 3 6 7 6 13H68c0-6 2-10 6-13z"
        fill="#a9b1bf"
      />
      <path d="M32 34h32v13H32z" fill="#c3cad5" />
      <path d="M54 34h10v13H54z" fill="#9aa3b2" />
      <path d="M22 47h52v13H22z" fill="#a9b1bf" />
      <path d="M58 47h16v13H58z" fill="#868fa0" />
      <path d="M14 60h68v13H14z" fill="#c3cad5" />
      <path d="M62 60h20v13H62z" fill="#9aa3b2" />
      <path d="M6 73h84v14H6z" fill="#a9b1bf" />
      <path d="M66 73h24v14H66z" fill="#868fa0" />
      <path d="M42 87V64c0-5 2-8 6-10 4 2 6 5 6 10v23z" fill="#4a5160" />
    </>
  ),
  vase: (
    <>
      <path d="M36 12h24l-3 14H39z" fill="#e8743b" />
      <ellipse cx="48" cy="12" rx="13" ry="5" fill="#5b2f1a" />
      <path
        d="M39 24h18c16 7 24 19 24 33 0 16-14 29-33 29S15 73 15 57c0-14 8-26 24-33z"
        fill="#ff9156"
      />
      <path
        d="M57 24c16 7 24 19 24 33 0 16-14 29-33 29 13-10 18-20 18-33 0-12-3-21-9-29z"
        fill="#e8743b"
      />
      <path d="M16 50c10 5 21 7 32 7s22-2 32-7l1 9c-10 5-21 7-33 7s-23-2-33-7z" fill="#fff1dc" />
      <path
        d="m22 56 5 5 5-4 6 5 6-4 6 4 6-4 6 4 5-5 6 3"
        stroke="#3a7bd5"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  mosque: (
    <>
      <path d="M12 34h9v52h-9zM75 34h9v52h-9z" fill="#e7f4ef" />
      <path
        d="M16.5 14c4 5 6 9 6 14h-12c0-5 2-9 6-14zM79.5 14c4 5 6 9 6 14h-12c0-5 2-9 6-14z"
        fill="#e0a52b"
      />
      <path d="M10 28h13v7H10zM73 28h13v7H73z" fill="#c78a17" />
      <path d="M26 54h44v32H26z" fill="#fbf6ea" />
      <path
        d="M48 14c4 6 24 14 24 30 0 5-2 9-4 12H28c-2-3-4-7-4-12 0-16 20-24 24-30z"
        fill="#2ba58a"
      />
      <path d="M48 14c2 6 9 15 9 30 0 5-1 9-2 12H41c-1-3-2-7-2-12 0-15 7-24 9-30z" fill="#4cc4a7" />
      <path d="M46.5 5h3v11h-3z" fill="#e0a52b" />
      <path d="M41 86V72c0-5 3-8 7-11 4 3 7 6 7 11v14z" fill="#1d7f69" />
      <path
        d="M31 74c0-3 1.5-5 3.5-7 2 2 3.5 4 3.5 7v6h-7zM58 74c0-3 1.5-5 3.5-7 2 2 3.5 4 3.5 7v6h-7z"
        fill="#cfe6de"
      />
      <rect x="6" y="82" width="84" height="8" rx="4" fill="#b9c3cf" />
    </>
  ),
  house: (
    <>
      <path d="M18 46h60v36H18z" fill="#fff3df" />
      <path d="M18 46h6v36h-6zM45 46h6v36h-6zM72 46h6v36h-6z" fill="#9a5a34" />
      <path d="M27 54h15v18H27zM54 54h15v18H54z" fill="#ffd98f" />
      <path d="M34 54h2v18h-2zM61 54h2v18h-2zM27 62h15v2H27zM54 62h15v2H54z" fill="#9a5a34" />
      <path
        d="M26 20h44c4 10 11 18 22 23-2 6-7 8-12 8H16c-5 0-10-2-12-8 11-5 18-13 22-23z"
        fill="#4a5873"
      />
      <path d="M24 15h48a4 4 0 0 1 0 9H24a4 4 0 0 1 0-9z" fill="#35415a" />
      <path
        d="M36 24c-2 10-6 17-11 22M48 24v23M60 24c2 10 6 17 11 22"
        stroke="#6b7a99"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <rect x="10" y="80" width="76" height="9" rx="4.5" fill="#a9b0bd" />
    </>
  ),
  skewer: (
    <>
      <path d="M12 86 84 14M30 92 92 30" stroke="#d9a866" strokeWidth="4.5" strokeLinecap="round" />
      <g transform="rotate(-45 48 50)">
        <rect x="26" y="33" width="15" height="19" rx="6" fill="#a8542c" />
        <rect x="43" y="32" width="9" height="21" rx="4" fill="#5cb85f" />
        <rect x="54" y="33" width="15" height="19" rx="6" fill="#c4683a" />
        <rect x="20" y="57" width="15" height="19" rx="6" fill="#c4683a" />
        <rect x="37" y="56" width="9" height="21" rx="4" fill="#ffd452" />
        <rect x="48" y="57" width="15" height="19" rx="6" fill="#a8542c" />
        <path
          d="M29 38h9M57 38h9M23 62h9M51 62h9"
          stroke="#ffb989"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
    </>
  ),
} satisfies Record<string, ReactNode>;

export type ObjectName = keyof typeof OBJECTS;
export const OBJECT_NAMES = Object.keys(OBJECTS) as ObjectName[];

/**
 * One light for every object: a soft highlight from the top left and a shade along the bottom right.
 * Rendered once per page; each object refers to it.
 */
export function ObjectLight() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <filter
        id="object-light"
        x="-5%"
        y="-5%"
        width="110%"
        height="110%"
        colorInterpolationFilters="sRGB"
      >
        <feOffset in="SourceAlpha" dx="-3" dy="-4.5" result="up" />
        <feGaussianBlur in="up" stdDeviation="3" result="upSoft" />
        <feComposite in="SourceAlpha" in2="upSoft" operator="out" result="shade" />
        <feFlood floodColor="#1b1035" floodOpacity="0.3" />
        <feComposite in2="shade" operator="in" result="shadeInk" />
        <feOffset in="SourceAlpha" dx="2" dy="3" result="down" />
        <feGaussianBlur in="down" stdDeviation="1.6" result="downSoft" />
        <feComposite in="SourceAlpha" in2="downSoft" operator="out" result="glow" />
        <feFlood floodColor="#fff" floodOpacity="0.55" />
        <feComposite in2="glow" operator="in" result="glowInk" />
        <feMerge>
          <feMergeNode in="SourceGraphic" />
          <feMergeNode in="shadeInk" />
          <feMergeNode in="glowInk" />
        </feMerge>
      </filter>
    </svg>
  );
}

export function Obj({ name, className }: { name: ObjectName; className?: string }) {
  return (
    <svg viewBox="0 0 96 96" className={className} aria-hidden focusable="false">
      <g filter="url(#object-light)">{OBJECTS[name]}</g>
    </svg>
  );
}

/** First match wins, so the specific words come before the general ones. */
const word = (list: string) => new RegExp(`\\b(?:${list})s?\\b`, 'i');
const WORDS: [RegExp, ObjectName][] = [
  [word('airport|flights? (?:to|home|from)|fly|bandara|landing'), 'plane'],
  [
    word(
      'check[- ]?in|check[- ]?out|hotel|homestay(?! breakfast)|villas?|hostel|guesthouse|resort|penginapan',
    ),
    'bed',
  ],
  [word('jeep|drive|road trip|transfer|taxi'), 'car'],
  [word('snorkel\\w*|dive|diving|reefs?|swim\\w*|surf\\w*|beach\\w*|pantai|sandbank'), 'beach'],
  [
    word(
      'ferry|speedboat|longboat|boat|sail\\w*|cruise|harbou?r|jetty|phinisi|bosphorus|paddle|canoe|kayak',
    ),
    'boat',
  ],
  [word('bicycle|bike|cycling|sepeda'), 'bike'],
  [word('candi|prambanan|borobudur|mendut|ratu boko|plaosan|dieng'), 'candi'],
  [word('mosque|masjid|hagia sophia|istiqlal'), 'mosque'],
  [word('gedung sate|gallery|galeri|museum|cistern'), 'building'],
  [
    word(
      'coffee|kopi|pour[- ]?over|roaster\\w*|espresso|caf[eé]s?|kafe|matcha|tea(?! plantation)|teh',
    ),
    'cup',
  ],
  [word('sate|satay|yakitori|kebab|kofte|barbecue|bbq|skewers?'), 'skewer'],
  [word('nasi|warung|gudeg|tumpeng|taliwang|liwet'), 'tumpeng'],
  [
    word(
      'ramen|noodles?|mie|bakso|soto|rawon|pho|laksa|udon|soba|soup|bowl|breakfast|sarapan|lunch|dinner|food|hawker|eat|seafood|makan|meze|sushi|snacks?|tasting|grill\\w*|dim sum|pancakes?|toast|kitchen|bistro|restaurant',
    ),
    'bowl',
  ],
  [word('tirta|holy spring|hot springs?|water palace|pemandian'), 'spring'],
  [word('pura|besakih|uluwatu|tanah lot|goa gajah|gapura|bali\\w* temple'), 'gate'],
  [word('torii|shrine|jingu|jinja|fushimi|hachimangu'), 'torii'],
  [word('pagoda|senso-ji|temple|buddha|wat|gyeongbok\\w*'), 'pagoda'],
  [
    word(
      'hanok|bukchon|batak|toraja|tongkonan|desa adat|sade|sasak|huta|kampung naga|peranakan|shophouses?',
    ),
    'house',
  ],
  [
    word(
      'ceramics?|pottery|silver|batik|weaving|crafts?|workshop|keramik|perak|tenun|stationery|clay',
    ),
    'vase',
  ],
  [word('markets?|pasar|bazaar'), 'stall'],
  [word('shopping|mall|souvenirs?|malioboro|shops?|myeongdong|bookshops?'), 'bag'],
  [word('bridge|jembatan'), 'bridge'],
  [word('waterfalls?|air terjun|curug|tumpak sewu'), 'waterfall'],
  [
    word(
      'palace|kraton|keraton|gate|gedung|tower|monument|cathedral|palazzo|basilica|building|old town',
    ),
    'building',
  ],
  [
    word(
      'mount\\w*|gunung|volcan\\w*|crater|kawah|hills?|bukit|ridge|summit|viewpoint|bromo|rinjani|sunrise|piaynemo|padar|rim|cave',
    ),
    'mountain',
  ],
  [word('sunset|(?<!by the )bay|lagoon|gili|sand|islands?'), 'beach'],
  [
    word(
      'gardens?|forest(?:ed)?|park|terraces?|rice|sawah|plantation|savanna|jungle|dome|birds?|trail',
    ),
    'tree',
  ],
  [word('train|kereta|krl|lrt|mrt|subway|metro|shinkansen|whoosh|station|stasiun|line'), 'train'],
  [word('lake|river|danau|sungai|ferry|ferries|boat|speedboat|kapal|feri|cruise'), 'boat'],
  [word('show|concert|tickets?|dance|theme|ghibli|universal'), 'ticket'],
  // Only a hike. Shoes also stand for the way between two stops.
  [word('hikes?|hiking|trek\\w*'), 'shoe'],
  [word('kampung|village|neighbou?rhood'), 'house'],
  [word('map|tour|route'), 'map'],
];

const MEAL = word('lunch|dinner|breakfast|brunch|sarapan|makan siang|makan malam');
const MEALS: readonly ObjectName[] = ['cup', 'skewer', 'tumpeng', 'bowl'];

/** Picks the object that stands for a stop, from what the traveler or assistant called it. */
/** Two airports: "Nusa Air CGK → LBJ". */
const ROUTE = /\b[A-Z]{3} → [A-Z]{3}\b/;

export function objectFor(label: string, type?: string): ObjectName {
  if (type === 'flight' || ROUTE.test(label)) return 'plane';
  if (type === 'stay') return 'bed';
  // "Lunch near Mendut" is a meal, not a temple.
  if (type === 'food' || MEAL.test(label)) {
    const food = WORDS.find(([p, name]) => MEALS.includes(name) && p.test(label));
    return food?.[1] ?? 'bowl';
  }
  // A viewpoint before the airport is still a viewpoint.
  const words = type === 'activity' ? WORDS.filter(([, name]) => name !== 'plane') : WORDS;
  return words.find(([p]) => p.test(label))?.[1] ?? (type === 'transfer' ? 'car' : 'camera');
}

/** Things that say little about a place, because most days have them. */
const COMMON: readonly ObjectName[] = [
  ...(['camera', 'bed', 'plane', 'car', 'bag', 'shoe'] as const),
  ...(['bowl', 'cup', 'skewer', 'tumpeng'] as const),
];

/** The object of a day: what its title names if a stop agrees, else what its stops have most of. */
export function objectForDay(
  stops: readonly { label: string; type?: string }[],
  title?: string | null,
  /** The object of the day before, which only returns when this day has no other. */
  before?: ObjectName,
): ObjectName | undefined {
  const all = stops.map((s) => objectFor(s.label, s.type));
  const named = title ? objectFor(title) : undefined;
  const special = all.filter((o) => !COMMON.includes(o));
  const fresh = special.filter((o) => o !== before);
  const telling = fresh.length ? fresh : special;
  const times = (o: ObjectName) => telling.filter((t) => t === o).length;
  const most = Math.max(0, ...telling.map(times));
  const best = telling.filter((o) => times(o) === most);
  if (named && (special.includes(named) || (!best.length && named !== 'camera'))) return named;
  // A meal says more about a day than the bed at its end.
  const plain = all.filter((o) => o !== 'camera');
  return best[0] ?? plain.find((o) => o !== 'bed' && o !== 'plane') ?? plain[0] ?? all[0];
}

/** One object per day, so days that follow each other can be told apart. */
export function objectsForDays(
  days: readonly { stops: Parameters<typeof objectForDay>[0]; title?: string | null }[],
): (ObjectName | undefined)[] {
  const out: (ObjectName | undefined)[] = [];
  for (const day of days) out.push(objectForDay(day.stops, day.title, out.at(-1)));
  return out;
}

/** An object on its own soft tile. */
export function ObjTile({
  name,
  className,
  tone = 'bg-[color-mix(in_oklab,var(--day-tint),white_42%)]',
}: {
  name: ObjectName;
  className?: string;
  tone?: string;
}) {
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center inset-ring inset-ring-ink/4',
        tone,
        className ?? 'size-10 rounded-md',
      )}
    >
      <Obj name={name} className="size-[70%]" />
    </span>
  );
}
