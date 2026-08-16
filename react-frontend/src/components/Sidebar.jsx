import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const navItems = {
  student: [
    { path: '/student', label: 'Dashboard', icon: '🏠' },
    { path: '/student/lessons', label: 'Lessons', icon: '📚' },
    { path: '/student/emulator', label: '8086 Emulator', icon: '🧠' },
    { path: '/student/quiz', label: 'Quiz', icon: '✅' },
  ],
  professor: [
    { path: '/professor', label: 'Dashboard', icon: '🏠' },
    { path: '/professor/lessons', label: 'Lessons', icon: '📚' },
    { path: '/professor/quizzes', label: 'Quiz', icon: '✅' },
    { path: '/professor/emulator', label: '8086 Emulator', icon: '🧠' },
  ],
  admin: [
    { path: '/admin', label: 'Dashboard', icon: '🏠' },
    { path: '/admin/users', label: 'Users', icon: '👥' },
    { path: '/admin/pending', label: 'Pending Teachers', icon: '⏳' },
    { path: '/admin/analytics', label: 'Analytics', icon: '📊' },
  ],
};

function ProfileDropdown({ profile, onClose, onLogout }) {
  const [themeOpen, setThemeOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  return createPortal(
    <div ref={ref} style={{
      position: 'fixed',
      bottom: '80px',
      left: '20px',
      width: '220px',
      background: '#1e293b',
      border: '1px solid #334155',
      borderRadius: '12px',
      padding: '8px',
      boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
      zIndex: 9999,
    }}>
      <div style={{ padding: '8px 12px 12px', borderBottom: '1px solid #334155', marginBottom: '4px' }}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: '#f1f5f9' }}>
          {profile?.firstname ? `${profile.firstname} ${profile.lastname || ''}` : 'User'}
        </div>
        <div style={{ fontSize: '11px', color: '#64748b' }}>{profile?.email || ''}</div>
      </div>
      <button onClick={() => setThemeOpen(!themeOpen)} style={{
        display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
        padding: '8px 12px', background: 'transparent', border: 'none',
        borderRadius: '8px', color: '#94a3b8', cursor: 'pointer', fontSize: '13px',
      }}>
        <span>🌙</span><span>Theme</span>
        <span style={{ marginLeft: 'auto', fontSize: '10px' }}>{themeOpen ? '▼' : '▶'}</span>
      </button>
      {themeOpen && (
        <div style={{ paddingLeft: '8px' }}>
          {['☀️ Light', '🌙 Dark'].map((item) => (
            <button key={item} style={{
              display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
              padding: '8px 12px', background: 'transparent', border: 'none',
              borderRadius: '8px', color: '#94a3b8', cursor: 'pointer', fontSize: '13px',
            }}>
              <span>{item.split(' ')[0]}</span><span>{item.split(' ')[1]}</span>
            </button>
          ))}
        </div>
      )}
      <button onClick={onLogout} style={{
        display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
        padding: '8px 12px', background: 'transparent', border: 'none',
        borderRadius: '8px', color: '#ef4444', cursor: 'pointer', fontSize: '13px',
      }}>
        <span>🚪</span><span>Logout</span>
      </button>
    </div>,
    document.body
  );
}

export default function Sidebar({ collapsed, onToggle }) {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const role = ((profile?.role) || '').trim().toLowerCase();
  const items = navItems[role] || navItems.student;
  const initials = profile?.firstname
    ? (profile.firstname[0] + (profile.lastname?.[0] || '')).toUpperCase()
    : 'US';

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    try { await logout(); navigate('/'); } catch (err) { console.error(err); }
  };

  const isActive = (path) => {
    if (path === location.pathname) return true;
    if (path !== '/' && location.pathname.startsWith(path) && path.split('/').length >= 2) return true;
    return false;
  };

  const w = collapsed ? '76px' : '280px';
  const pw = collapsed ? '0' : '10px';
  const cw = collapsed ? '44px' : '100%';
  const jc = collapsed ? 'center' : 'flex-start';
  const ai = collapsed ? 'center' : 'stretch';

  return (
    <>
      <aside style={{
        width: w,
        minWidth: w,
        transition: 'width 180ms ease',
        display: 'flex',
        flexDirection: 'column',
        alignItems: ai,
        padding: '18px 10px',
        background: '#1e293b',
        borderRight: '1px solid #334155',
        height: '100vh',
        position: 'sticky',
        top: 0,
        overflow: 'hidden',
        zIndex: 40,
        flexShrink: 0,
      }}>
        {/* Brand */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '10px',
          padding: '6px 6px 16px', minHeight: '56px', width: '100%',
          justifyContent: jc,
        }}>
          <div style={{
            width: '40px', minWidth: '40px', height: '40px',
            background: 'linear-gradient(120deg, #3b82f6, #8b5cf6)',
            borderRadius: '10px', display: 'flex', alignItems: 'center',
            justifyContent: 'center', fontSize: '14px', fontWeight: 700,
            color: 'white', flexShrink: 0,
          }}>
            AL
          </div>
          {!collapsed && (
            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <div style={{ color: '#f1f5f9', fontWeight: 700, fontSize: '14px' }}>Assembly Lab</div>
              <div style={{ color: '#64748b', fontSize: '11px' }}>
                {role === 'professor' ? 'Professor workspace' : 'Student workspace'}
              </div>
            </div>
          )}
        </div>

        {/* Toggle */}
        <button onClick={onToggle} style={{
          width: '34px', minWidth: '34px', height: '34px', padding: 0,
          margin: '0 0 8px', alignSelf: collapsed ? 'center' : 'flex-start',
          background: 'transparent', border: '1px solid #334155',
          borderRadius: '8px', color: '#94a3b8', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '14px', flexShrink: 0,
        }}>
          {collapsed ? '\u276F' : '\u276E'}
        </button>

        {/* Nav */}
        <nav style={{
          display: 'flex', flexDirection: 'column', width: '100%',
          gap: '2px', alignItems: ai,
        }}>
          {items.map((item) => (
            <button key={item.path} onClick={() => navigate(item.path)} style={{
              display: 'flex', alignItems: 'center', justifyContent: jc,
              gap: collapsed ? '0' : '12px', width: cw, height: '40px',
              padding: collapsed ? '0' : '0 12px',
              background: isActive(item.path) ? 'rgba(59, 130, 246, 0.12)' : 'transparent',
              border: 'none', borderRadius: '12px',
              color: isActive(item.path) ? '#3b82f6' : '#94a3b8',
              cursor: 'pointer', fontSize: '14px',
              fontWeight: isActive(item.path) ? 600 : 400, flexShrink: 0,
            }} title={collapsed ? item.label : ''}>
              <span style={{ fontSize: '18px', width: '20px', textAlign: 'center', flexShrink: 0 }}>
                {item.icon}
              </span>
              {!collapsed && <span style={{ whiteSpace: 'nowrap' }}>{item.label}</span>}
            </button>
          ))}
        </nav>

        <div style={{ flex: 1 }} />

        {/* Profile */}
        <div style={{ width: '100%', display: 'flex', justifyContent: jc }}>
          <button onClick={() => setProfileMenuOpen(!profileMenuOpen)} style={{
            display: 'flex', alignItems: 'center', justifyContent: jc,
            gap: '10px', width: cw, padding: collapsed ? '0' : '8px 10px',
            minHeight: '50px', background: 'transparent', border: 'none',
            borderRadius: '12px', color: '#f1f5f9', cursor: 'pointer', flexShrink: 0,
          }}>
            <div style={{
              width: '34px', minWidth: '34px', height: '34px', borderRadius: '50%',
              background: 'linear-gradient(135deg, #3b82f6, #1d4ed8)', color: 'white',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '13px', fontWeight: 700, flexShrink: 0,
            }}>
              {initials}
            </div>
            {!collapsed && (
              <div style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                <div style={{ fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {profile?.firstname ? `${profile.firstname} ${profile.lastname || ''}` : 'User'}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>
                  {role === 'professor' ? 'Professor' : role === 'admin' ? 'Admin' : 'Student'}
                </div>
              </div>
            )}
          </button>
        </div>
      </aside>

      {profileMenuOpen && (
        <ProfileDropdown profile={profile} onClose={() => setProfileMenuOpen(false)} onLogout={handleLogout} />
      )}
    </>
  );
}