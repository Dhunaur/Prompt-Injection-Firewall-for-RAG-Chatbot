export default function ComingSoonPage({ title }) {
  return (
    <div style={{ padding: "22px 28px 36px" }}>
      <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-0.01em" }}>{title}</div>
      <div style={{ color: "var(--text-muted)", fontSize: 12.5, marginTop: 3 }}>
        This page isn't wired up yet — coming next in the build.
      </div>
    </div>
  );
}