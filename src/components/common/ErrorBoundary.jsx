import { Component } from "react";

/**
 * مرز خطای سراسری React (Error Boundary).
 * اگر کامپوننتی در حین رندر خطای پیش‌بینی‌نشده بدهد، به جای صفحه کاملاً سفید
 * یک صفحه جایگزین شیک با دکمه تلاش مجدد و بازگشت به خانه نشان می‌دهد.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("Uncaught UI error caught by ErrorBoundary:", error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background: "#050508",
          color: "#ffffff",
          textAlign: "center",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        }}
      >
        <p
          style={{
            fontFamily: "ui-monospace, monospace",
            fontSize: "12px",
            letterSpacing: "0.3em",
            color: "#67E8F9",
            textTransform: "uppercase",
          }}
        >
          Something went wrong
        </p>
        <h1 style={{ marginTop: "16px", fontSize: "clamp(1.6rem, 5vw, 2.6rem)" }}>
          This page hit an unexpected error.
        </h1>
        <p style={{ marginTop: "12px", maxWidth: "460px", color: "rgba(255,255,255,0.65)", lineHeight: 1.7 }}>
          Refreshing usually fixes temporary loading glitches. You can also head back to the homepage.
        </p>
        <div style={{ marginTop: "28px", display: "flex", gap: "12px", flexWrap: "wrap", justifyContent: "center" }}>
          <button
            type="button"
            onClick={this.handleRetry}
            style={{
              borderRadius: "999px",
              border: "1px solid #67E8F9",
              background: "#67E8F9",
              color: "#050508",
              padding: "11px 24px",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload page
          </button>
          <a
            href="/"
            style={{
              borderRadius: "999px",
              border: "1px solid rgba(255,255,255,0.25)",
              color: "#ffffff",
              padding: "11px 24px",
              fontSize: "13px",
              textDecoration: "none",
            }}
          >
            Return to Home
          </a>
        </div>
      </div>
    );
  }
}
