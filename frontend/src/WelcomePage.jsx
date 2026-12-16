import { useState } from 'react';
import './WelcomePage.css';

const steps = [
  {
    number: '01',
    icon: 'upload',
    title: 'Завантажте нотний запис',
    description: 'Додайте фотографію, зображення або PDF із нотним записом.',
  },
  {
    number: '02',
    icon: 'edit',
    title: 'Розпізнайте та редагуйте',
    description: 'Перетворіть сторінку на цифрові ноти, а потім уточніть окремі ноти в редакторі.',
  },
  {
    number: '03',
    icon: 'export',
    title: 'Експортуйте партитуру',
    description: 'Збережіть роботу та завантажте готову партитуру у підтримуваному форматі.',
  },
];

const features = [
  {
    icon: 'scan',
    title: 'Оптичне розпізнавання нот',
    description: 'Перетворюйте зображення нотних аркушів і PDF-файли на цифровий запис.',
  },
  {
    icon: 'edit',
    title: 'Інтерактивний редактор музики',
    description: 'Вибирайте, додавайте, змінюйте та видаляйте ноти й паузи безпосередньо в партитурі.',
  },
  {
    icon: 'export',
    title: 'Кілька форматів експорту',
    description: 'Завантажуйте партитуру у форматах MusicXML, MIDI або PDF.',
  },
  {
    icon: 'library',
    title: 'Збережені партитури',
    description: 'Зберігайте партитури в обліковому записі та повертайтесь до них пізніше.',
  },
];

function Icon({ name, className = '' }) {
  const paths = {
    upload: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 14v5h14v-5" /></>,
    edit: <><path d="m15 5 4 4" /><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z" /></>,
    export: <><path d="M12 15V3" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6h14v-6" /></>,
    scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3" /><path d="M16 4h3a1 1 0 0 1 1 1v3" /><path d="M20 16v3a1 1 0 0 1-1 1h-3" /><path d="M8 20H5a1 1 0 0 1-1-1v-3" /><path d="M7 12h10" /><path d="M9 9v6m6-6v6" /></>,
    library: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 1 4 16.5Z" /><path d="M4 16.5A2.5 2.5 0 0 1 6.5 14H20" /><path d="M8 7h8m-8 3h6" /></>,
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
      aria-label="NoteFlow — головна"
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
    <div className="hero-art" aria-label="Ілюстрація перетворення нотного аркуша на редаговану цифрову партитуру">
      <div className="hero-orbit hero-orbit-one" />
      <div className="hero-orbit hero-orbit-two" />
      <div className="score-paper">
        <div className="score-paper-top"><span>СОНАТА ДО МАЖОР</span><span>♪</span></div>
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
        <div className="score-paper-caption">Алегро кон бріо</div>
      </div>
      <div className="convert-badge" aria-hidden="true"><span>✦</span></div>
      <div className="digital-card">
        <div className="digital-card-head"><span className="digital-dot" /> Редагована партитура</div>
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
    <div className="landing-page" id="top" lang="uk">
      <header className="landing-header">
        <div className="landing-header-inner">
          <Brand onClick={() => navigate('/')} />
          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={menuOpen ? 'Закрити меню навігації' : 'Відкрити меню навігації'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
          <nav className={`landing-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Основна навігація">
            <a href="#top" onClick={() => setMenuOpen(false)}>Головна</a>
            <a href="#features" onClick={() => setMenuOpen(false)}>Можливості</a>
            <a href="#about" onClick={() => setMenuOpen(false)}>Про нас</a>
            <div className="landing-nav-actions">
              {isAuthenticated ? (
                <button type="button" className="landing-button landing-button-quiet" onClick={() => navigate('/create')}>Відкрити робочий простір</button>
              ) : (
                <>
                  <button type="button" className="landing-button landing-button-quiet" onClick={() => navigate('/login')}>Увійти</button>
                  <button type="button" className="landing-button landing-button-primary landing-button-small" onClick={() => navigate('/register')}>Зареєструватися</button>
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
            <div className="landing-eyebrow"><span /> НОТНИЙ ЗАПИС ПО-НОВОМУ</div>
            <h1>Перетворіть нотний запис на <em>редаговану цифрову партитуру.</em></h1>
            <p>NoteFlow допомагає музикантам перетворювати зображення нот і PDF-файли на цифровий запис. Розпізнавайте, редагуйте та експортуйте партитури — все в одному місці.</p>
            <div className="hero-actions">
              <button type="button" className="landing-button landing-button-primary" onClick={() => navigate('/create')}>
                Почати розпізнавання <span aria-hidden="true">→</span>
              </button>
              <a className="landing-button landing-button-outline" href="#features">Дізнатися про NoteFlow <span aria-hidden="true">↓</span></a>
            </div>
            <div className="hero-trust"><span className="trust-check">✓</span> Створіть обліковий запис для розпізнавання</div>
          </div>
          <ScoreIllustration />
        </div>
      </section>

      <section className="landing-section how-section" aria-labelledby="how-heading">
        <div className="landing-container">
          <div className="section-heading">
            <span className="landing-kicker">ПРОСТИЙ ПРОЦЕС</span>
            <h2 id="how-heading">Від аркуша до виступу</h2>
            <p>Три прості кроки перетворять музику на папері на партитуру, з якою можна працювати.</p>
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
            <span className="landing-kicker">СТВОРЕНО ДЛЯ ВАШОЇ МУЗИКИ</span>
            <h2 id="features-heading">Усе для вашої партитури</h2>
            <p>Інструменти для оцифрування, уточнення та збереження нотного запису.</p>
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
            <span className="landing-kicker">ПРО NOTEFLOW</span>
            <h2 id="about-heading">Більше простору для музики.</h2>
            <p>NoteFlow створено для простішої та доступнішої роботи з нотним записом. Замість ручного відтворення партитури перетворюйте наявний нотний запис на цифровий, вносите виправлення, налаштовуйте ноти та експортуйте результат.</p>
            <p>Незалежно від того, чи ви музикант, студент або просто любитель музики, NoteFlow спрощує оцифрування та редагування нотного запису.</p>
            <button type="button" className="landing-text-link" onClick={() => navigate('/create')}>Відкрити робочий простір <span aria-hidden="true">→</span></button>
          </div>
        </div>
      </section>

      <section className="landing-cta">
        <div className="landing-container cta-inner">
          <div><span className="landing-kicker">ВАША НАСТУПНА ПАРТИТУРА ПОЧИНАЄТЬСЯ ТУТ</span><h2>Готові оцифрувати нотний запис?</h2><p>Почніть перетворювати нотний запис на редаговану цифрову партитуру за допомогою NoteFlow.</p></div>
          <div className="cta-actions">
            <button type="button" className="landing-button landing-button-light" onClick={() => navigate('/create')}>Розпочати безкоштовно <span aria-hidden="true">→</span></button>
            {!isAuthenticated && <button type="button" className="landing-button landing-button-cta-outline" onClick={() => navigate('/register')}>Створити обліковий запис</button>}
          </div>
        </div>
      </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container footer-main">
          <div className="footer-brand">
            <Brand onClick={() => navigate('/')} />
            <p>Від нотного аркуша до партитури, яку ви можете допрацьовувати.</p>
          </div>
          <div className="footer-links">
            <a href="#top">Головна</a><a href="#features">Можливості</a><a href="#about">Про нас</a>
            {isAuthenticated ? (
              <button type="button" onClick={() => navigate('/create')}>Відкрити робочий простір</button>
            ) : (
              <><button type="button" onClick={() => navigate('/login')}>Увійти</button><button type="button" onClick={() => navigate('/register')}>Зареєструватися</button></>
            )}
          </div>
        </div>
        <div className="landing-container footer-bottom"><span>© {new Date().getFullYear()} NoteFlow. Усі права захищено.</span><span>Створено для тих, хто творить музику.</span></div>
      </footer>
    </div>
  );
}
