import { useState, useEffect } from 'react'
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  FaLinkedinIn,
  FaInstagram,
  FaFacebookF,
  FaXTwitter,
  FaYoutube,
  FaWhatsapp,
  FaEllipsisVertical,
  FaUser,
  FaUserPen,
  FaLock,
  FaPowerOff,
  FaChartPie,
  FaXmark
} from 'react-icons/fa6'
import { useLang } from '../i18n'
import { useAuth } from '../auth/AuthContext'
import { SOCIAL } from '../config'
import logoUrl from '../assets/avgh_logo.png'
import ChangePasswordModal from './ChangePasswordModal'

const socialIcons = [
  { name: 'linkedin', Icon: FaLinkedinIn },
  { name: 'instagram', Icon: FaInstagram },
  { name: 'facebook', Icon: FaFacebookF },
  { name: 'x', Icon: FaXTwitter },
  { name: 'youtube', Icon: FaYoutube },
  { name: 'whatsapp', Icon: FaWhatsapp }
]

function languageLabel(lang) {
  return lang === 'es' ? 'ES' : 'EN'
}

export default function Header() {
  const { lang, setLang, t } = useLang()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = location.hash.includes('/admin') || location.pathname.includes('/admin')
  const [menuOpen, setMenuOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false)

  useEffect(() => {
    const open = () => setPasswordModalOpen(true)
    window.addEventListener('avgh:open-password-modal', open)
    return () => window.removeEventListener('avgh:open-password-modal', open)
  }, [])

  useEffect(() => {
    setMobileMenuOpen(false)
    setMenuOpen(false)
  }, [location.pathname, location.hash])

  const handleLogout = async () => {
    await logout()
    navigate('/')
  }

  const goToProfile = (action) => {
    setMenuOpen(false)
    setMobileMenuOpen(false)
    navigate('/perfil')
    window.setTimeout(() => {
      if (action === 'edit') window.dispatchEvent(new Event('avgh:profile-edit'))
      if (action === 'password') {
        document.getElementById('profile-password')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 150)
  }

  return (
    <header className="header">
      <div className="header-top">
        <Link to="/" className="header-logo" aria-label="AVGH">
          <img src={logoUrl} alt="AVGH" />
        </Link>

        <div className="header-actions">
          <button
            className="lang-toggle"
            onClick={() => setLang(lang === 'es' ? 'en' : 'es')}
            aria-label="Cambiar idioma"
          >
            {languageLabel(lang)}
          </button>
          <div className="social-icons">
            {socialIcons.map(({ name, Icon }) => {
              const url = SOCIAL[name]
              const isWa = name === 'whatsapp'
              return (
                <a
                  key={name}
                  href={url || undefined}
                  target={url ? (isWa ? undefined : '_blank') : undefined}
                  rel="noopener noreferrer"
                  className={`social-icon social-${name}${url ? '' : ' is-disabled'}`}
                  aria-label={name}
                  title={name}
                  onClick={!url ? (e) => e.preventDefault() : undefined}
                >
                  <Icon />
                </a>
              )
            })}
          </div>
        </div>
      </div>

      <nav className="header-nav">
        {user && (
          <div className="header-user-menu-wrap">
            <button
              className="nav-admin-menu"
              onClick={() => {
                if (window.matchMedia('(max-width: 900px)').matches) {
                  setMenuOpen(false)
                  setMobileMenuOpen(true)
                } else {
                  setMenuOpen((v) => !v)
                }
              }}
              aria-label="Menú de usuario"
              title="Menú de usuario"
            >
              <FaEllipsisVertical />
            </button>
            {menuOpen && (
              <div className="header-user-menu" role="menu">
                <button onClick={() => goToProfile('edit')}>
                  <FaUserPen /> Editar datos
                </button>
                <button onClick={() => { setMenuOpen(false); setPasswordModalOpen(true) }}>
                  <FaLock /> Cambiar contraseña
                </button>
                {isAdmin && (
                  <button onClick={() => { setMenuOpen(false); window.dispatchEvent(new Event('avgh:open-admin-menu')) }}>
                    <FaChartPie /> Secciones del panel
                  </button>
                )}
                <button className="is-danger" onClick={() => { setMenuOpen(false); handleLogout() }}>
                  <FaPowerOff /> Cerrar sesión
                </button>
              </div>
            )}
          </div>
        )}
        <NavLink to="/" end>
          {t('nav.home')}
        </NavLink>
        <NavLink to="/catalog/event">{t('nav.events')}</NavLink>
        <NavLink to="/catalog/course">{t('nav.courses')}</NavLink>
        <NavLink to="/catalog/workshop">{t('nav.workshops')}</NavLink>
        <NavLink to="/catalog/asamblea">{t('nav.asamblea')}</NavLink>
        {user ? (
          <>
            <NavLink to="/perfil" className="nav-profile-link">
              <FaUser className="nav-profile-icon" />
              <span>{t('nav.profile')}</span>
            </NavLink>
          </>
        ) : (
          <NavLink to="/" end className="nav-signin">
            {t('nav.signIn')}
          </NavLink>
        )}
      </nav>

      {mobileMenuOpen && (
        <div className="admin-sidebar-overlay" onClick={() => setMobileMenuOpen(false)}>
          <aside className="admin-sidebar admin-sidebar-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="admin-sidebar-drawer-head">
              <strong>Menú</strong>
              <button className="btn-icon" onClick={() => setMobileMenuOpen(false)} aria-label="Cerrar menú">
                <FaXmark />
              </button>
            </div>
            <button className="admin-side-action" onClick={() => goToProfile('edit')}>
              <FaUserPen /> Editar datos
            </button>
            <button className="admin-side-action" onClick={() => { setMobileMenuOpen(false); setPasswordModalOpen(true) }}>
              <FaLock /> Cambiar contraseña
            </button>
            {isAdmin && (
              <button className="admin-side-action" onClick={() => { setMobileMenuOpen(false); window.dispatchEvent(new Event('avgh:open-admin-menu')) }}>
                <FaChartPie /> Secciones del panel
              </button>
            )}
            <button className="admin-side-logout" onClick={() => { setMobileMenuOpen(false); handleLogout() }}>
              <FaPowerOff /> Cerrar sesión
            </button>
          </aside>
        </div>
      )}

      {passwordModalOpen && (
        <ChangePasswordModal onClose={() => setPasswordModalOpen(false)} />
      )}
    </header>
  )
}