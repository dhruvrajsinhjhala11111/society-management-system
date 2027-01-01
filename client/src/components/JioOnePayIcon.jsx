const JioOnePayIcon = ({ size = 18, color = '#0a2885', bg = '#ffffff', style = {} }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ display: 'inline-block', flexShrink: 0, ...style }}
    aria-hidden="true"
  >
    <circle cx="16" cy="16" r="15" fill={bg} stroke={color} strokeWidth="2" />
    <text
      x="16"
      y="20.5"
      textAnchor="middle"
      fill={color}
      fontSize="11.5"
      fontWeight="900"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.5"
    >
      Jio
    </text>
  </svg>
);

export default JioOnePayIcon;
