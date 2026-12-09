import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  Camera,
  Check,
  ChevronDown,
  CircleCheck,
  Clock3,
  Info,
  LockKeyhole,
  Menu,
  PackageCheck,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { Pagination } from '../components/ui.jsx';
import { get } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import '../styles/home.css';

const PAGE_SIZE = 9;
const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '');

function CampusLogo() {
  return (
    <span className="home-logo" aria-hidden="true">
      <img src="/campus-equipment-logo.png" alt="" />
    </span>
  );
}

function publicImageUrl(path) {
  return path ? `${API_ORIGIN}${path}` : null;
}

function redirectUrl(page, path) {
  return `${page}?redirect=${encodeURIComponent(path)}`;
}

function EquipmentModal({ equipment, user, onClose, onRequest }) {
  const [showSignIn, setShowSignIn] = useState(false);
  const returnPath = `/catalog?equipment=${equipment.id}&request=1`;
  const image = publicImageUrl(equipment.image_url);
  const isAvailable = equipment.available_quantity > 0;
  const isPending = user?.account_status === 'pending';
  const canRequest = user?.role === 'student' || user?.role === 'staff';

  return (
    <Modal
      title={showSignIn ? 'Sign in to request' : equipment.name}
      subtitle={showSignIn ? undefined : equipment.code}
      onClose={onClose}
      size="wide"
      variant="centered"
    >
      {showSignIn ? (
        <div className="home-request-prompt">
          <div className="home-request-icon">
            <ShieldCheck size={24} />
          </div>
          <h4>Campus authentication required</h4>
          <p>Sign in or create an account to add this equipment to your borrowing request.</p>
          <div className="home-request-actions">
            <Link className="home-button home-button-orange" to={redirectUrl('/login', returnPath)}>
              Sign in <ArrowRight size={16} />
            </Link>
            <Link className="home-button home-button-outline-dark" to={redirectUrl('/register', returnPath)}>
              Create an account
            </Link>
          </div>
          <button type="button" className="home-inline-link" onClick={() => setShowSignIn(false)}>
            ← Back to item details
          </button>
          <p className="home-return-note">After signing in, you’ll return directly to this item.</p>
        </div>
      ) : (
        <div className="home-equipment-detail">
          <div className="home-detail-image">
            {image ? (
              <img src={image} alt={equipment.name} />
            ) : (
              <div className="home-detail-placeholder">
                <PackageCheck size={44} aria-hidden="true" />
                <span>No preview photo</span>
              </div>
            )}
          </div>
          <div className="home-detail-copy">
            <div className="home-detail-meta">
              <span className="home-detail-category">{equipment.category_name}</span>
              {equipment.code && <span className="home-code-badge">{equipment.code}</span>}
            </div>
            <h3>{equipment.name}</h3>
            <p className={`home-availability${!isAvailable ? ' unavailable' : ''}`}>
              <span className="home-status-dot" aria-hidden="true" />
              {isAvailable ? `${equipment.available_quantity} unit${equipment.available_quantity === 1 ? '' : 's'} available` : 'All borrowed'}
            </p>
            {equipment.description && <p className="home-detail-description">{equipment.description}</p>}
            <div className="home-detail-footer">
              <button
                type="button"
                className="home-button home-button-orange"
                disabled={!isAvailable || isPending}
                onClick={() => {
                  if (isPending) return;
                  if (canRequest) onRequest(equipment);
                  else setShowSignIn(true);
                }}
              >
                {isPending ? <><LockKeyhole size={16} /> Request after approval</> : <>Request this item <ArrowRight size={17} /></>}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [availability, setAvailability] = useState('');
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [dataRevision, setDataRevision] = useState(0);
  const [selected, setSelected] = useState(null);

  const closeMenu = () => setMenuOpen(false);

  useEffect(() => {
    const refresh = () => setDataRevision((revision) => revision + 1);
    window.addEventListener('data:refresh', refresh);
    return () => window.removeEventListener('data:refresh', refresh);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    get('/public/catalog', {
      q: debouncedSearch,
      category_id: categoryId,
      availability,
      sort,
      page,
      limit: PAGE_SIZE,
    })
      .then((result) => {
        if (!active) return;
        setItems(result.data);
        setCategories(result.categories);
        setTotal(result.total);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedSearch, categoryId, availability, sort, page, retry, dataRevision]);

  const filtersChanged = (setter) => (value) => {
    setPage(1);
    setter(value);
  };

  const hasFilters = Boolean(search.trim() || categoryId || availability || sort !== 'name');

  const clearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setCategoryId('');
    setAvailability('');
    setSort('name');
    setPage(1);
  };

  const requestEquipment = (equipment) => {
    navigate(`/catalog?equipment=${equipment.id}&request=1`);
  };

  const openRequest = (equipment) => {
    if (user?.account_status === 'pending') return;
    if ((user?.role === 'student' || user?.role === 'staff') && equipment.available_quantity > 0) {
      requestEquipment(equipment);
      return;
    }
    setSelected(equipment);
  };

  const dismissEquipment = () => setSelected(null);

  return (
    <div className="home-page" id="home">
      <header className="home-header">
        <div className="home-header-inner">
          <a href="#home" className="home-brand" onClick={closeMenu}>
            <CampusLogo />
            <span>
              <strong>Campus Equipment</strong>
              <small>Borrowing and Inventory System</small>
            </span>
          </a>

          <button
            type="button"
            className="home-menu-toggle"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls="home-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>

          <nav
            id="home-navigation"
            className={`home-nav${menuOpen ? ' is-open' : ''}`}
            aria-label="Main navigation"
          >
            <a href="#equipment-catalog" onClick={closeMenu}>Catalog</a>
            <a href="#how-it-works" onClick={closeMenu}>How it works</a>
            <a href="#features" onClick={closeMenu}>Features</a>
            <a href="#contact" onClick={closeMenu}>Contact</a>
            {user ? (
              <Link to="/catalog" className="home-sign-in" onClick={closeMenu}>
                Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="home-sign-in" onClick={closeMenu}>
                  Sign in
                </Link>
                <Link to="/register" className="home-register" onClick={closeMenu}>
                  Register
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="home-hero">
          <div className="home-hero-bg-grid" aria-hidden="true" />
          <div className="home-container home-hero-grid">
            <div className="home-hero-copy">
              <div className="home-eyebrow-pill">
                <span className="home-eyebrow-dot" aria-hidden="true" />
                <span>Campus equipment, made easy to borrow</span>
              </div>
              <h1>
                Borrow what you need.{' '}
                <span className="home-text-accent">Return it on time.</span>{' '}
                All in one place.
              </h1>
              <p className="home-hero-intro">
                Check real-time availability, submit a request in minutes, and track every item from pickup to condition verification.
              </p>
              <div className="home-hero-actions">
                <a href="#equipment-catalog" className="home-button home-button-orange">
                  Browse equipment <ArrowRight size={17} />
                </a>
                <a href="#how-it-works" className="home-button home-button-outline-dark">
                  How it works
                </a>
              </div>

              <div className="home-hero-trust">
                <div>
                  <strong>{total > 0 ? `${total}+` : '0'}</strong>
                  <span>Tracked campus items</span>
                </div>
                <span className="home-trust-divider" aria-hidden="true" />
                <div>
                  <strong>4-Step</strong>
                  <span>Digital approval &amp; release</span>
                </div>
                <span className="home-trust-divider" aria-hidden="true" />
                <div>
                  <strong>Photo</strong>
                  <span>Condition logs at pickup</span>
                </div>
              </div>
            </div>

          </div>
        </section>

        {/* Equipment Catalog Section */}
        <section className="home-catalog-section" id="equipment-catalog">
          <div className="home-container">
            <div className="home-section-heading centered">
              <span className="home-eyebrow">Equipment catalog</span>
              <h2>Find what you need</h2>
              <p>Browse active campus equipment and check real-time availability before submitting a request.</p>
            </div>

            <div className="home-catalog-card">
              <div className="home-catalog-controls">
                <label className="home-search">
                  <span className="sr-only">Search equipment by name, code, brand, or model</span>
                  <Search size={18} aria-hidden="true" />
                  <input
                    value={search}
                    onChange={(event) => filtersChanged(setSearch)(event.target.value)}
                    placeholder="Search by name, code, brand, or model..."
                  />
                  {search && (
                    <button
                      type="button"
                      className="home-search-clear"
                      aria-label="Clear search"
                      onClick={() => filtersChanged(setSearch)('')}
                    >
                      <X size={15} />
                    </button>
                  )}
                </label>

                <label className="home-select-wrap">
                  <span className="sr-only">Filter by category</span>
                  <select
                    value={categoryId}
                    onChange={(event) => filtersChanged(setCategoryId)(event.target.value)}
                  >
                    <option value="">All categories</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </label>

                <label className="home-select-wrap">
                  <span className="sr-only">Filter by availability</span>
                  <select
                    value={availability}
                    onChange={(event) => filtersChanged(setAvailability)(event.target.value)}
                  >
                    <option value="">All statuses</option>
                    <option value="available">Available now</option>
                    <option value="unavailable">Currently unavailable</option>
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </label>

                <label className="home-select-wrap">
                  <span className="sr-only">Sort equipment</span>
                  <select
                    value={sort}
                    onChange={(event) => filtersChanged(setSort)(event.target.value)}
                  >
                    <option value="name">Sort: Name A–Z</option>
                    <option value="availability">Sort: Most available</option>
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </label>
              </div>

              <div className="home-result-bar" aria-live="polite">
                <span>
                  Showing <strong>{items.length}</strong> of <strong>{total}</strong>{' '}
                  {total === 1 ? 'item' : 'items'}
                </span>
                {hasFilters && (
                  <button type="button" className="home-inline-link" onClick={clearFilters}>
                    Reset all filters
                  </button>
                )}
              </div>

              {error ? (
                <div className="home-catalog-message" role="alert">
                  <div className="home-message-icon is-error">
                    <PackageCheck size={28} />
                  </div>
                  <h3>Couldn’t load equipment</h3>
                  <p>{error}</p>
                  <button
                    type="button"
                    className="home-button home-button-orange"
                    onClick={() => setRetry((value) => value + 1)}
                  >
                    Try again
                  </button>
                </div>
              ) : loading && page === 1 && !items.length ? (
                <div className="home-equipment-grid" role="status" aria-label="Loading equipment">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="home-equipment-skeleton">
                      <div className="skeleton-img" />
                      <div className="skeleton-body">
                        <div className="skeleton-line short" />
                        <div className="skeleton-line" />
                        <div className="skeleton-line medium" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : !items.length ? (
                <div className="home-catalog-message">
                  <div className="home-message-icon">
                    <PackageCheck size={28} />
                  </div>
                  {total === 0 && !hasFilters ? (
                    <>
                      <h3>No equipment is currently listed</h3>
                      <p>Campus inventory will appear here once equipment has been added.</p>
                    </>
                  ) : (
                    <>
                      <h3>No equipment matches your search</h3>
                      <p>Try adjusting your search terms or clearing active category filters.</p>
                      <button type="button" className="home-button home-button-outline-dark" onClick={clearFilters}>
                        Clear filters
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <div className={`home-equipment-grid${loading ? ' is-loading' : ''}`}>
                    {items.map((equipment) => {
                      const isAvailable = equipment.available_quantity > 0;
                      return (
                        <article
                          key={equipment.id}
                          className="home-equipment-card"
                        >
                          <span className="home-equipment-image">
                            {equipment.code && (
                              <span className="home-card-code">{equipment.code}</span>
                            )}
                            <span className={`home-availability${!isAvailable ? ' unavailable' : ''}`}>
                              <span className="home-status-dot" aria-hidden="true" />
                              {isAvailable ? `${equipment.available_quantity} available` : 'Unavailable'}
                            </span>
                            {equipment.image_url ? (
                              <img src={publicImageUrl(equipment.image_url)} alt="" loading="lazy" />
                            ) : (
                              <PackageCheck size={34} aria-hidden="true" />
                            )}
                          </span>

                          <span className="home-equipment-copy">
                            <span className="home-equipment-category">
                              {equipment.category_name}{equipment.brand ? ` · ${equipment.brand}` : ''}
                            </span>
                            <strong>{equipment.name}</strong>
                            {equipment.description && <span className="home-equipment-description">{equipment.description}</span>}
                            <span className="home-equipment-actions">
                              <button type="button" className="home-equipment-info" aria-label={`View details for ${equipment.name}`}
                                onClick={() => setSelected(equipment)}>
                                <Info size={17} />
                              </button>
                              <button type="button" className={`home-equipment-request${user?.account_status === 'pending' ? ' pending' : ''}`}
                                disabled={!isAvailable || user?.account_status === 'pending'}
                                onClick={() => openRequest(equipment)}>
                                {user?.account_status === 'pending'
                                  ? <><LockKeyhole size={15} /> Request after approval</>
                                  : <><CircleCheck size={15} /> Request item</>}
                              </button>
                            </span>
                          </span>
                        </article>
                      );
                    })}
                  </div>

                  <Pagination
                    page={page}
                    totalPages={Math.ceil(total / PAGE_SIZE)}
                    total={total}
                    limit={PAGE_SIZE}
                    onPage={setPage}
                  />
                </>
              )}
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section className="home-how-section" id="how-it-works">
          <div className="home-container">
            <div className="home-section-heading centered">
              <span className="home-eyebrow">Simple and clear</span>
              <h2>How it works</h2>
              <p>From online reservation to verified return in four transparent steps.</p>
            </div>
            <ol className="home-steps">
              <li>
                <span className="home-step-num">01</span>
                <h3>Request</h3>
                <p>Choose equipment, select your dates, and tell us what you need it for.</p>
              </li>
              <li>
                <span className="home-step-num">02</span>
                <h3>Approval</h3>
                <p>An administrator reviews your request and confirms item availability.</p>
              </li>
              <li>
                <span className="home-step-num">03</span>
                <h3>Pickup</h3>
                <p>Collect approved items at the office and document their condition at release.</p>
              </li>
              <li>
                <span className="home-step-num">04</span>
                <h3>Return</h3>
                <p>Return equipment by the due date for a quick final condition check.</p>
              </li>
            </ol>
          </div>
        </section>

        {/* Features Section */}
        <section className="home-features-section" id="features">
          <div className="home-container">
            <div className="home-section-heading centered">
              <span className="home-eyebrow">Built around your workflow</span>
              <h2>Everything in one place</h2>
            </div>
            <div className="home-feature-grid">
              <article>
                <span className="home-feature-icon">
                  <Check size={20} />
                </span>
                <h3>Real-time availability</h3>
                <p>See live available stock counts before sending a request so you never wait on unavailable gear.</p>
              </article>
              <article>
                <span className="home-feature-icon">
                  <Camera size={20} />
                </span>
                <h3>Condition photos</h3>
                <p>Record timestamped equipment photos during release and return to protect borrowers and staff.</p>
              </article>
              <article>
                <span className="home-feature-icon">
                  <Clock3 size={20} />
                </span>
                <h3>Due date reminders</h3>
                <p>Stay informed with clear due dates and automated alerts for upcoming or overdue returns.</p>
              </article>
              <article>
                <span className="home-feature-icon">
                  <BookOpenCheck size={20} />
                </span>
                <h3>Borrowing records</h3>
                <p>Keep complete request history, approvals, and equipment activity organized and easy to audit.</p>
              </article>
            </div>
          </div>
        </section>

        {/* Dark Charcoal + Orange CTA Banner */}
        <section className="home-signin-band">
          <div className="home-container home-signin-inner">
            <div className="home-signin-copy">
              <span className="home-eyebrow-light">Ready to get started?</span>
              <h2>Need equipment for class or an event?</h2>
              <p>Sign in with your campus account, or register in just a few steps.</p>
            </div>
            <div className="home-signin-actions">
              <Link to="/login" className="home-button home-button-orange">
                Sign in <ArrowRight size={17} />
              </Link>
              <Link to="/register" className="home-button home-button-outline-light">
                Register
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="home-footer" id="contact">
        <div className="home-container home-footer-inner">
          <Link to="/" className="home-footer-brand">
            <CampusLogo />
            <span>
              <strong>Campus Equipment</strong>
              <small>Campus Equipment Borrowing and Inventory System</small>
            </span>
          </Link>
          <p className="home-footer-meta">[OFFICE EMAIL] · [OFFICE LOCATION]</p>
        </div>
      </footer>

      {selected && (
        <EquipmentModal
          equipment={selected}
          user={user}
          onClose={dismissEquipment}
          onRequest={requestEquipment}
        />
      )}
    </div>
  );
}