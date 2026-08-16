import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../components/DashboardLayout';

const quizData = [
  {
    id: 1,
    title: '8086 Architecture Basics',
    description: 'Test your knowledge on the internal architecture of the 8086 microprocessor, including registers and execution units.',
    questions: 10,
    difficulty: 'Easy',
    timeMinutes: 15,
    color: '#22c55e',
    bgGradient: 'linear-gradient(135deg, rgba(34,197,94,0.12), rgba(34,197,94,0.02))',
  },
  {
    id: 2,
    title: 'Addressing Modes',
    description: 'Master the different addressing modes of the 8086 — immediate, direct, register, and indexed.',
    questions: 12,
    difficulty: 'Medium',
    timeMinutes: 20,
    color: '#eab308',
    bgGradient: 'linear-gradient(135deg, rgba(234,179,8,0.12), rgba(234,179,8,0.02))',
  },
  {
    id: 3,
    title: 'Instruction Set & Opcodes',
    description: 'Challenge yourself on MOV, ADD, SUB, JMP, LOOP, and other essential 8086 instructions.',
    questions: 15,
    difficulty: 'Hard',
    timeMinutes: 25,
    color: '#ef4444',
    bgGradient: 'linear-gradient(135deg, rgba(239,68,68,0.12), rgba(239,68,68,0.02))',
  },
];

const difficultyStyles = {
  Easy: { bg: 'rgba(34,197,94,0.15)', color: '#22c55e', label: '🟢 Easy' },
  Medium: { bg: 'rgba(234,179,8,0.15)', color: '#eab308', label: '🟡 Medium' },
  Hard: { bg: 'rgba(239,68,68,0.15)', color: '#ef4444', label: '🔴 Hard' },
};

export default function StudentQuiz() {
  const navigate = useNavigate();
  const [hoveredId, setHoveredId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredQuizzes = quizData.filter((q) =>
    q.title.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DashboardLayout>
      {/* ── Hero Section ── */}
      <section style={{
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #1e3a5f 100%)',
        borderRadius: '1.25rem',
        padding: '2.5rem',
        marginBottom: '2rem',
        border: '1px solid #334155',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Decorative glow */}
        <div style={{
          position: 'absolute',
          top: '-40%',
          right: '-10%',
          width: '300px',
          height: '300px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(59,130,246,0.15), transparent 70%)',
          pointerEvents: 'none',
        }} />
        <div style={{
          position: 'absolute',
          bottom: '-30%',
          left: '-5%',
          width: '250px',
          height: '250px',
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(139,92,246,0.12), transparent 70%)',
          pointerEvents: 'none',
        }} />

        <div style={{ position: 'relative', zIndex: 1 }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '0.75rem',
          }}>
            <span style={{
              background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
              borderRadius: '8px',
              padding: '6px 10px',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: 'white',
              letterSpacing: '0.5px',
            }}>
              ASSESSMENT HUB
            </span>
            <span style={{
              background: 'rgba(34,197,94,0.15)',
              borderRadius: '999px',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 600,
              color: '#22c55e',
            }}>
              {quizData.length} Available
            </span>
          </div>

          <h1 style={{
            fontSize: '2rem',
            fontWeight: 800,
            margin: '0 0 0.5rem',
            background: 'linear-gradient(135deg, #f1f5f9, #94a3b8)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}>
            Quiz Center
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '0.95rem', margin: '0 0 1.5rem', maxWidth: '500px' }}>
            Test your understanding of 8086 assembly with curated quizzes designed to reinforce key concepts and track your progress.
          </p>

          {/* Stats row */}
          <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
            {[
              { label: 'Quizzes Taken', value: '3', accent: '#3b82f6' },
              { label: 'Avg. Score', value: '82%', accent: '#22c55e' },
              { label: 'Best Score', value: '95%', accent: '#eab308' },
              { label: 'Total Questions', value: '37', accent: '#8b5cf6' },
            ].map((stat, i) => (
              <div key={i} style={{ textAlign: 'center' }}>
                <div style={{
                  fontSize: '1.75rem',
                  fontWeight: 800,
                  color: stat.accent,
                  lineHeight: 1,
                  marginBottom: '4px',
                }}>
                  {stat.value}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Search / Filter Bar ── */}
      <section style={{
        display: 'flex',
        gap: '0.75rem',
        alignItems: 'center',
        marginBottom: '1.5rem',
        flexWrap: 'wrap',
      }}>
        <div style={{
          flex: '1 1 300px',
          position: 'relative',
        }}>
          <span style={{
            position: 'absolute',
            left: '14px',
            top: '50%',
            transform: 'translateY(-50%)',
            fontSize: '14px',
            color: '#64748b',
            pointerEvents: 'none',
          }}>
            🔍
          </span>
          <input
            type="text"
            placeholder="Search quizzes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              width: '100%',
              padding: '12px 14px 12px 40px',
              borderRadius: '12px',
              border: '1px solid #334155',
              background: '#1e293b',
              color: '#f1f5f9',
              fontSize: '0.875rem',
              outline: 'none',
              transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
            }}
            onFocus={(e) => {
              e.target.style.borderColor = '#3b82f6';
              e.target.style.boxShadow = '0 0 0 3px rgba(59,130,246,0.15)';
            }}
            onBlur={(e) => {
              e.target.style.borderColor = '#334155';
              e.target.style.boxShadow = 'none';
            }}
          />
        </div>
        <select style={{
          padding: '12px 14px',
          borderRadius: '12px',
          border: '1px solid #334155',
          background: '#1e293b',
          color: '#94a3b8',
          fontSize: '0.875rem',
          cursor: 'pointer',
          outline: 'none',
        }}>
          <option>All Difficulties</option>
          <option>Easy</option>
          <option>Medium</option>
          <option>Hard</option>
        </select>
        <button style={{
          padding: '12px 16px',
          borderRadius: '12px',
          border: '1px solid #334155',
          background: '#1e293b',
          color: '#94a3b8',
          cursor: 'pointer',
          fontSize: '0.875rem',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}>
          🔄 Refresh
        </button>
      </section>

      {/* ── Quiz Cards ── */}
      {filteredQuizzes.length > 0 ? (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
          gap: '1.25rem',
        }}>
          {filteredQuizzes.map((quiz) => {
            const diff = difficultyStyles[quiz.difficulty];
            const isHovered = hoveredId === quiz.id;

            return (
              <div
                key={quiz.id}
                onMouseEnter={() => setHoveredId(quiz.id)}
                onMouseLeave={() => setHoveredId(null)}
                style={{
                  background: quiz.bgGradient,
                  borderRadius: '1rem',
                  border: `1px solid ${isHovered ? quiz.color + '40' : '#334155'}`,
                  padding: '1.5rem',
                  cursor: 'pointer',
                  transition: 'all 0.25s ease',
                  transform: isHovered ? 'translateY(-4px)' : 'translateY(0)',
                  boxShadow: isHovered
                    ? `0 12px 30px rgba(0,0,0,0.3), 0 0 0 1px ${quiz.color}30`
                    : '0 4px 12px rgba(0,0,0,0.15)',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                {/* Top accent line */}
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '3px',
                  background: `linear-gradient(90deg, ${quiz.color}, transparent)`,
                  opacity: isHovered ? 1 : 0.6,
                  transition: 'opacity 0.25s ease',
                }} />

                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  marginBottom: '0.75rem',
                }}>
                  <div style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    background: `${quiz.color}20`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.25rem',
                  }}>
                    📝
                  </div>
                  <span style={{
                    background: diff.bg,
                    color: diff.color,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                  }}>
                    {diff.label}
                  </span>
                </div>

                <h3 style={{
                  margin: '0 0 0.4rem',
                  fontSize: '1.125rem',
                  fontWeight: 700,
                  color: '#f1f5f9',
                }}>
                  {quiz.title}
                </h3>
                <p style={{
                  color: '#64748b',
                  fontSize: '0.85rem',
                  margin: '0 0 1rem',
                  lineHeight: 1.5,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}>
                  {quiz.description}
                </p>

                {/* Meta info */}
                <div style={{
                  display: 'flex',
                  gap: '0.75rem',
                  marginBottom: '1.25rem',
                  flexWrap: 'wrap',
                }}>
                  <span style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.75rem',
                    color: '#94a3b8',
                  }}>
                    ❓ {quiz.questions} questions
                  </span>
                  <span style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.75rem',
                    color: '#94a3b8',
                  }}>
                    ⏱ {quiz.timeMinutes} min
                  </span>
                </div>

                <button
                  onClick={() => navigate(`/student/quiz/${quiz.id}`)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    border: `1px solid ${quiz.color}`,
                    borderRadius: '10px',
                    background: isHovered ? quiz.color : 'transparent',
                    color: isHovered ? 'white' : quiz.color,
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  {isHovered ? '▶  Start Quiz' : 'Start Quiz'}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        /* ── Empty State ── */
        <section style={{
          background: '#1e293b',
          borderRadius: '1rem',
          padding: '3rem 2rem',
          border: '1px solid #334155',
          textAlign: 'center',
        }}>
          <div style={{
            width: '80px',
            height: '80px',
            borderRadius: '50%',
            background: 'rgba(59,130,246,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '2rem',
            margin: '0 auto 1.25rem',
          }}>
            📭
          </div>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.5rem' }}>
            {searchTerm ? 'No Matching Quizzes' : 'No Quizzes Available'}
          </h3>
          <p style={{ color: '#64748b', fontSize: '0.875rem', margin: '0 0 1.5rem', maxWidth: '400px', marginInline: 'auto' }}>
            {searchTerm
              ? `No quizzes match "${searchTerm}". Try a different search term.`
              : 'Your professors haven\'t assigned any quizzes yet. Check back later or ask your instructor to create one.'}
          </p>
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              style={{
                padding: '10px 20px',
                borderRadius: '10px',
                border: '1px solid #475569',
                background: 'transparent',
                color: '#94a3b8',
                cursor: 'pointer',
                fontSize: '0.85rem',
              }}
            >
              Clear Search
            </button>
          )}
        </section>
      )}
    </DashboardLayout>
  );
}