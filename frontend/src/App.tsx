import { useMemo, useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

interface ShortenResponse {
  short_code: string;
  short_url: string;
  target_url: string;
  expires_at: string | null;
}

interface ClickEvent {
  clicked_at: string;
  user_agent?: string | null;
  referrer?: string | null;
}

interface AnalyticsResponse {
  short_code: string;
  target_url: string;
  total_clicks: number;
  expires_at: string | null;
  recent_clicks: ClickEvent[];
}

function formatClient(ua?: string | null): string {
  if (!ua) return "Unknown device";
  const lower = ua.toLowerCase();
  if (lower.includes("curl")) return "Command Line / Test";
  if (lower.includes("iphone") || lower.includes("android") || lower.includes("mobile")) return "Mobile Browser";
  if (lower.includes("edg")) return "Microsoft Edge";
  if (lower.includes("chrome")) return "Google Chrome";
  if (lower.includes("safari")) return "Safari";
  if (lower.includes("firefox")) return "Firefox";
  return ua.split(" ")[0];
}

export default function App() {
  const [targetUrl, setTargetUrl] = useState("");
  const [customAlias, setCustomAlias] = useState("");
  const [expiresInHours, setExpiresInHours] = useState("");
  const [created, setCreated] = useState<ShortenResponse | null>(null);
  const [lookupCode, setLookupCode] = useState("");
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [history, setHistory] = useState<ShortenResponse[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("snip_links") || "[]");
    } catch {
      return [];
    }
  });
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function fetchAnalytics(code: string) {
    const trimmed = code.trim().replace(/^\/+/, "");
    if (!trimmed) return;
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/urls/${encodeURIComponent(trimmed)}/analytics`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Link "/${trimmed}" was not found.`);
      }
      const data: AnalyticsResponse = await res.json();
      setAnalytics(data);
    } catch (err) {
      setAnalytics(null);
      setError(err instanceof Error ? err.message : "Could not load link stats.");
    }
  }

  async function handleShorten(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const payload: {
      target_url: string;
      custom_alias?: string;
      expires_in_hours?: number;
    } = { target_url: targetUrl.trim() };

    if (customAlias.trim()) payload.custom_alias = customAlias.trim();
    if (expiresInHours.trim()) payload.expires_in_hours = Number(expiresInHours);

    try {
      const res = await fetch(`${API_BASE}/api/shorten`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data: ShortenResponse & { detail?: string } = await res.json().catch(() => ({} as ShortenResponse));
      if (!res.ok) throw new Error(data.detail || `Could not shorten URL (${res.status})`);

      setCreated(data);
      setLookupCode(data.short_code);
      setTargetUrl("");
      setCustomAlias("");
      setExpiresInHours("");

      const updated = [data, ...history.filter((i) => i.short_code !== data.short_code)].slice(0, 8);
      setHistory(updated);
      localStorage.setItem("snip_links", JSON.stringify(updated));

      await fetchAnalytics(data.short_code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy(text: string, code: string) {
    await navigator.clipboard.writeText(text);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1600);
  }

  const activeUrl = analytics ? `${API_BASE}/${analytics.short_code}` : created?.short_url || "";
  const qrUrl = activeUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&color=111111&bgcolor=ffffff&data=${encodeURIComponent(activeUrl)}`
    : "";

  const deviceSummary = useMemo(() => {
    if (!analytics || analytics.recent_clicks.length === 0) return "No visits yet";
    const latest = analytics.recent_clicks[0];
    return formatClient(latest.user_agent);
  }, [analytics]);

  const expiryText = useMemo(() => {
    if (!analytics?.expires_at) return "Never expires";
    return `Expires ${new Date(analytics.expires_at).toLocaleString()}`;
  }, [analytics]);

  return (
    <div style={s.page}>
      <nav style={s.nav}>
        <div style={s.brand}>
          <span style={s.brandDot} />
          <span>snip</span>
          <span style={s.version}>v1.0</span>
        </div>
      </nav>

      <main style={s.main}>
        <section style={s.hero}>
          <h1 style={s.headline}>
            Turn messy URLs into <span style={s.accent}>trackable links</span>.
          </h1>
          <p style={s.sub}>
            Create aliases, set expirations, generate QR codes, and inspect real-time click streams.
          </p>

          <form onSubmit={handleShorten} style={s.commandBar}>
            <input
              type="url"
              required
              placeholder="Paste a long URL (https://...)"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              style={s.urlInput}
            />
            <div style={s.divider} />
            <input
              type="text"
              placeholder="custom alias (optional)"
              value={customAlias}
              onChange={(e) => setCustomAlias(e.target.value)}
              style={s.metaInput}
            />
            <div style={s.divider} />
            <input
              type="number"
              min={1}
              placeholder="hrs"
              title="Optional expiry time in hours"
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(e.target.value)}
              style={{ ...s.metaInput, width: 72 }}
            />
            <button type="submit" disabled={loading} style={s.ctaBtn}>
              {loading ? "Saving..." : "Shorten"}
            </button>
          </form>

          {error && <div style={s.errorBanner}>{error}</div>}

          {created && (
            <div style={s.resultStrip}>
              <div style={s.resultLeft}>
                <span style={s.tag}>READY</span>
                <a
                  href={created.short_url}
                  target="_blank"
                  rel="noreferrer"
                  style={s.resultLink}
                  onClick={() => setTimeout(() => fetchAnalytics(created.short_code), 500)}
                >
                  {created.short_url}
                </a>
                <span style={s.arrow}>→</span>
                <span style={s.resultTarget}>{created.target_url}</span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(created.short_url, created.short_code)}
                style={s.copyBtn}
              >
                {copiedCode === created.short_code ? "Copied!" : "Copy link"}
              </button>
            </div>
          )}
        </section>

        <section style={s.workspace}>
          <div style={s.panel}>
            <div style={s.panelTop}>
              <div>
                <div style={s.kicker}>LINK STATS</div>
                <h2 style={s.panelTitle}>
                  {analytics ? `/${analytics.short_code}` : "Check a link's clicks"}
                </h2>
              </div>
              <div style={s.inspectForm}>
                <input
                  type="text"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  placeholder="Enter short code"
                  style={s.smallInput}
                />
                <button
                  type="button"
                  onClick={() => fetchAnalytics(lookupCode)}
                  style={s.outlineBtn}
                >
                  Load
                </button>
              </div>
            </div>

            {analytics ? (
              <>
                <div style={s.kpiRow}>
                  <div style={s.kpiCard}>
                    <span style={s.kicker}>TOTAL CLICKS</span>
                    <div style={s.kpiValue}>{analytics.total_clicks}</div>
                  </div>
                  <div style={s.kpiCard}>
                    <span style={s.kicker}>LINK STATUS</span>
                    <div style={s.kpiStatus}>{analytics.expires_at ? "Expiring" : "Permanent"}</div>
                    <div style={s.kpiHint}>{expiryText}</div>
                  </div>
                  <div style={s.kpiCard}>
                    <span style={s.kicker}>LAST VISITOR</span>
                    <div style={s.kpiVisitor}>{deviceSummary}</div>
                    <div style={s.kpiHint}>
                      {analytics.recent_clicks[0]
                        ? new Date(analytics.recent_clicks[0].clicked_at).toLocaleString()
                        : "Share the link to start tracking"}
                    </div>
                  </div>
                </div>

                <div style={s.destBar}>
                  <span style={s.kicker}>REDIRECTS TO</span>
                  <a
                    href={`${API_BASE}/${analytics.short_code}`}
                    target="_blank"
                    rel="noreferrer"
                    style={s.destLink}
                    onClick={() => setTimeout(() => fetchAnalytics(analytics.short_code), 500)}
                  >
                    {analytics.target_url}
                  </a>
                </div>

                <div>
                  <div style={{ ...s.kicker, marginBottom: 8 }}>RECENT VISITS</div>
                  {analytics.recent_clicks.length === 0 ? (
                    <div style={s.empty}>No visits yet. Open your short link or scan the QR code to test.</div>
                  ) : (
                    <div style={s.table}>
                      {analytics.recent_clicks.map((c, idx) => (
                        <div key={idx} style={s.row}>
                          <span style={s.rowAgent}>{formatClient(c.user_agent)}</span>
                          <span style={s.rowTime}>{new Date(c.clicked_at).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={s.emptyGuide}>
                <strong>How it works:</strong>
                <ol style={s.guideList}>
                  <li>Paste any long link in the box above and click <strong>Shorten</strong>.</li>
                  <li>Optionally give it a memorable custom alias (like <code>my-resume</code>) or set how many hours it should stay active.</li>
                  <li>Share the short link or QR code—every visit shows up right here.</li>
                </ol>
              </div>
            )}
          </div>

          <aside style={s.sidebar}>
            <div style={s.sideCard}>
              <div style={s.kicker}>SCAN TO OPEN</div>
              {qrUrl ? (
                <div style={s.qrWrap}>
                  <img src={qrUrl} alt="Short URL QR" style={s.qrImg} />
                  <div style={s.qrCaption}>/{analytics?.short_code || created?.short_code}</div>
                </div>
              ) : (
                <div style={{ ...s.empty, marginTop: 10 }}>
                  Create or load a link to generate its QR code.
                </div>
              )}
            </div>

            <div style={s.sideCard}>
              <div style={s.kicker}>YOUR RECENT LINKS</div>
              {history.length === 0 ? (
                <div style={{ ...s.empty, marginTop: 10 }}>
                  Links you create here are saved in your browser for quick access.
                </div>
              ) : (
                <div style={s.histList}>
                  {history.map((item) => (
                    <button
                      key={item.short_code}
                      type="button"
                      onClick={() => {
                        setLookupCode(item.short_code);
                        fetchAnalytics(item.short_code);
                      }}
                      style={{
                        ...s.histItem,
                        background: lookupCode === item.short_code ? "#eff6ff" : "#fff",
                        borderColor: lookupCode === item.short_code ? "#2563eb" : "#e4e4e7",
                      }}
                    >
                      <span style={s.histCode}>/{item.short_code}</span>
                      <span style={s.histUrl}>{item.target_url.replace(/^https?:\/\//, "")}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </section>
      </main>

      <footer style={s.footer}>
        <div>© {new Date().getFullYear()} Snip™. All rights reserved.</div>
        <div>Built by Kaaviyaasree Vinu</div>
      </footer>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    backgroundColor: "#fafafa",
    backgroundImage: "radial-gradient(#d4d4d8 1px, transparent 1px)",
    backgroundSize: "20px 20px",
    color: "#111827",
    fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
  },
  nav: {
    maxWidth: 1080,
    width: "100%",
    margin: "0 auto",
    padding: "20px 24px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  brand: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontWeight: 800,
    fontSize: 18,
    letterSpacing: "-0.03em",
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
    background: "#2563eb",
  },
  version: {
    fontSize: 11,
    fontWeight: 600,
    color: "#6b7280",
    background: "#f3f4f6",
    border: "1px solid #e5e7eb",
    padding: "2px 6px",
    borderRadius: 6,
  },
  main: {
    maxWidth: 1080,
    width: "100%",
    margin: "0 auto",
    padding: "16px 24px 48px",
    flex: 1,
  },
  hero: {
    marginBottom: 28,
  },
  headline: {
    fontSize: 40,
    lineHeight: 1.1,
    fontWeight: 800,
    letterSpacing: "-0.035em",
    margin: "0 0 10px",
  },
  accent: {
    color: "#2563eb",
  },
  sub: {
    fontSize: 15,
    color: "#52525b",
    margin: "0 0 22px",
    maxWidth: 580,
  },
  commandBar: {
    display: "flex",
    alignItems: "center",
    background: "#fff",
    border: "1.5px solid #18181b",
    borderRadius: 14,
    padding: 6,
    boxShadow: "4px 4px 0px #18181b",
    flexWrap: "wrap",
    gap: 4,
  },
  urlInput: {
    flex: "1 1 260px",
    border: "none",
    outline: "none",
    padding: "10px 12px",
    fontSize: 14,
    background: "transparent",
  },
  metaInput: {
    width: 175,
    border: "none",
    outline: "none",
    padding: "10px 10px",
    fontSize: 13,
    background: "transparent",
    fontFamily: "monospace",
  },
  divider: {
    width: 1,
    height: 24,
    background: "#e4e4e7",
  },
  ctaBtn: {
    background: "#2563eb",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    padding: "11px 22px",
    fontSize: 14,
    fontWeight: 700,
    cursor: "pointer",
  },
  errorBanner: {
    marginTop: 12,
    padding: "10px 14px",
    borderRadius: 10,
    background: "#fef2f2",
    border: "1px solid #fecaca",
    color: "#991b1b",
    fontSize: 13,
  },
  resultStrip: {
    marginTop: 14,
    background: "#eff6ff",
    border: "1px solid #bfdbfe",
    borderRadius: 12,
    padding: "12px 16px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  resultLeft: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
    flexWrap: "wrap",
  },
  tag: {
    fontSize: 10,
    fontWeight: 800,
    letterSpacing: "0.06em",
    color: "#1d4ed8",
    background: "#dbeafe",
    padding: "3px 7px",
    borderRadius: 6,
  },
  resultLink: {
    fontWeight: 700,
    fontSize: 14,
    color: "#1d4ed8",
    textDecoration: "none",
    fontFamily: "monospace",
  },
  arrow: {
    color: "#93c5fd",
  },
  resultTarget: {
    fontSize: 13,
    color: "#3f3f46",
    maxWidth: 340,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  copyBtn: {
    background: "#18181b",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  workspace: {
    display: "grid",
    gridTemplateColumns: "1fr 280px",
    gap: 20,
    alignItems: "start",
  },
  panel: {
    background: "#fff",
    border: "1px solid #e4e4e7",
    borderRadius: 16,
    padding: 24,
  },
  panelTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: 12,
    marginBottom: 20,
    flexWrap: "wrap",
  },
  kicker: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "#71717a",
  },
  panelTitle: {
    margin: "2px 0 0",
    fontSize: 24,
    fontWeight: 800,
    letterSpacing: "-0.02em",
  },
  inspectForm: {
    display: "flex",
    gap: 8,
  },
  smallInput: {
    width: 145,
    border: "1px solid #d4d4d8",
    borderRadius: 8,
    padding: "7px 10px",
    fontSize: 13,
    fontFamily: "monospace",
  },
  outlineBtn: {
    background: "#fff",
    border: "1px solid #18181b",
    borderRadius: 8,
    padding: "7px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  kpiRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: 12,
    marginBottom: 16,
  },
  kpiCard: {
    background: "#fafafa",
    border: "1px solid #e4e4e7",
    borderRadius: 12,
    padding: 14,
  },
  kpiValue: {
    fontSize: 32,
    fontWeight: 800,
    marginTop: 6,
    lineHeight: 1,
  },
  kpiStatus: {
    fontSize: 16,
    fontWeight: 700,
    color: "#16a34a",
    marginTop: 8,
  },
  kpiVisitor: {
    fontSize: 15,
    fontWeight: 700,
    color: "#111827",
    marginTop: 8,
  },
  kpiHint: {
    fontSize: 11,
    color: "#71717a",
    marginTop: 4,
  },
  destBar: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    background: "#fafafa",
    border: "1px solid #e4e4e7",
    borderRadius: 10,
    padding: "10px 14px",
    marginBottom: 20,
    overflow: "hidden",
  },
  destLink: {
    color: "#2563eb",
    fontSize: 13,
    textDecoration: "none",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  table: {
    border: "1px solid #e4e4e7",
    borderRadius: 10,
    overflow: "hidden",
  },
  row: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    padding: "10px 14px",
    borderBottom: "1px solid #f4f4f5",
    fontSize: 13,
  },
  rowAgent: {
    fontWeight: 500,
  },
  rowTime: {
    color: "#71717a",
    fontSize: 12,
    whiteSpace: "nowrap",
    fontFamily: "monospace",
  },
  sidebar: {
    display: "grid",
    gap: 16,
  },
  sideCard: {
    background: "#fff",
    border: "1px solid #e4e4e7",
    borderRadius: 16,
    padding: 18,
  },
  qrWrap: {
    marginTop: 12,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    background: "#fafafa",
    border: "1px solid #e4e4e7",
    borderRadius: 12,
    padding: 14,
  },
  qrImg: {
    width: 150,
    height: 150,
    display: "block",
  },
  qrCaption: {
    marginTop: 8,
    fontSize: 12,
    fontFamily: "monospace",
    fontWeight: 700,
    color: "#3f3f46",
  },
  histList: {
    display: "grid",
    gap: 8,
    marginTop: 10,
  },
  histItem: {
    textAlign: "left",
    border: "1px solid #e4e4e7",
    borderRadius: 10,
    padding: "9px 11px",
    cursor: "pointer",
    display: "grid",
    gap: 2,
  },
  histCode: {
    fontFamily: "monospace",
    fontWeight: 700,
    fontSize: 13,
    color: "#111827",
  },
  histUrl: {
    fontSize: 11,
    color: "#71717a",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  empty: {
    fontSize: 13,
    color: "#71717a",
    padding: 12,
    background: "#fafafa",
    border: "1px dashed #e4e4e7",
    borderRadius: 10,
  },
  emptyGuide: {
    fontSize: 14,
    color: "#3f3f46",
    background: "#fafafa",
    border: "1px dashed #d4d4d8",
    borderRadius: 12,
    padding: 18,
    lineHeight: 1.6,
  },
  guideList: {
    margin: "8px 0 0",
    paddingLeft: 20,
  },
  footer: {
    maxWidth: 1080,
    width: "100%",
    margin: "0 auto",
    padding: "20px 24px 28px",
    borderTop: "1px solid #e4e4e7",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    fontSize: 12,
    color: "#71717a",
  },
};