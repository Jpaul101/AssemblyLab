import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

export default function ProtectedRoute({ children, allowedRoles }) {
  const { user, profile, loading } = useAuth();

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
        color: '#1e293b'
      }}>
        <div style={{ textAlign: 'center' }}>
          <h2>Loading your dashboard...</h2>
          <p>Checking your account and loading your workspace.</p>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return <Navigate to="/login" replace />;
  }

  const role = (profile.role || '').trim().toLowerCase();

  if (allowedRoles && !allowedRoles.includes(role)) {
    // Redirect based on actual role
    if (role === 'student') return <Navigate to="/student" replace />;
    if (role === 'professor') {
      if (profile.approved === false) return <Navigate to="/pending" replace />;
      return <Navigate to="/professor" replace />;
    }
    if (role === 'admin') return <Navigate to="/admin" replace />;
    return <Navigate to="/" replace />;
  }

  // For professor, check if approved
  if (role === 'professor' && profile.approved === false && allowedRoles?.includes('professor')) {
    return <Navigate to="/pending" replace />;
  }

  return children;
}