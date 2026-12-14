import brandLogo from '../../assets/brand-logo.svg';

export default function BrandMark({ className = 'brand-mark-logo"' }) {
  return (
    <svg
      className={`d-logo brand-mark-logo ${className}`.trim()}
      viewBox="0 0 76 76"
      fill="none"
      xmlns="http://w3.org"
      aria-hidden="true"
    >
      {/* Left sweeping ribbon */}
      <path
        className="d-logo__ribbon-left"
        d="M4 14h11c6 0 11 4 14 10l12 24c3 6 8 10 14 10H43c-6 0-11-4-14-10L17 24c-3-6-8-10-13-10Z"
        fill="#264B56"
      />
      {/* Middle sweeping ribbon */}
      <path
        className="d-logo__ribbon-mid"
        d="M27 14h11c6 0 11 4 14 10l12 24c3 6 8 10 14 10H66c-6 0-11-4-14-10L40 24c-3-6-8-10-13-10Z"
        fill="#18A7B5"
      />
      {/* Top-right rounded triangle accent */}
      <path
        className="d-logo__accent"
        d="M52 14h20L63 31c-1.5 2.5-4.5 2.5-6 0L52 14Z"
        fill="#00CCCC"
      />
    </svg>
  );
  // return <img src={brandLogo} alt="Logo" className="brand-mark-logo" />;
}
