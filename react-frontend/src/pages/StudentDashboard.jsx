import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';

export default function StudentDashboard() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  return (
    <DashboardLayout>
      {/* Hero Section */}
      <section style={{
        background: 'linear-gradient(135deg, #1e293b, #334155)',
        borderRadius: '1rem',
        padding: '2rem',
        marginBottom: '2rem',
        border: '1px solid #475569',
      }}>
        <p style={{ color: '#3b82f6', fontSize: '0.875rem', fontWeight: 600, marginBottom: '0.5rem' }}>
          Learning Command Center
        </p>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Welcome back, {profile?.firstname || 'Student'}
        </h1>
        <p style={{ color: '#94a3b8', marginBottom: '1.5rem' }}>
          Continue your 8086 journey with guided drills, emulator practice, and quiz checkpoints.
        </p>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <button
            onClick={() => navigate('/student/emulator')}
            style={{
              padding: '0.75rem 1.5rem',
              background: 'linear-gradient(120deg, #3b82f6, #8b5cf6)',
              border: 'none',
              borderRadius: '0.5rem',
              color: 'white',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Practice in Emulator
          </button>
          <button
            onClick={() => navigate('/student/quiz')}
            style={{
              padding: '0.75rem 1.5rem',
              background: 'transparent',
              border: '1px solid #475569',
              borderRadius: '0.5rem',
              color: '#f1f5f9',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Start Quiz
          </button>
        </div>
      </section>

      {/* Stats Section */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
        gap: '1rem',
        marginBottom: '2rem',
      }}>
        {[
          { label: 'Practice Sessions', value: '--', hint: 'Loading your activity...', color: '#22c55e' },
          { label: 'Quiz Accuracy', value: '--', hint: 'Loading graded results...', color: '#3b82f6' },
          { label: 'Topic Focus', value: '--', hint: 'Analyzing your weak areas...', color: '#ef4444' },
        ].map((stat, i) => (
          <div key={i} style={{
            background: '#1e293b',
            borderRadius: '0.75rem',
            padding: '1.5rem',
            border: '1px solid #334155',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <p style={{ color: '#94a3b8', fontSize: '0.875rem', margin: 0 }}>{stat.label}</p>
              <span style={{
                background: stat.color + '20',
                color: stat.color,
                padding: '0.125rem 0.5rem',
                borderRadius: '9999px',
                fontSize: '0.75rem',
                fontWeight: 600,
              }}>
                {i === 0 ? 'Weekly' : i === 2 ? 'Priority' : 'Target 90%'}
              </span>
            </div>
            <h2 style={{ fontSize: '2rem', fontWeight: 700, margin: '0 0 0.25rem' }}>{stat.value}</h2>
            <span style={{ color: '#64748b', fontSize: '0.75rem' }}>{stat.hint}</span>
          </div>
        ))}
      </section>

      {/* Bottom Grid */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))',
        gap: '1rem',
      }}>
        <div style={{
          background: '#1e293b',
          borderRadius: '0.75rem',
          padding: '1.5rem',
          border: '1px solid #334155',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.125rem' }}>Next Steps</h3>
            <button
              onClick={() => navigate('/student/emulator')}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#3b82f6',
                cursor: 'pointer',
                fontSize: '0.875rem',
              }}
            >
              Open
            </button>
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            <li style={{ padding: '0.75rem 0', borderBottom: '1px solid #334155' }}>
              <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Loading recommendations...</strong>
              <span style={{ color: '#64748b', fontSize: '0.875rem' }}>Your next steps will appear after metrics are ready.</span>
            </li>
          </ul>
        </div>

        <div style={{
          background: '#1e293b',
          borderRadius: '0.75rem',
          padding: '1.5rem',
          border: '1px solid #334155',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.125rem' }}>Recent Activity</h3>
            <span style={{
              background: '#3b82f620',
              color: '#3b82f6',
              padding: '0.125rem 0.5rem',
              borderRadius: '9999px',
              fontSize: '0.75rem',
              fontWeight: 600,
            }}>
              Today
            </span>
          </div>
          <div style={{ color: '#64748b', fontSize: '0.875rem' }}>
            <p>Loading recent activity...</p>
            <span>Please wait</span>
          </div>
        </div>
      </section>
    </DashboardLayout>
  );
}