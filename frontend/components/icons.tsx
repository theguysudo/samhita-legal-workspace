import React from 'react';

type P = { size?: number; className?: string; strokeWidth?: number };

const base = ({ size = 16, className, strokeWidth = 1.7 }: P) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true,
});

export const Icon = {
  Scale: (p: P) => (
    <svg {...base(p)}><path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0L7 7zm10 0l-3 7a3 3 0 0 0 6 0l-3-7zM8 21h8" /></svg>
  ),
  Home: (p: P) => <svg {...base(p)}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></svg>,
  Doc: (p: P) => <svg {...base(p)}><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M10 13h8M10 17h6" /></svg>,
  Folder: (p: P) => <svg {...base(p)}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>,
  Branch: (p: P) => <svg {...base(p)}><circle cx="6" cy="5" r="2.2" /><circle cx="6" cy="19" r="2.2" /><circle cx="18" cy="8" r="2.2" /><path d="M6 7.2v9.6M18 10.2c0 4-5 3.4-9.5 6.2" /></svg>,
  Merge: (p: P) => <svg {...base(p)}><circle cx="6" cy="5" r="2.2" /><circle cx="6" cy="19" r="2.2" /><circle cx="18" cy="12" r="2.2" /><path d="M6 7.2v9.6M6 8c0 3 4 4 9.8 4" /></svg>,
  Sparkle: (p: P) => <svg {...base(p)}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" /></svg>,
  Users: (p: P) => <svg {...base(p)}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5.2a3.2 3.2 0 0 1 0 6.1M21 20c0-2.8-1.8-5.1-4.4-5.8" /></svg>,
  Clock: (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  Archive: (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10h14V9M10 13h4" /></svg>,
  Map: (p: P) => <svg {...base(p)}><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" /><path d="M9 4v14M15 6v14" /></svg>,
  Search: (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>,
  Plus: (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>,
  X: (p: P) => <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>,
  Check: (p: P) => <svg {...base(p)}><path d="M5 12.5l4.5 4.5L19 7" /></svg>,
  ChevronRight: (p: P) => <svg {...base(p)}><path d="M9 6l6 6-6 6" /></svg>,
  ChevronLeft: (p: P) => <svg {...base(p)}><path d="M15 6l-6 6 6 6" /></svg>,
  ChevronDown: (p: P) => <svg {...base(p)}><path d="M6 9l6 6 6-6" /></svg>,
  Download: (p: P) => <svg {...base(p)}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>,
  Upload: (p: P) => <svg {...base(p)}><path d="M12 16V5M7 9l5-5 5 5M5 20h14" /></svg>,
  Comment: (p: P) => <svg {...base(p)}><path d="M4 5h16v11H9l-5 4z" /></svg>,
  Link: (p: P) => <svg {...base(p)}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>,
  Shield: (p: P) => <svg {...base(p)}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></svg>,
  Lock: (p: P) => <svg {...base(p)}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>,
  Offline: (p: P) => <svg {...base(p)}><path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 3.2-2.1M19 13a10 10 0 0 0-2.4-1.8M2 9.5a15 15 0 0 1 4-2.7M22 9.5a15 15 0 0 0-9.5-3.9" /><circle cx="12" cy="20" r="0.6" /></svg>,
  Play: (p: P) => <svg {...base(p)}><path d="M7 5l12 7-12 7z" /></svg>,
  ArrowRight: (p: P) => <svg {...base(p)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  ArrowLeft: (p: P) => <svg {...base(p)}><path d="M19 12H5M11 6l-6 6 6 6" /></svg>,
  Refresh: (p: P) => <svg {...base(p)}><path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" /></svg>,
  Trash: (p: P) => <svg {...base(p)}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>,
  Edit: (p: P) => <svg {...base(p)}><path d="M4 20h4l11-11-4-4L4 16z" /><path d="M13 6l4 4" /></svg>,
  Bold: (p: P) => <svg {...base(p)} strokeWidth={2.2}><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" /></svg>,
  Italic: (p: P) => <svg {...base(p)} strokeWidth={2}><path d="M10 5h7M7 19h7M14 5l-4 14" /></svg>,
  Underline: (p: P) => <svg {...base(p)} strokeWidth={2}><path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" /></svg>,
  Strike: (p: P) => <svg {...base(p)} strokeWidth={1.9}><path d="M5 12h14M16.5 7.5C16 5.8 14.3 5 12 5 9.5 5 7.5 6.2 7.5 8c0 1.6 1.4 2.5 4.2 3.2M7.5 16.5c.5 1.8 2.2 2.5 4.5 2.5 2.5 0 4.5-1.2 4.5-3 0-.8-.4-1.5-1-2" /></svg>,
  Highlight: (p: P) => <svg {...base(p)}><path d="M9 14l-3 3v3h3l3-3" /><path d="M12 4l8 8-5 5-8-8z" /><path d="M15 7l2-2" /></svg>,
  Quote: (p: P) => <svg {...base(p)} strokeWidth={2}><path d="M5 11h5v2c0 3-1.6 5-4.5 6M14 11h5v2c0 3-1.6 5-4.5 6" /></svg>,
  Redo: (p: P) => <svg {...base(p)}><path d="M15 8h4V4" /><path d="M19 8a8 8 0 1 0-2 10" /></svg>,
  Copy: (p: P) => <svg {...base(p)}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>,
  Find: (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4-4M8.5 11h5M11 8.5v5" /></svg>,
  List: (p: P) => <svg {...base(p)}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></svg>,
  Number: (p: P) => <svg {...base(p)}><path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4M4 11h2l-2 2.5h2M4 17h2l-1.5 1.5L6 20H4" /></svg>,
  Heading: (p: P) => <svg {...base(p)} strokeWidth={2}><path d="M6 5v14M18 5v14M6 12h12" /></svg>,
  Alert: (p: P) => <svg {...base(p)}><path d="M12 4l9.5 16.5h-19z" /><path d="M12 10v4.5M12 17.5v.3" /></svg>,
  Info: (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.3" /></svg>,
  Undo: (p: P) => <svg {...base(p)}><path d="M9 8H5V4" /><path d="M5 8a8 8 0 1 1 2 10" /></svg>,
  Stop: (p: P) => <svg {...base(p)}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>,
  Send: (p: P) => <svg {...base(p)}><path d="M4 12l16-8-5 16-3.5-6.5z" /><path d="M11.5 13.5L20 4" /></svg>,
  Eye: (p: P) => <svg {...base(p)}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>,
  Logout: (p: P) => <svg {...base(p)}><path d="M10 4H5v16h5M14 8l4 4-4 4M8 12h10" /></svg>,
  Globe: (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z" /></svg>,
  Table: (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M9 4v16M15 4v16" /></svg>,
  Book: (p: P) => <svg {...base(p)}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" /></svg>,
  Feather: (p: P) => <svg {...base(p)}><path d="M20 4c-6 0-11 4-12 10l-3 6M8 14h5c4 0 7-3 7-7V4" /><path d="M8 14l5-5" /></svg>,
  Menu: (p: P) => <svg {...base(p)}><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  Spinner: ({ size = 16, className = '' }: P) => (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  ),
};
