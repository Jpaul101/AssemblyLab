import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

export default function PendingApproval() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/');
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
      fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
      color: '#f1f5f9',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '2rem',
    }}>
      <div style={{ textAlign: 'center', maxWidth: '480px' }}>
        <div style={{
          display: 'inline-block',
          background: 'linear-gradient(120deg, #3b82f6, #8b5cf6)',
          padding: '0.5rem 1.5rem',
          borderRadius: '9999px',
          fontSize: '0.875rem',
          fontWeight: 600,
          letterSpacing: '0.1em',
          marginBottom: '1.5rem',
        }}>
          ASSEMBLY LAB
        </div>
        
        <div style={{
          fontSize: '4rem',
          marginBottom: '1rem',
        }}>
          ⏳
        </div>

        <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '0.75rem' }}>
          Pending Approval
        </h1>
        
        <p style={{ color: '#94a3b8', fontSize: '1rem', lineHeight: 1.6, marginBottom: '0.5rem' }}>
          Your professor account is currently under review.
        </p>
        <p style={{ color: '#64748b', fontSize: '0.875rem', lineHeight: 1.6, marginBottom: '2rem' }}>
          An administrator will review your application and approve your account. 
          You will be able to access the professor dashboard once approved.
        </p>

        <div style={{
          background: '#1e293b',
          borderRadius: '0.75rem',
          padding: '1.5rem',
          border: '1px solid #334155',
          marginBottom: '2rem',
          textAlign: 'left',
        }}>
          <h3 style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.75rem', color: '#cbd5e1' }}>
            Account Details
          </h3>
          <div style={{ fontSize: '0.875rem', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div><strong style={{ color: '#cbd5e1' }}>Email:</strong> {profile?.email || 'N/A'}</div>
            <div><strong style={{ color: '#cbd5e1' }}>Role:</strong> Professor</div>
            <div><strong style={{ color: '#cbd5e1' }}>Status:</strong> <span style={{ color: '#f59e0b' }}>Pending Review</span></div>
          </div>
        </div>

        <button
          onClick={handleLogout}
          style={{
            padding: '0.75rem 2rem',
            background: 'transparent',
            border: '1px solid #475569',
            borderRadius: '0.5rem',
            color: '#94a3b8',
            fontSize: '0.875rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}