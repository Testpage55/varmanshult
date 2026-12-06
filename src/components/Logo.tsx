import { useId } from 'react';

// Värmanshult Gårds logotyp: tacka, lamm, höna och olivkvistar
export default function Logo({ className = 'h-10 w-10' }: { className?: string }) {
  const uid = 'vh' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const ink = '#232322';
  return (
    <svg viewBox="0 0 200 200" className={className} xmlns="http://www.w3.org/2000/svg" aria-label="Värmanshult Gård">
      <defs>
        <path id={`${uid}-top`} d="M 32,100 A 68,68 0 1,1 168,100" />
        <path id={`${uid}-bottom`} d="M 45,126 A 66,66 0 0,0 155,126" />
      </defs>
      <circle cx="100" cy="100" r="95" fill="#FFFFFF" stroke={ink} strokeWidth="2.2" />
      <circle cx="100" cy="100" r="90" fill="none" stroke="#E6DFD3" strokeWidth="1" />
      <text fontFamily="'Playfair Display', Georgia, serif" fontSize="18.5" fontWeight="600" fill={ink} letterSpacing="2.2">
        <textPath href={`#${uid}-top`} startOffset="50%" textAnchor="middle">VÄRMANSHULT</textPath>
      </text>
      <text fontFamily="'Playfair Display', Georgia, serif" fontSize="15.5" fontWeight="600" fill={ink} letterSpacing="3">
        <textPath href={`#${uid}-bottom`} startOffset="50%" textAnchor="middle">GÅRD</textPath>
      </text>
      <g transform="translate(0, 4)">
        <rect x="82" y="114" width="4.5" height="24" rx="2" fill={ink} />
        <rect x="92" y="116" width="4.5" height="22" rx="2" fill={ink} />
        <rect x="112" y="116" width="4.5" height="22" rx="2" fill={ink} />
        <rect x="121" y="114" width="4.5" height="24" rx="2" fill={ink} />
        <path d="M74 96 C68 88, 74 75, 85 75 C90 67, 105 66, 113 73 C124 70, 136 78, 134 90 C140 97, 136 111, 126 114 C121 121, 108 122, 101 118 C92 122, 79 118, 76 110 C70 107, 70 100, 74 96 Z" fill="#D5D7DE" />
        <ellipse cx="122" cy="74" rx="8.5" ry="11" fill={ink} transform="rotate(8 122 74)" />
        <ellipse cx="111" cy="69" rx="5.5" ry="2.6" fill={ink} transform="rotate(-18 111 69)" />
        <ellipse cx="133" cy="70" rx="5.5" ry="2.6" fill={ink} transform="rotate(18 133 70)" />
      </g>
      <g transform="translate(0, 4)">
        <rect x="64" y="122" width="3.5" height="17" rx="1.5" fill={ink} />
        <rect x="71" y="123" width="3.5" height="16" rx="1.5" fill={ink} />
        <rect x="82" y="123" width="3.5" height="16" rx="1.5" fill={ink} />
        <rect x="88" y="122" width="3.5" height="17" rx="1.5" fill={ink} />
        <ellipse cx="77" cy="116" rx="14" ry="10.5" fill={ink} />
        <ellipse cx="64" cy="105" rx="6.5" ry="7.5" fill={ink} transform="rotate(-14 64 105)" />
        <ellipse cx="56" cy="103" rx="4.2" ry="2" fill={ink} transform="rotate(-15 56 103)" />
        <ellipse cx="71" cy="101" rx="4" ry="2" fill={ink} transform="rotate(20 71 101)" />
      </g>
      <g transform="translate(0, 4)">
        <line x1="131" y1="129" x2="130" y2="138" stroke="#B8895A" strokeWidth="2" strokeLinecap="round" />
        <line x1="137" y1="129" x2="138" y2="138" stroke="#B8895A" strokeWidth="2" strokeLinecap="round" />
        <path d="M122 117 C120 126, 128 132, 137 130 C145 128, 148 119, 144 111 C141 105, 137 104, 134 108 C130 112, 125 112, 122 117 Z" fill="#C9A077" />
        <path d="M122 118 L116 111 L120 122 Z" fill="#B8895A" />
        <circle cx="141" cy="106" r="4.5" fill="#C9A077" />
        <path d="M139 101 C139 98, 142 98, 143 100 C144 98, 146 100, 145 102 Z" fill="#B85442" />
        <polygon points="145,105 149,107 145,108" fill="#B27724" />
      </g>
      <g fill="#526E58" stroke="#3B5240" strokeWidth="0.8">
        <path d="M46 150 Q58 158 72 162" fill="none" stroke="#3B5240" strokeWidth="1.5" strokeLinecap="round" />
        <ellipse cx="52" cy="148" rx="5.5" ry="2.4" transform="rotate(-35 52 148)" />
        <ellipse cx="59" cy="153" rx="5.5" ry="2.4" transform="rotate(-25 59 153)" />
        <ellipse cx="66" cy="157" rx="5" ry="2.2" transform="rotate(-15 66 157)" />
        <ellipse cx="55" cy="158" rx="5" ry="2.2" transform="rotate(25 55 158)" />
        <ellipse cx="63" cy="162" rx="4.5" ry="2" transform="rotate(20 63 162)" />
        <path d="M154 150 Q142 158 128 162" fill="none" stroke="#3B5240" strokeWidth="1.5" strokeLinecap="round" />
        <ellipse cx="148" cy="148" rx="5.5" ry="2.4" transform="rotate(35 148 148)" />
        <ellipse cx="141" cy="153" rx="5.5" ry="2.4" transform="rotate(25 141 153)" />
        <ellipse cx="134" cy="157" rx="5" ry="2.2" transform="rotate(15 134 157)" />
        <ellipse cx="145" cy="158" rx="5" ry="2.2" transform="rotate(-25 145 158)" />
        <ellipse cx="137" cy="162" rx="4.5" ry="2" transform="rotate(-20 137 162)" />
      </g>
    </svg>
  );
}
