import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './landing.css';

export default function Landing() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const goToQuiz = (e) => {
    e.preventDefault();
    const userRole = localStorage.getItem('userRole');
    
    if (!userRole) {
      navigate('/login');
    } else if (userRole === 'teacher') {
      navigate('/teacher-quiz');
    } else if (userRole === 'student') {
      navigate('/student-quiz');
    }
  };

  return (
    <div className="landing-page">
      {/* Navigation */}
      <header className="landing-header">
        <nav className="navbar">
          <div className="logo">
            <img src="/assets/images/assemblylab-logo.png" alt="AssemblyLab Logo" />
          </div>
          <ul className="nav-links">
            <li><a href="#features">Features</a></li>
            <li><a href="/emulator">Emulator</a></li>
            <li><a href="#" onClick={goToQuiz}>Quizzes</a></li>
            <li><a href="#about">About</a></li>
            <li><a href="/login">Login</a></li>
            <li><a href="/register" className="btn primary">Get Started</a></li>
          </ul>
        </nav>
      </header>

      {/* Hero Section */}
      <section className="hero">
        <div className="hero-text reveal">
          <span className="badge">New: 8086 Instruction Visualizer</span>
          <h1>
            Master 8086 <br />
            <span>Assembly</span> with Ease
          </h1>

          <p>
            Dive deep into low-level programming with our interactive simulator,
            guided lessons, and real-time debugging tools.
          </p>

          <div className="hero-buttons">
            <a href="/home" className="btn primary">Start Learning Now</a>
          </div>

          <p className="subtext">Joined by 5,000+ computer science students</p>
        </div>

        <div className="code-snippet reveal delay-1">
          <pre>{`01 MOV AX, 4C00h
02 INT 21h
03 ; Initialization
04 MOV DX, AX
05 START:
06 ADD CX, BX
07 JZ FINISH
08 LOOP START
AX: 04C00F
BX: 00C0FF`}</pre>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="features">
        <h2 className="reveal">Everything you need to master Assembly</h2>
        <div className="feature-grid">
          <div className="feature reveal delay-1">
            <h3>Interactive Simulator</h3>
            <p>Run and debug your 8086 code directly in the browser. Step through instructions and watch register states update in real-time.</p>
          </div>
          <div className="feature reveal delay-2">
            <h3>Engaging Quizzes</h3>
            <p>Test your knowledge with bite-sized challenges designed to reinforce computer architecture concepts and memory addressing.</p>
          </div>
          <div className="feature reveal delay-3">
            <h3>Performance Tracking</h3>
            <p>Monitor your progress with detailed analytics. Identify weak spots and track your journey from novice to assembly expert.</p>
          </div>
        </div>
      </section>

      {/* Mission */}
      <section id="about" className="mission">
        <div className="mission-content reveal">
          <h2>Demystifying how computers work</h2>
          <p>Assembly Lab was created by engineers for students and hobbyists who want to understand the heartbeat of modern technology.</p>
          <ul>
            <li>Curriculum designed by industry experts</li>
            <li>Open source community and support</li>
            <li>Focus on practical, hands-on debugging</li>
          </ul>
        </div>
      </section>

      {/* Call to Action */}
      <section className="cta">
        <div className="cta-content reveal">
          <h2>Ready to speak the computer's native language?</h2>
          <p>Join thousands of students and start your journey into the world of low-level programming today. No setup required.</p>
          <div className="cta-buttons">
            <a href="/register" className="btn primary">Create Free Account</a>
            <a href="/home" className="btn secondary">Browse Lessons</a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="landing-footer">
        <div className="footer-grid">
          <div className="footer-section">
            <h4>Platform</h4>
            <ul>
              <li><a href="/simulator">Simulator</a></li>
              <li><a href="/instructions">Instructions</a></li>
              <li><a href="/quizzes">Quizzes</a></li>
              <li><a href="/cheatsheet">Cheat Sheet</a></li>
            </ul>
          </div>
          <div className="footer-section">
            <h4>Company</h4>
            <ul>
              <li><a href="/about">About Us</a></li>
              <li><a href="/contact">Contact</a></li>
              <li><a href="/careers">Careers</a></li>
              <li><a href="/blog">Blog</a></li>
            </ul>
          </div>
          <div className="footer-section">
            <h4>Legal</h4>
            <ul>
              <li><a href="/privacy">Privacy Policy</a></li>
              <li><a href="/terms">Terms of Service</a></li>
              <li><a href="/cookies">Cookie Policy</a></li>
            </ul>
          </div>
        </div>
        <p className="copyright">© 2026 Assembly Lab, All rights reserved.</p>
      </footer>
    </div>
  );
}