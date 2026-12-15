import { useState } from 'react';
import './WelcomePage.css';

const steps = [
  {
    number: '01',
    icon: 'upload',
    title: 'Upload your sheet music',
    description: 'Bring in a photo, image, or PDF that contains musical notation.',
  },
  {
    number: '02',
    icon: 'edit',
    title: 'Recognize and edit',
    description: 'Turn the page into digital notation, then refine individual notes in the editor.',
  },
  {
    number: '03',
    icon: 'export',
    title: 'Export your score',
    description: 'Save your work and download your finished score in a supported format.',
  },
];

const features = [
  {
    icon: 'scan',
    title: 'Optical music recognition',
    description: 'Convert sheet music images and PDF files into digital notation.',
  },
  {
    icon: 'edit',
    title: 'Interactive music editor',
    description: 'Select, add, update, and remove notes and rests directly in your score.',
  },
  {
    icon: 'export',
    title: 'Multiple export formats',
    description: 'Download your score as MusicXML, MIDI, or PDF.',
  },
  {
    icon: 'library',
    title: 'Project management',
    description: 'Keep projects and their source files together in your account.',
  },
  {
    icon: 'guest',
    title: 'Guest access',
    description: 'Try recognition, editing, and exporting without creating an account.',
  },
];

function Icon({ name, className = '' }) {
  const paths = {
    upload: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 14v5h14v-5" /></>,
    edit: <><path d="m15 5 4 4" /><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z" /></>,
    export: <><path d="M12 15V3" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6h14v-6" /></>,
    scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3" /><path d="M16 4h3a1 1 0 0 1 1 1v3" /><path d="M20 16v3a1 1 0 0 1-1 1h-3" /><path d="M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M7 12h10" /><path d="M9 9v6m6-6v6" /></>,
    library: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 1 4 16.5Z" /><path d="M4 16.5A2.5 2.5 0 0 1 6.5 14H20" /><path d="M8 7h8m-8 3h6" /></>,
    guest: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /><path d="m17 5 2 2 3-3" /></>,
  };

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
    >
      {paths[name]}
    </svg>
  );
}

function Brand({ onClick }) {
  return (
    <a
      className="landing-brand"
      href="#top"
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
      aria-label="NoteFlow — home"
    >
      <span className="landing-brand-mark" aria-hidden="true">
        <svg viewBox="0 0 28 28" fill="none">
          <path d="M8 20V7l13-2v13" />
          <ellipse cx="5.5" cy="20" rx="3.5" ry="2.5" transform="rotate(-18 5.5 20)" />
          <ellipse cx="18.5" cy="18" rx="3.5" ry="2.5" transform="rotate(-18 18.5 18)" />
        </svg>
      </span>
      <span>NoteFlow</span>
    </a>
  );
}

function ScoreIllustration() {
  return (
    <div className="hero-art" aria-label="Illustration of sheet music becoming an editable digital score">
      <div className="hero-orbit hero-orbit-one" />
      <div className="hero-orbit hero-orbit-two" />
      <div className="score-paper">
        <div className="score-paper-top"><span>SONATA IN C</span><span>♪</span></div>
        <div className="score-staff">
          <span className="score-clef">𝄞</span>
          <div className="score-lines">
            {[0, 1, 2, 3, 4].map((line) => <i key={line} />)}
            <b className="note note-a">●</b><b className="note note-b">●</b>
            <b className="note note-c">●</b><b className="note note-d">●</b>
            <b className="note note-e">●</b><b className="note note-f">●</b>
            <b className="note note-g">●</b>
          </div>
        </div>
        <div className="score-staff score-staff-lower">
          <span className="score-clef">𝄢</span>
          <div className="score-lines">
            {[0, 1, 2, 3, 4].map((line) => <i key={line} />)}
            <b className="note note-a">●</b><b className="note note-c">●</b>
            <b className="note note-e">●</b><b className="note note-g">●</b>
          </div>
        </div>
        <div className="score-paper-caption">Allegro con brio</div>
      </div>
      <div className="convert-badge" aria-hidden="true"><span>✦</span></div>
      <div className="digital-card">
        <div className="digital-card-head"><span className="digital-dot" /> Editable score</div>
        <div className="digital-staff">
          {[0, 1, 2, 3, 4].map((line) => <i key={line} />)}
          <b className="digital-note digital-note-a" /><b className="digital-note digital-note-b" />
          <b className="digital-note digital-note-c" /><b className="digital-note digital-note-d" />
          <b className="digital-note digital-note-e" />
        </div>
        <div className="digital-controls"><span /><span /><span /><span /></div>
      </div>
      <span className="floating-note floating-note-one">♪</span>
      <span className="floating-note floating-note-two">♫</span>
    </div>
  );
}

export default function WelcomePage({ onNavigate, isAuthenticated }) {
  const [menuOpen, setMenuOpen] = useState(false);

  function navigate(route) {
    setMenuOpen(false);
    onNavigate(route);
  }

  return (
    <div className="landing-page" id="top" lang="en">
      <header className="landing-header">
        <div className="landing-header-inner">
          <Brand onClick={() => navigate('/')} />
          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
          <nav className={`landing-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
            <a href="#top" onClick={() => setMenuOpen(false)}>Home</a>
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#about" onClick={() => setMenuOpen(false)}>About</a>
            <div className="landing-nav-actions">
              {isAuthenticated ? (
                <button type="button" className="landing-button landing-button-quiet" onClick={() => navigate('/create')}>Open workspace</button>
              ) : (
                <>
                  <button type="button" className="landing-button landing-button-quiet" onClick={() => navigate('/login')}>Log in</button>
                  <button type="button" className="landing-button landing-button-primary landing-button-small" onClick={() => navigate('/register')}>Sign up</button>
                </>
              )}
            </div>
          </nav>
        </div>
      </header>

      <main>
      <section className="landing-hero">
        <div className="landing-container hero-layout">
          <div className="hero-copy">
            <div className="landing-eyebrow"><span /> SHEET MUSIC, REIMAGINED</div>
            <h1>Turn your sheet music into <em>editable digital scores.</em></h1>
            <p>NoteFlow helps musicians transform sheet music images and PDFs into digital notation. Recognize, edit, and export your scores — all in one place.</p>
            <div className="hero-actions">
              <button type="button" className="landing-button landing-button-primary" onClick={() => navigate('/create')}>
                Start recognizing <span aria-hidden="true">→</span>
              </button>
              <a className="landing-button landing-button-outline" href="#features">Explore NoteFlow <span aria-hidden="true">↓</span></a>
            </div>
            <div className="hero-trust"><span className="trust-check">✓</span> Try it free — no account needed</div>
          </div>
          <ScoreIllustration />
        </div>
      </section>

      <section className="landing-section how-section" aria-labelledby="how-heading">
        <div className="landing-container">
          <div className="section-heading">
            <span className="landing-kicker">A SIMPLE WORKFLOW</span>
            <h2 id="how-heading">From page to performance</h2>
            <p>Three simple steps take your music from paper to a score you can work with.</p>
          </div>
          <div className="steps-grid">
            {steps.map((step) => (
              <article className="step-card" key={step.number}>
                <div className="step-card-top"><span className="step-icon"><Icon name={step.icon} /></span><span className="step-number">{step.number}</span></div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-section features-section" id="features" aria-labelledby="features-heading">
        <div className="landing-container">
          <div className="section-heading">
            <span className="landing-kicker">MADE FOR YOUR MUSIC</span>
            <h2 id="features-heading">Everything your score needs</h2>
            <p>Tools that help you digitize, refine, and keep your sheet music moving.</p>
          </div>
          <div className="features-grid">
            {features.map((feature) => (
              <article className="feature-card" key={feature.title}>
                <span className="feature-icon"><Icon name={feature.icon} /></span>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-section about-section" id="about" aria-labelledby="about-heading">
        <div className="landing-container about-layout">
          <div className="about-mark" aria-hidden="true"><span>♪</span><i /><i /><i /><i /><i /></div>
          <div className="about-copy">
            <span className="landing-kicker">ABOUT NOTEFLOW</span>
            <h2 id="about-heading">Make more room for the music.</h2>
            <p>NoteFlow is designed to make working with sheet music easier and more accessible. Instead of manually recreating musical notation, transform existing sheet music into digital scores, make corrections, customize notes, and export your work.</p>
            <p>Whether you are a musician, student, or music enthusiast, NoteFlow helps simplify the process of digitizing and editing musical notation.</p>
            <button type="button" className="landing-text-link" onClick={() => navigate('/create')}>Discover your workspace <span aria-hidden="true">→</span></button>
          </div>
        </div>
      </section>

      <section className="landing-cta">
        <div className="landing-container cta-inner">
          <div><span className="landing-kicker">YOUR NEXT SCORE STARTS HERE</span><h2>Ready to digitize your sheet music?</h2><p>Start converting your sheet music into editable digital notation with NoteFlow.</p></div>
          <div className="cta-actions">
            <button type="button" className="landing-button landing-button-light" onClick={() => navigate('/create')}>Start for free <span aria-hidden="true">→</span></button>
            {!isAuthenticated && <button type="button" className="landing-button landing-button-cta-outline" onClick={() => navigate('/register')}>Create an account</button>}
          </div>
        </div>
      </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container footer-main">
          <div className="footer-brand">
            <Brand onClick={() => navigate('/')} />
            <p>From sheet music to a score that’s yours to shape.</p>
          </div>
          <div className="footer-links">
            <a href="#top">Home</a><a href="#features">Features</a><a href="#about">About</a>
            {isAuthenticated ? (
              <button type="button" onClick={() => navigate('/create')}>Open workspace</button>
            ) : (
              <><button type="button" onClick={() => navigate('/login')}>Log in</button><button type="button" onClick={() => navigate('/register')}>Sign up</button></>
            )}
          </div>
        </div>
        <div className="landing-container footer-bottom"><span>© {new Date().getFullYear()} NoteFlow. All rights reserved.</span><span>Made for music makers.</span></div>
      </footer>
    </div>
  );
}
