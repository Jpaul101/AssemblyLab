import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';

const recentLessons = [
  {
    id: 1,
    title: 'Introduction to 8086 Registers',
    progress: 75,
    status: 'In Progress',
    color: '#3b82f6',
    icon: '📘',
  },
  {
    id: 2,
    title: 'Memory Segmentation',
    progress: 100,
    status: 'Completed',
    color: '#22c55e',
    icon: '📗',
  },
  {
    id: 3,
    title: 'Data Transfer Instructions',
    progress: 30,
    status: 'In Progress',
    color: '#eab308',
    icon: '📙',
  },
];

export default function StudentLessons() {
  const navigate = useNavigate();
  const [lessonCode, setLessonCode] = useState('');
  const [codeFocused, setCodeFocused] = useState(false);

  return (
    <DashboardLayout>
      {/* ── Hero Section ── */}
      <section style={{
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #312e81 100%)',
        borderRadius: '1.25rem',
        padding: '2.5rem',
        marginBottom: '2rem',
        border: '1px solid #334155',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Decorative elements */}
        <div style={{
          position: 'absolute',
          top: '-50%',
          right: '-5%',
          width: '350px',
          height: '350px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(99,102,241,0.12), transparent 70%)',
          pointerEvents: 'none',
        }} />
        <div style={{
          position: 'absolute',
          bottom: '-20%',
          left: '-10%',
          width: '200px',
          height: '200px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(59,130,246,0.1), transparent 70%)',
          pointerEvents: 'none',
        }} />

        {/* Floating abstract dots */}
        <div style={{
          position: 'absolute',
          top: '20px',
          right: '60px',
          display: 'flex',
          gap: '6px',
          opacity: 0.3,
          pointerEvents: 'none',
        }}>
          {[8, 12, 6].map((s, i) => (
            <div key={i} style={{
              width: s,
              height: s,
              borderRadius: '50%',
              background: '#6366f1',
            }} />
          ))}
        </div>

        <div style={{ position: 'relative', zIndex: 1 }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '0.75rem',
          }}>
            <span style={{
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              borderRadius: '8px',
              padding: '6px 10px',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: 'white',
              letterSpacing: '0.5px',
            }}>
              LEARNING HUB
            </span>
            <span style={{
              background: 'rgba(99,102,241,0.15)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 600,
              color: '#818cf8',
            }}>
              Bloom-aligned Curriculum
            </span>
          </div>

          <h1 style={{
            fontSize: '2rem',
            fontWeight: 800,
            margin: '0 0 0.5rem',
            background: 'linear-gradient(135deg, #f1f5f9, #a5b4fc)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}>
            Interactive Lessons
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '0.95rem', margin: '0 0 0.2rem', maxWidth: '520px' }}>
            Guided, self-paced lessons with real-time feedback. Enter a lesson code from your teacher to begin.
          </p>
        </div>
      </section>

      {/* ── Join Lesson Section ── */}
      <section style={{
        background: 'linear-gradient(135deg, #1e293b, #1a1f35)',
        borderRadius: '1rem',
        padding: '1.75rem',
        border: '1px solid #334155',
        marginBottom: '1.5rem',
        display: 'flex',
        gap: '1.5rem',
        flexWrap: 'wrap',
        alignItems: 'center',
      }}>
        <div style={{ flex: '1 1 200px' }}>
          <h3 style={{
            margin: '0 0 0.25rem',
            fontSize: '1.05rem',
            fontWeight: 700,
            color: '#f1f5f9',
          }}>
            Join a Lesson
          </h3>
          <p style={{
            color: '#64748b',
            fontSize: '0.8rem',
            margin: 0,
          }}>
            Use the 6-character code shared by your teacher.
          </p>
        </div>

        <div style={{
          flex: '2 1 300px',
          display: 'flex',
          gap: '0.75rem',
          flexWrap: 'wrap',
        }}>
          <div style={{
            flex: '1 1 220px',
            position: 'relative',
          }}>
            <input
              type="text"
              value={lessonCode}
              onChange={(e) => setLessonCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="Enter code (e.g. AB12CD)"
              onFocus={() => setCodeFocused(true)}
              onBlur={() => setCodeFocused(false)}
              style={{
                width: '100%',
                padding: '14px 14px 14px 44px',
                borderRadius: '12px',
                border: `2px solid ${codeFocused ? '#6366f1' : '#334155'}`,
                background: '#0f172a',
                color: '#f1f5f9',
                fontSize: '1rem',
                fontWeight: 600,
                letterSpacing: '2px',
                textTransform: 'uppercase',
                outline: 'none',
                transition: 'all 0.2s ease',
                boxShadow: codeFocused ? '0 0 0 3px rgba(99,102,241,0.15)' : 'none',
              }}
            />
            <span style={{
              position: 'absolute',
              left: '14px',
              top: '50%',
              transform: 'translateY(-50%)',
              fontSize: '16px',
              color: '#64748b',
              pointerEvents: 'none',
            }}>
              🔑
            </span>
          </div>

          <button
            onClick={() => {
              if (lessonCode.length === 6) {
                navigate(`/student/lessons/${lessonCode}`);
              }
            }}
            style={{
              padding: '14px 24px',
              background: lessonCode.length === 6
                ? 'linear-gradient(135deg, #6366f1, #4f46e5)'
                : '#334155',
              border: 'none',
              borderRadius: '12px',
              color: lessonCode.length === 6 ? 'white' : '#64748b',
              fontWeight: 700,
              fontSize: '0.9rem',
              cursor: lessonCode.length === 6 ? 'pointer' : 'not-allowed',
              transition: 'all 0.2s ease',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              whiteSpace: 'nowrap',
              boxShadow: lessonCode.length === 6 ? '0 4px 12px rgba(99,102,241,0.3)' : 'none',
            }}
          >
            <span>▶</span>
            Join Lesson
          </button>
        </div>
      </section>

      {/* ── Progress Highlights Row ── */}
      <section style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '1rem',
        marginBottom: '1.5rem',
      }}>
        {[
          { label: 'Lessons Completed', value: '2', accent: '#22c55e', icon: '✅' },
          { label: 'Current Streak', value: '5 days', accent: '#f97316', icon: '🔥' },
          { label: 'Total XP Earned', value: '340', accent: '#eab308', icon: '⚡' },
          { label: 'Mastery Level', value: 'Novice', accent: '#6366f1', icon: '🏅' },
        ].map((stat, i) => (
          <div key={i} style={{
            background: '#1e293b',
            borderRadius: '0.85rem',
            padding: '1.25rem',
            border: '1px solid #334155',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>{stat.label}</span>
              <span style={{ fontSize: '1.1rem' }}>{stat.icon}</span>
            </div>
            <div style={{
              fontSize: '1.5rem',
              fontWeight: 800,
              color: stat.accent,
              lineHeight: 1.1,
            }}>
              {stat.value}
            </div>
          </div>
        ))}
      </section>

      {/* ── Assessment Library / Recent Lessons ── */}
      <section style={{
        background: '#1e293b',
        borderRadius: '1rem',
        padding: '1.75rem',
        border: '1px solid #334155',
      }}>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.25rem',
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, color: '#f1f5f9' }}>
              📚 Assessment Library
            </h3>
            <p style={{ color: '#64748b', fontSize: '0.8rem', margin: '4px 0 0' }}>
              Continue lessons you started and track your progress.
            </p>
          </div>
          <button style={{
            border: '1px solid #334155',
            background: 'transparent',
            borderRadius: '10px',
            padding: '10px 14px',
            color: '#94a3b8',
            cursor: 'pointer',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            transition: 'all 0.2s ease',
          }}
            onMouseEnter={(e) => {
              e.target.style.background = '#334155';
              e.target.style.color = '#f1f5f9';
            }}
            onMouseLeave={(e) => {
              e.target.style.background = 'transparent';
              e.target.style.color = '#94a3b8';
            }}
          >
            🔄 Refresh
          </button>
        </div>

        {recentLessons.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {recentLessons.map((lesson) => (
              <div
                key={lesson.id}
                onClick={() => navigate(`/student/lessons/${lesson.id}`)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem',
                  padding: '1rem',
                  borderRadius: '0.85rem',
                  background: '#0f172a',
                  border: '1px solid #262f40',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = lesson.color + '50';
                  e.currentTarget.style.background = '#1a2332';
                  e.currentTarget.style.transform = 'translateX(4px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#262f40';
                  e.currentTarget.style.background = '#0f172a';
                  e.currentTarget.style.transform = 'translateX(0)';
                }}
              >
                {/* Icon */}
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '12px',
                  background: `${lesson.color}15`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.3rem',
                  flexShrink: 0,
                }}>
                  {lesson.icon}
                </div>

                {/* Info */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: '0.95rem',
                    fontWeight: 600,
                    color: '#f1f5f9',
                    marginBottom: '6px',
                  }}>
                    {lesson.title}
                  </div>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                  }}>
                    {/* Progress bar */}
                    <div style={{
                      flex: '1 1 120px',
                      height: '6px',
                      borderRadius: '999px',
                      background: '#262f40',
                      overflow: 'hidden',
                    }}>
                      <div style={{
                        height: '100%',
                        width: `${lesson.progress}%`,
                        borderRadius: '999px',
                        background: lesson.progress === 100
                          ? 'linear-gradient(90deg, #22c55e, #16a34a)'
                          : `linear-gradient(90deg, ${lesson.color}, ${lesson.color}dd)`,
                        transition: 'width 0.5s ease',
                      }} />
                    </div>
                    <span style={{
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: lesson.progress === 100 ? '#22c55e' : lesson.color,
                      whiteSpace: 'nowrap',
                    }}>
                      {lesson.progress}%
                    </span>
                    <span style={{
                      background: lesson.status === 'Completed'
                        ? 'rgba(34,197,94,0.12)'
                        : 'rgba(234,179,8,0.12)',
                      color: lesson.status === 'Completed' ? '#22c55e' : '#eab308',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}>
                      {lesson.status}
                    </span>
                  </div>
                </div>

                {/* Arrow */}
                <span style={{
                  color: '#475569',
                  fontSize: '0.85rem',
                  flexShrink: 0,
                }}>
                  ▶
                </span>
              </div>
            ))}
          </div>
        ) : (
          /* ── Empty State ── */
          <div style={{
            padding: '3rem 2rem',
            textAlign: 'center',
          }}>
            <div style={{
              width: '72px',
              height: '72px',
              borderRadius: '50%',
              background: 'rgba(99,102,241,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.75rem',
              margin: '0 auto 1rem',
            }}>
              📖
            </div>
            <h4 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 0.5rem', color: '#f1f5f9' }}>
              No Lesson Attempts Yet
            </h4>
            <p style={{ color: '#64748b', fontSize: '0.875rem', margin: 0, maxWidth: '360px', marginInline: 'auto' }}>
              Join a lesson using a code from your teacher above to begin your learning journey.
            </p>
          </div>
        )}
      </section>
    </DashboardLayout>
  );
}