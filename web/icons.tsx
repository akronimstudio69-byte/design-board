import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const base = (size = 16) => ({
  width: size,
  height: size,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  style: { flexShrink: 0, display: 'block' },
});

export const IconCursor: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...base(size)}>
    <path d="M3.2 2.4L12.6 6.7L8.3 8.2L6.8 12.5L3.2 2.4Z" />
    <path d="M8.5 8.4L12.3 12.2" />
  </svg>
);

export const IconHand: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...base(size)}>
    <path d="M6.2 7.5V3.4a1 1 0 0 1 2 0v3.6" />
    <path d="M8.2 6.8V2.8a1 1 0 0 1 2 0v4.2" />
    <path d="M10.2 7.2V4a1 1 0 0 1 2 0v5.3a4.4 4.4 0 0 1-4.4 4.4H7.1a4.3 4.3 0 0 1-3.4-1.7L2.2 9.8a1.1 1.1 0 0 1 1.6-1.4l1.4 1.2V4.6a1 1 0 0 1 2 0" />
  </svg>
);

export const IconText: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...base(size)}>
    <path d="M3.2 3.5h9.6" />
    <path d="M3.2 3.5v1.8" />
    <path d="M12.8 3.5v1.8" />
    <path d="M8 3.5v9" />
    <path d="M5.8 12.5h4.4" />
  </svg>
);

export const IconNote: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...base(size)}>
    <path d="M3.2 2.8h9.6a.8.8 0 0 1 .8.8v6.2L9.8 13.6H3.2a.8.8 0 0 1-.8-.8V3.6a.8.8 0 0 1 .8-.8Z" />
    <path d="M9.6 13.5V9.8a.6.6 0 0 1 .6-.6h3.3" />
  </svg>
);

export const IconComment: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...base(size)}>
    <path d="M3 3.2h10a1.2 1.2 0 0 1 1.2 1.2v6a1.2 1.2 0 0 1-1.2 1.2H6.4L3.2 13.8v-2.2H3a1.2 1.2 0 0 1-1.2-1.2v-6A1.2 1.2 0 0 1 3 3.2Z" />
  </svg>
);

export const IconSendUp: React.FC<IconProps> = ({ size = 15 }) => (
  <svg {...base(size)} strokeWidth={1.8}>
    <path d="M8 12.5V3.5" />
    <path d="M4.3 7.2L8 3.5l3.7 3.7" />
  </svg>
);

export const IconSparkChat: React.FC<IconProps> = ({ size = 15 }) => (
  <svg {...base(size)}>
    <path d="M8 2.3l1.3 3.4 3.4 1.3-3.4 1.3L8 11.7 6.7 8.3 3.3 7l3.4-1.3L8 2.3Z" />
    <path d="M12.6 10.8l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5.5-1.3Z" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <polygon points="4.5,2.8 12.8,8 4.5,13.2" />
  </svg>
);

export const IconExternal: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M5.2 3.8h7v7" />
    <path d="M12.2 3.8L3.8 12.2" />
  </svg>
);

export const IconPhoneExternal: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <rect x="3" y="1.8" width="6.8" height="12.4" rx="1.5" />
    <path d="M5.6 11.8h1.6" />
    <path d="M10.8 2.5h3v3" />
    <path d="M13.8 2.5l-3.4 3.4" />
  </svg>
);

export const IconMore: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <circle cx="3.5" cy="8" r="1" fill="currentColor" stroke="none" />
    <circle cx="8" cy="8" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="8" r="1" fill="currentColor" stroke="none" />
  </svg>
);

export const IconSliders: React.FC<IconProps> = ({ size = 15 }) => (
  <svg {...base(size)}>
    <path d="M2.5 4.5h11" />
    <circle cx="6" cy="4.5" r="1.6" fill="#1c1c1f" />
    <path d="M2.5 8h11" />
    <circle cx="10.5" cy="8" r="1.6" fill="#1c1c1f" />
    <path d="M2.5 11.5h11" />
    <circle cx="5" cy="11.5" r="1.6" fill="#1c1c1f" />
  </svg>
);

export const IconGrid: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <rect x="2.3" y="2.3" width="4.6" height="4.6" rx="1" />
    <rect x="9.1" y="2.3" width="4.6" height="4.6" rx="1" />
    <rect x="2.3" y="9.1" width="4.6" height="4.6" rx="1" />
    <rect x="9.1" y="9.1" width="4.6" height="4.6" rx="1" />
  </svg>
);

export const IconSingleFrame: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <rect x="2.6" y="3" width="10.8" height="10" rx="1.6" />
  </svg>
);

export const IconFolder: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M2.2 4.2a1.2 1.2 0 0 1 1.2-1.2h3l1.4 1.6h4.8a1.2 1.2 0 0 1 1.2 1.2v6a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V4.2Z" />
  </svg>
);

export const IconFlask: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M6 2.5h4" />
    <path d="M6.8 2.5v3.4L3.4 12a1.2 1.2 0 0 0 1.1 1.8h7a1.2 1.2 0 0 0 1.1-1.8L9.2 5.9V2.5" />
    <path d="M4.7 10.2h6.6" />
  </svg>
);

export const IconArchive: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <rect x="2" y="2.8" width="12" height="2.8" rx="0.8" />
    <path d="M3.2 5.6v6.8a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.6" />
    <path d="M6.4 8.5h3.2" />
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ size = 13 }) => (
  <svg {...base(size)}>
    <path d="M4 4l8 8" />
    <path d="M12 4l-8 8" />
  </svg>
);

export const IconChevronDown: React.FC<IconProps> = ({ size = 12 }) => (
  <svg {...base(size)}>
    <path d="M4.2 6.2L8 10l3.8-3.8" />
  </svg>
);

export const IconDownload: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M8 2.6v7.2" />
    <path d="M5.2 7.2L8 10l2.8-2.8" />
    <path d="M2.8 11.2v1.4a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-1.4" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M8 3.2v9.6" />
    <path d="M3.2 8h9.6" />
  </svg>
);

export const IconLayers: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <polygon points="8,2.2 13.8,5.4 8,8.6 2.2,5.4" />
    <path d="M2.2 8.4L8 11.6l5.8-3.2" />
    <path d="M2.2 11.2L8 14.2l5.8-3" />
  </svg>
);

export const IconCopy: React.FC<IconProps> = ({ size = 15 }) => (
  <svg {...base(size)}>
    <rect x="5.4" y="5.4" width="8" height="8" rx="1.4" />
    <path d="M10.6 5.4V3.6a1 1 0 0 0-1-1H3.6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1.8" />
  </svg>
);

export const IconGuides: React.FC<IconProps> = ({ size = 14 }) => (
  <svg {...base(size)}>
    <path d="M5.5 2.2v11.6" />
    <path d="M10.5 2.2v11.6" />
    <path d="M2.2 5.5h11.6" />
    <path d="M2.2 10.5h11.6" />
  </svg>
);
