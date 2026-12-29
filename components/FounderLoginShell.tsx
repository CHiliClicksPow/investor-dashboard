'use client';

// Split-screen sign-in layout for founder.pitchourway.ca: recent wins on the left,
// the form (passed in as children) on the right.

const WINS: { logo?: string; title: string; line: string; tag: string }[] = [
  { logo: '/portfolio-logos/klassroom.png', title: 'Klassroom', line: 'Raised since seed (2021), through to its IPO', tag: 'IPO · Aug 2026' },
  { logo: '/portfolio-logos/finbros.png', title: 'Finbros', line: '₹20 Cr deal closed', tag: 'Funding · Sep 2026' },
  { title: 'Kheria Autocomp', line: 'IPO supported by Pitch Our Way', tag: 'IPO · Oct 2026' },
];

const MORE_IPOS = ['Supreet Chemicals', 'Eventions', 'Gantu'];

const FEATURES = ['Live outreach tracking', 'Every investor reply in one place', 'Updates itself automatically'];

export default function FounderLoginShell({ children, title = 'Sign in to track your raise', sub = 'Use the email your outreach campaign sends from.' }: { children: React.ReactNode; title?: string; sub?: string }) {
  return (
    <div className="fl-page">
      <style dangerouslySetInnerHTML={{ __html: css }} />

      <aside className="fl-left">
        <div className="fl-blob fl-b1" />
        <div className="fl-blob fl-b2" />
        <div className="fl-blob fl-b3" />

        <div className="fl-left-inner">
          <img src="/logo.png" alt="Pitch Our Way" className="fl-logo" />

          <div className="fl-mid">
            <div className="fl-eyebrow">RECENT WINS</div>
            <h2 className="fl-h2">
              Funding rounds and IPOs <span>we have supported</span>
            </h2>

            <div className="fl-wins">
              {WINS.map((w) => (
                <div className="fl-win" key={w.title}>
                  <div className="fl-win-logo">
                    {w.logo ? <img src={w.logo} alt={w.title} /> : <b>{w.title.slice(0, 1)}</b>}
                  </div>
                  <div className="fl-win-text">
                    <strong>{w.title}</strong>
                    <span>{w.line}</span>
                  </div>
                  <em>{w.tag}</em>
                </div>
              ))}
            </div>

            <div className="fl-chips">
              <span className="fl-chips-lbl">Also IPOs</span>
              {MORE_IPOS.map((n) => <span className="fl-chip" key={n}>{n}</span>)}
            </div>

            <div className="fl-stats">
              <div><b>USD 60M+</b><span>raised across our companies</span></div>
              <div><b>₹3,000 Cr+</b><span>investor AUM we engage</span></div>
              <div><b>4 countries</b><span>Singapore, India, UAE, Canada</span></div>
            </div>
          </div>

          <ul className="fl-feats">
            {FEATURES.map((f) => <li key={f}><i>+</i>{f}</li>)}
          </ul>
        </div>
      </aside>

      <main className="fl-right">
        <div className="fl-form">
          <img src="/pow-mark.png" alt="Pitch Our Way" className="fl-mark" />
          <div className="fl-welcome">Welcome to <b>Pitch Our Way</b></div>
          <h1 className="fl-h1">{title}</h1>
          <p className="fl-sub">{sub}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

const css = `
.fl-page{min-height:100vh;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);font-family:Inter,'Inter Fallback',system-ui,sans-serif;color:#0b1b33;background:#fff}
.fl-left{position:relative;overflow:hidden;background:linear-gradient(135deg,#dcebfb 0%,#eaf6fd 55%,#e6f7fa 100%)}
.fl-blob{position:absolute;border-radius:50%;filter:blur(60px);opacity:.75;will-change:transform}
.fl-b1{width:520px;height:520px;background:#9cc8f7;top:-120px;left:-100px;animation:fl-move1 14s ease-in-out infinite alternate}
.fl-b2{width:460px;height:460px;background:#a8ecf3;bottom:-140px;right:-80px;animation:fl-move2 17s ease-in-out infinite alternate}
.fl-b3{width:340px;height:340px;background:#c3d6fb;top:40%;left:38%;animation:fl-move3 20s ease-in-out infinite alternate}
@keyframes fl-move1{to{transform:translate(120px,90px) scale(1.15)}}
@keyframes fl-move2{to{transform:translate(-110px,-80px) scale(1.1)}}
@keyframes fl-move3{to{transform:translate(-90px,70px) scale(.9)}}
@media (prefers-reduced-motion:reduce){.fl-blob{animation:none}}
.fl-left-inner{box-sizing:border-box;position:relative;z-index:1;min-height:100vh;display:flex;flex-direction:column;padding:26px 48px 26px}
.fl-logo{height:44px;width:auto;align-self:flex-start}
.fl-mid{margin:auto 0;padding:12px 0}
.fl-eyebrow{font-size:12.5px;font-weight:700;letter-spacing:.14em;color:#1380f0}
.fl-h2{margin:8px 0 18px;font-size:34px;line-height:1.12;font-weight:800;letter-spacing:-.03em;color:#0b1b33;max-width:520px}
.fl-h2 span{color:#1380f0}
.fl-wins{display:flex;flex-direction:column;gap:10px;max-width:540px}
.fl-win{display:flex;align-items:center;gap:14px;background:rgba(255,255,255,.82);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.9);border-radius:16px;padding:10px 16px;box-shadow:0 6px 22px rgba(15,35,70,.07)}
.fl-win-logo{flex:none;width:52px;height:52px;border-radius:12px;background:#fff;border:1px solid #e4ecf5;display:flex;align-items:center;justify-content:center;padding:6px;overflow:hidden}
.fl-win-logo img{max-width:100%;max-height:100%;object-fit:contain}
.fl-win-logo b{font-size:20px;color:#1380f0}
.fl-win-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.fl-win-text strong{font-size:15.5px;font-weight:700}
.fl-win-text span{font-size:13px;color:#5b6b82;line-height:1.35}
.fl-win em{flex:none;font-style:normal;font-size:12px;font-weight:700;color:#0c8a5b;background:#e6f7ef;border-radius:999px;padding:5px 11px;white-space:nowrap}
.fl-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px;max-width:540px}
.fl-chips-lbl{font-size:12.5px;font-weight:600;color:#5b6b82;margin-right:4px}
.fl-chip{font-size:13px;font-weight:600;color:#0b5f75;background:#e7f6fb;border-radius:999px;padding:6px 14px}
.fl-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:18px;max-width:540px;border-top:1px solid rgba(11,27,51,.1);padding-top:20px}
.fl-stats b{display:block;font-size:22px;font-weight:800;letter-spacing:-.02em;color:#0b1b33}
.fl-stats span{display:block;font-size:12.5px;color:#5b6b82;margin-top:2px;line-height:1.35}
.fl-feats{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px 26px}
.fl-feats li{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#0b4a3f}
.fl-feats i{font-style:normal;font-weight:800;color:#0c8a5b;font-size:17px}
.fl-right{display:flex;align-items:center;justify-content:center;padding:32px 24px;background:#fff}
.fl-form{width:100%;max-width:400px}
.fl-mark{height:52px;width:52px;object-fit:contain;margin-bottom:18px;display:block}
.fl-welcome{font-size:14px;color:#5b6b82;margin-bottom:6px}
.fl-welcome b{color:#0b1b33}
.fl-h1{margin:0;font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-.03em}
.fl-sub{margin:8px 0 28px;font-size:14.5px;color:#5b6b82;line-height:1.5}
@media (max-width:960px){
  .fl-page{grid-template-columns:1fr}
  .fl-left-inner{min-height:0;padding:22px 20px 26px}
  .fl-mid{padding:18px 0 14px}
  .fl-h2{font-size:24px;margin-bottom:16px}
  .fl-stats b{font-size:18px}
  .fl-feats{display:none}
  .fl-chips,.fl-stats{display:none}
  .fl-right{padding:28px 20px 40px}
}
`;
