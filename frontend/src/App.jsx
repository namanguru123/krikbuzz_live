import { useEffect, useRef, useState } from 'react';
import { apiRequest, WS_BASE } from './api';

const MATCH_ID = 'demo';

function isLegal(eventType) {
  return eventType !== 'wide' && eventType !== 'noball';
}

function getBadgeLabel(ball) {
  if (ball.is_wicket) return 'W';
  if (ball.event_type === 'four') return '4';
  if (ball.event_type === 'six') return '6';
  if (ball.event_type === 'wide') return 'WD';
  if (ball.event_type === 'noball') return 'NB';
  return String(ball.runs);
}

export default function App() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [connected, setConnected] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);
  const [messages, setMessages] = useState([]);

  const [token, setToken] = useState(() => localStorage.getItem('kb_token') || '');
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('kb_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [authMode, setAuthMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [bucket, setBucket] = useState('6-10');
  const [predStatus, setPredStatus] = useState('');

  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [asking, setAsking] = useState(false);

  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const retryRef = useRef(null);

  useEffect(() => {
    apiRequest('/api/matches')
      .then((data) => {
        const found = data.matches?.find((m) => m.id === MATCH_ID) || data.matches?.[0];
        if (found) setMatch(found);
      })
      .catch(() => {});

    apiRequest(`/api/matches/${MATCH_ID}/leaderboard`)
      .then((data) => setLeaderboard(data.leaderboard || []))
      .catch(() => {});

    apiRequest(`/api/matches/${MATCH_ID}/chat`)
      .then((data) => setMessages(data.messages || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;

    function connect() {
      if (!active) return;
      const ws = new WebSocket(`${WS_BASE}?matchId=${MATCH_ID}&since=${lastSeqRef.current}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (active) setConnected(true);
      };

      ws.onmessage = (event) => {
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        if (data.type === 'ball') {
          if (data.seq <= lastSeqRef.current) return;
          lastSeqRef.current = data.seq;
          setBalls((prev) => [...prev, data]);
        } else if (data.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) => (b.id === data.id ? { ...b, commentary: data.commentary } : b))
          );
        } else if (data.type === 'leaderboard') {
          setLeaderboard(data.leaderboard || []);
        } else if (data.type === 'chat') {
          setMessages((prev) => [...prev.slice(-49), data]);
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        retryRef.current = setTimeout(connect, 2000);
      };
    }

    connect();

    return () => {
      active = false;
      clearTimeout(retryRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  const totalRuns = balls.reduce((sum, b) => sum + b.runs, 0);
  const wickets = balls.filter((b) => b.is_wicket).length;
  const legalBalls = balls.filter((b) => isLegal(b.event_type)).length;
  const oversText = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const runRate = legalBalls > 0 ? ((totalRuns / legalBalls) * 6).toFixed(2) : '0.00';

  const latest = balls[balls.length - 1];
  const nextInnings = latest ? latest.innings : 1;
  const nextOver = latest ? latest.over_num + 1 : 1;
  const recentBalls = [...balls].slice(-12).reverse();

  async function handleAuth(e) {
    e.preventDefault();
    setAuthError('');
    try {
      const path = authMode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body = authMode === 'signup' ? { name, email, password } : { email, password };
      const data = await apiRequest(path, { method: 'POST', body });
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem('kb_token', data.token);
      localStorage.setItem('kb_user', JSON.stringify(data.user));
      setPassword('');
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    localStorage.removeItem('kb_token');
    localStorage.removeItem('kb_user');
  }

  async function handlePredict(e) {
    e.preventDefault();
    setPredStatus('');
    try {
      await apiRequest(`/api/matches/${MATCH_ID}/predictions`, {
        method: 'POST',
        token,
        body: { innings: nextInnings, over: nextOver, bucket },
      });
      setPredStatus(`Locked in "${bucket}" for over ${nextOver}`);
    } catch (err) {
      setPredStatus(err.message);
    }
  }

  async function handleChat(e) {
    e.preventDefault();
    setChatError('');
    const text = chatText.trim();
    if (!text) return;
    try {
      await apiRequest(`/api/matches/${MATCH_ID}/chat`, {
        method: 'POST',
        token,
        body: { text },
      });
      setChatText('');
    } catch (err) {
      setChatError(err.message);
    }
  }

  async function handleAsk(e) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setAsking(true);
    setAnswer('');
    try {
      const data = await apiRequest(`/api/matches/${MATCH_ID}/ask`, {
        method: 'POST',
        body: { question: q },
      });
      setAnswer(data.answer);
    } catch (err) {
      setAnswer(err.message);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h1>Krikbuzz Live</h1>
          <p className="subtitle">{match ? match.title : 'India vs Australia (Demo T20)'}</p>
        </div>
        <span className={`pill ${connected ? 'live' : 'offline'}`}>
          {connected ? 'LIVE' : 'RECONNECTING...'}
        </span>
      </header>

      <section className="card scoreboard">
        <div className="score-main">
          <div className="score-num">
            {totalRuns}/{wickets}
          </div>
          <div className="score-meta">
            <span>Overs: {oversText}</span>
            <span>RR: {runRate}</span>
          </div>
        </div>
        <div className="recent-strip">
          {recentBalls.map((b) => (
            <span key={b.seq} className={`ball-badge ${b.event_type}`}>
              {getBadgeLabel(b)}
            </span>
          ))}
        </div>
      </section>

      <div className="grid">
        <div className="col">
          <section className="card">
            <h2>Live Commentary</h2>
            <div className="feed">
              {recentBalls.length === 0 && <p className="muted">Waiting for the next ball...</p>}
              {recentBalls.map((b) => (
                <div key={b.seq} className="feed-item">
                  <strong>
                    {b.over_num}.{b.ball_num}
                  </strong>
                  <span className={`ball-badge small ${b.event_type}`}>
                    {getBadgeLabel(b)}
                  </span>
                  <span>{b.commentary || `${b.runs} run(s) (${b.event_type})`}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Ask the Match</h2>
            <form onSubmit={handleAsk} className="row">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="What is the current score and run rate?"
              />
              <button type="submit" disabled={asking}>
                {asking ? 'Thinking...' : 'Ask'}
              </button>
            </form>
            {answer && <p className="answer-box">{answer}</p>}
          </section>
        </div>

        <div className="col">
          <section className="card">
            <div className="card-head">
              <h2>Account</h2>
              {user && (
                <button className="ghost" onClick={handleLogout}>
                  Logout
                </button>
              )}
            </div>
            {user ? (
              <p className="muted">
                Signed in as <strong>{user.name}</strong> ({user.role})
              </p>
            ) : (
              <form onSubmit={handleAuth} className="stack">
                {authMode === 'signup' && (
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Name"
                    required
                  />
                )}
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  required
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                />
                {authError && <p className="error">{authError}</p>}
                <div className="row">
                  <button type="submit">{authMode === 'signup' ? 'Sign Up' : 'Login'}</button>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => setAuthMode(authMode === 'signup' ? 'login' : 'signup')}
                  >
                    {authMode === 'signup' ? 'Have an account?' : 'Create account'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="card">
            <h2>Predict Over {nextOver} Runs</h2>
            {user ? (
              <form onSubmit={handlePredict} className="row">
                <select value={bucket} onChange={(e) => setBucket(e.target.value)}>
                  <option value="0-5">0-5 runs</option>
                  <option value="6-10">6-10 runs</option>
                  <option value="11+">11+ runs</option>
                </select>
                <button type="submit">Lock Pick</button>
              </form>
            ) : (
              <p className="muted">Log in to submit predictions.</p>
            )}
            {predStatus && <p className="muted">{predStatus}</p>}
          </section>

          <section className="card">
            <h2>Leaderboard</h2>
            {leaderboard.length === 0 ? (
              <p className="muted">No points scored yet.</p>
            ) : (
              <ul className="lb-list">
                {leaderboard.map((row, idx) => (
                  <li key={row.id}>
                    <span>
                      #{idx + 1} {row.name}
                    </span>
                    <strong>{row.points} pts</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2>Fan Chat</h2>
            <div className="chat-box">
              {messages.length === 0 && <p className="muted">No messages yet.</p>}
              {messages.map((m) => (
                <div key={m.id} className="chat-msg">
                  <strong>{m.name}:</strong> {m.text}
                </div>
              ))}
            </div>
            {user ? (
              <form onSubmit={handleChat} className="row">
                <input
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Say something..."
                />
                <button type="submit">Send</button>
              </form>
            ) : (
              <p className="muted">Log in to join the chat.</p>
            )}
            {chatError && <p className="error">{chatError}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}