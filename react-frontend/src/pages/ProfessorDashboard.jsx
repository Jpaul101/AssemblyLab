import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';

export default function ProfessorDashboard() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  return (
    <DashboardLayout>
      {/* Welcome Section */}
      <section style={{
        background: 'linear-gradient(135deg, #1e293b, #334155)',
        borderRadius: '1rem',
        padding: '2rem',
        marginBottom: '2rem',
        border: '1px solid #475569',
      }}>
        <p style={{ color: '#3b82f6', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
          Professor Portal
        </p>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Welcome, Professor {profile?.lastname || ''}
        </h1>
        <p style={{ color: '#94a3b8', marginBottom: '1.5rem' }}>
          Manage your classes, create lessons, and track student progress.
        </p>
      </section>

      {/* Quick Actions */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '1rem',
        marginBottom: '2rem',
      }}>
        {[
          { label: 'Manage Lessons', desc: 'Create and edit lessons', path: '/professor/lessons', color: '#3b82f6' },
          { label: 'Manage Quizzes', desc: 'Create and edit quizzes', path: '/professor/quizzes', color: '#8b5cf6' },
          { label: 'View Classes', desc: 'Manage your students', path: '/professor/classes', color: '#22c55e' },
        ].map((item, i) => (
          <div key={i} style={{
            background: '#1e293b',
            borderRadius: '0.75rem',
            padding: '1.5rem',
            border: '1px solid #334155',
            cursor: 'pointer',
          }}
          onClick={() => navigate(item.path)}
          >
            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.125rem', color: item.color }}>{item.label}</h3>
            <p style={{ color: '#64748b', fontSize: '0.875rem', margin: 0 }}>{item.desc}</p>
          </div>
        ))}
      </section>

      {/* Stats */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: '1rem',
      }}>
        {[
          { label: 'Total Students', value: '--', hint: 'Loading...' },
          { label: 'Active Lessons', value: '--', hint: 'Loading...' },
          { label: 'Quiz Results', value: '--', hint: 'Loading...' },
        ].map((stat, i) => (
          <div key={i} style={{
            background: '#1e293b',
            borderRadius: '0.75rem',
            padding: '1.5rem',
            border: '1px solid #334155',
            textAlign: 'center',
          }}>
            <p style={{ color: '#94a3b8', fontSize: '0.875rem', margin: '0 0 0.5rem' }}>{stat.label}</p>
            <h2 style={{ fontSize: '2rem', fontWeight: 700, margin: '0 0 0.25rem' }}>{stat.value}</h2>
            <span style={{ color: '#64748b', fontSize: '0.75rem' }}>{stat.hint}</span>
          </div>
        ))}
      </section>
    </DashboardLayout>
  );
}