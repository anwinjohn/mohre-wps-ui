import backgroundImage from '../../assets/hero_db_bc.png';
import { services, trust } from '../../content/landing';
import MinistryLockup from './MinistryLockup';
import { ChromaticTextReveal } from './ChromaticTextReveal';

export default function InfoPanel() {
  return (
    <main
      className="info-side"
      style={{ backgroundImage: `url(${backgroundImage})` }}
    >
      {/* <MinistryLockup /> */}
      <div className="info-shade" />
      <div className="info-content">
        <div className="hero-copy">
          <p>Powered by Al Rostamani International Exchange LLC</p>
          <br></br>
          <h2>
            <ChromaticTextReveal
              prefix="Your Gateway to"
              words={['Payroll', 'MoHRE', 'WPS']}
              startOnView={false}
            />
            <br />
            Services
          </h2>
          <p className="hero-subtitle">
            A secure and integrated portal to manage your workforce, and access
            essential MoHRE services.
          </p>
          <div className="hero-rule" />
        </div>

        <section className="services-card" aria-label="Core services offered">
          <div className="services-heading">Core Services Offered</div>
          <div className="services-grid">
            {services.map(({ icon: Icon, title }, i) => (
              <div className="service" key={i}>
                <Icon aria-hidden="true" strokeWidth={1.8} />
                <span>{title}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="trust-row">
          {trust.map(({ icon: Icon, text }, i) => (
            <div key={i}>
              <Icon aria-hidden="true" />
              <span>{text}</span>
            </div>
          ))}
        </div>
      </div>

      <footer className="legal-footer">
        © Copyright 2026{' '}
        <a
          href="https://alrostamaniexchange.com/"
          target="_blank"
          rel="noreferrer"
        >
          Al Rostamani International Exchange LLC
        </a>{' '}
        <span className="footer-separator">|</span> Licensed by the Central Bank
        of the UAE.
        <div className="disclaimer">
          All third party product names, brands, logos, and trademarks are the
          intellectual property of their respective owners.
        </div>
      </footer>
    </main>
  );
}
